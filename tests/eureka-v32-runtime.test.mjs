import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture } from './board-runtime-fixture.mjs';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  handleSwarmAction, handlePostMessage, handleSwarmWait, handleReadBoard, drainReactorPendingTurns, withBoardLock,
} from '../plugin/hooks/swarm-mcp-server.mjs';
import {
  appendBoardMessageUnlocked, readBoardMeta, readBoardRoster, writeBoardRoster,
  registerActiveCliWorkerLease, unregisterActiveCliWorkerLease,
} from '../plugin/hooks/lib-board-store.mjs';
import { allocateResources, runManagedProcess } from '../plugin/hooks/resource-steward-cli.mjs';
import { capturePreTurnSnapshot, verifyAndRollbackPostTurn } from '../plugin/hooks/lib-worktree-guard.mjs';
import { recordWorkspaceWriteAttribution, queryPathWriteAttribution } from '../plugin/hooks/lib-write-attribution.mjs';
import { auditSwarmPostTurnInvariants, consumeUnreadDiagnosticsForLiaison, recordSwarmDiagnosticIncident,
  runDiagnosticsCliAction } from '../plugin/hooks/lib-swarm-diagnostics.mjs';
import { formatWorkerContext, routeWorkerContext } from '../plugin/hooks/lib-context-router.mjs';
import { evaluatePrePromptSticky } from '../plugin/hooks/lib-sticky-session.mjs';

const cli = fileURLToPath(new URL('../plugin/hooks/swarm-mcp-server.mjs', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (!fn()) {
    if (Date.now() >= end) assert.fail('Timed out: ' + String(fn));
    await sleep(25);
  }
}

test('v32: control interrupts an active wait independently of the board mutex and fences work, not governance', async t => {
  const { cwd, act, post, board } = fixture(t);
  const native = act('add', { name: 'res-lead', brief: 'plan' }).added[0];
  const waiter = handleSwarmWait({ cwd, since: 1, as: 'user-liaison', timeoutMs: 5000 });
  const pause = withBoardLock(board, () => act('pause'));
  assert.equal(pause.mode, 'pause');
  assert.equal(pause.workers['res-lead'], 'host_confirmation_required');
  assert.equal(act('pause').controlEpoch, pause.controlEpoch);
  const hit = await waiter;
  assert.equal(hit.control.mode, 'pause');
  assert.equal(hit.woke, true);
  assert.equal(hit.next_call, undefined);
  assert.ok(hit.elapsedMs < 2500);
  const paused = { code: 'SWARM_CONTROL_BLOCKED' };
  assert.throws(() => act('add', {name:'res-dev',brief:'late'}), paused);
  assert.throws(() => act('dispatch',{message:'late'}), paused);
  assert.throws(() => post('@res-lead late'), paused);
  assert.throws(() => allocateResources({cwd}), paused);
  await assert.rejects(runManagedProcess({cwd, command:process.execPath,args:['-v']}), paused);
  assert.throws(() => handlePostMessage({cwd, as:native.name, text:'[done]', ...native}), paused);
  assert.equal(act('control-status').mode,'pause');
  assert.throws(() => act('control-ack',{name:native.name,turnId:'fake'}), {code:'STALE_WORKER_CREDENTIAL'});
  act('control-ack',{name:native.name,turnId:native.turnId});
  assert.equal(act('control-status').workers[native.name], 'host_confirmed');
  assert.equal(act('resume').mode, 'running');
  post('@res-lead retry');
  assert.equal(handleReadBoard({cwd}).head,2);
  assert.throws(() => handlePostMessage({cwd, as:native.name, text:'[done]', turnId:native.turnId}),
    {code:'STALE_WORKER_CREDENTIAL'});
});

test('v32: only a pre-bound foreground process can control while a worker lease is live', t => {
  const { cwd, board, act, tmp } = fixture(t);
  act('dispatch', {message:'go'});
  const key = randomBytes(32).toString('hex');
  process.env.EUREKA_SWARM_CONTROL_KEY = key;
  act('control-bind');
  registerActiveCliWorkerLease({pid:process.pid,workerName:'res-dev',mainRoot:cwd,cwd});
  try {
    delete process.env.EUREKA_SWARM_CONTROL_KEY;
    for (const a of ['pause','resume','control-bind','reprioritize','inject']) {
      assert.throws(() => act(a,{callerRole:'coordinator',message:'x',controlKey:key}),{code:'FORBIDDEN_SWARM_ACTION'});
    }
    const request = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'swarm',
      arguments:{cwd,action:'stop',callerRole:'coordinator',controlKey:key,foreground:true}}});
    const forged = spawnSync(process.execPath,[cli,'--mcp','--cwd',cwd],{cwd:tmp,input:request+'\n',encoding:'utf8'});
    assert.match(forged.stdout,/FORBIDDEN_SWARM_ACTION/);
    process.env.EUREKA_SWARM_CONTROL_KEY = key;
    assert.equal(act('pause').mode,'pause');
    assert.equal(act('inject',{message:'official: -2.54 @all'}).ok,true);
    assert.deepEqual(handleReadBoard({cwd,limit:1}).messages[0].mentions,['res-controller']);
    assert.equal(act('control-status').mode,'pause');
    process.env.EUREKA_SWARM_ROLE = 'res-dev';
    assert.throws(()=>act('resume'),{code:'FORBIDDEN_SWARM_ACTION'});
    assert.ok(!fs.readFileSync(path.join(board,'messages.jsonl'),'utf8').includes(key));
  } finally { unregisterActiveCliWorkerLease(process.pid); }
});

test('v32: unrelated board chatter stays out of targeted waits and CLI prompts, references retain full text', async t => {
  const { cwd, act, post, board, mock } = fixture(t);
  act('add',{name:'res-dev',brief:'keep-first',executionMode:'subagent'});
  const meta = readBoardMeta(board);
  for(let i=0;i<120;i++) appendBoardMessageUnlocked(board, meta,{agent:'res-lead',text:'@other irrelevant '+ 'x'.repeat(1000)});
  post('@all constraint');
  post('@res-dev '+'A'.repeat(24000)+' final-anchor');
  const wake = await handleSwarmWait({cwd,since:0,as:'res-dev'});
  assert.equal(wake.messages.length,3);
  assert.deepEqual(handleReadBoard({cwd,target:'res-dev',since:1,limit:2}).messages.map(m=>m.seq),[122,123]);
  assert.equal(handleReadBoard({cwd,seqs:[123]}).messages[0].text.length,24022);
  mock("reply('@coordinator [done]')");
  act('model',{name:'res-dev',runner:'codex',executionMode:'cli'});
  await drainReactorPendingTurns({cwd});
  const prompt = fs.readFileSync(path.join(board,'tasks','res-dev-w1-a0.md'),'utf8');
  assert.doesNotMatch(prompt,/irrelevant/);
  assert.match(prompt,/keep-first/);
  assert.match(prompt,/constraint/);
  assert.match(prompt,/read_board/);
  assert.match(prompt,/final-anchor/);
  assert.ok(prompt.length < 14000);
});

test('v32: append cache handles byte-split UTF-8, replacement, sparse seq, truncation, and a torn final record', t => {
  const { cwd, board } = fixture(t);
  fs.mkdirSync(board,{recursive:true});
  const p = path.join(board,'messages.jsonl');
  const read = () => handleReadBoard({cwd,since:0}).messages.map(m=>m.text);
  const b = Buffer.from('{"seq":7,"text":"实验"}\n');
  fs.writeFileSync(p,b.subarray(0,b.length-5));
  assert.deepEqual(read(),[]);
  fs.appendFileSync(p,b.subarray(b.length-5));
  assert.deepEqual(read(),['实验']);
  fs.appendFileSync(p,'{"seq":8,');
  assert.equal(appendBoardMessageUnlocked(board,readBoardMeta(board),{agent:'a',text:'next'}).seq,8);
  assert.deepEqual(read(),['实验','next']);
  fs.writeFileSync(p,'{"seq":9,"text":"aa"}\n');
  assert.deepEqual(read(),['aa']);
  fs.writeFileSync(p+'.new','{"seq":9,"text":"bb"}\n');
  fs.renameSync(p+'.new',p);
  assert.deepEqual(read(),['bb']);
  fs.truncateSync(p);
  assert.deepEqual(read(),[]);
});

test('v32: ambiguous external archive survives a shared CLI turn, exact-path violations still roll back', t => {
  const { cwd } = fixture(t);
  const name = 'res-controller';
  const snap = capturePreTurnSnapshot({ cwd, role:name, executionSource:'cli-turn' });
  const dir = path.join(cwd,'submissions','mix12');
  fs.mkdirSync(dir,{recursive:true});
  for (const f of ['receipt','own','other']) fs.writeFileSync(path.join(dir,f),'result');
  recordWorkspaceWriteAttribution(cwd,{actorRole:name,kind:'bash'});
  recordWorkspaceWriteAttribution(cwd,{actorRole:name,filePaths:[path.join(dir,'own')]});
  recordWorkspaceWriteAttribution(cwd,{isForeground:true,filePaths:[path.join(dir,'other')]});
  const guard = verifyAndRollbackPostTurn({cwd,role:name,snapshotId:snap.snapshotId,cleanupSnapshot:true});
  assert.deepEqual(guard.rolledBackFiles,['submissions/mix12/own']);
  assert.equal(fs.readFileSync(path.join(dir,'receipt'),'utf8'),'result');
  assert.ok(guard.preservedConflictFiles.includes('submissions/mix12/receipt'));
  assert.equal(fs.readFileSync(path.join(dir,'other'),'utf8'),'result');
  assert.equal(queryPathWriteAttribution({events:[{actor:name,ts:100,kind:'bash'}]},'anything',name,50),'unknown');
});

test('v32: a live CLI worker acknowledges pause only after exit, no retries, no false delivery, resume replays exactly once',async t => {
  const { act, cwd, board, mock, trace } = fixture(t);
  process.env.EUREKA_SWARM_CONTROL_KEY = randomBytes(32).toString('hex');
  act('control-bind');
  mock(`
    if (process.env.EUREKA_SWARM_CONTROL_KEY) throw Error('foreground secret inherited');
    trace('start:' + process.env.EUREKA_SWARM_CONTROL_EPOCH);
    if (process.env.EUREKA_SWARM_CONTROL_EPOCH === '0') {
      setTimeout(()=>reply('@coordinator [done] BAD-LATE'),9000);
    } else reply('@coordinator [done] resumed');`);
  act('add',{name:'res-dev',runner:'codex',brief:'original'});
  const pending = drainReactorPendingTurns({cwd});
  await until(()=>trace().includes('start:0'));
  const result = act('pause');
  assert.equal(result.workers['res-dev'],'pending');
  await pending;
  assert.equal(act('control-status').workers['res-dev'],'acknowledged');
  assert.equal(readBoardRoster(board).members['res-dev'].lastReadSeq,0);
  assert.equal(handleReadBoard({cwd}).head,1);
  assert.equal(trace().trim(),'start:0');
  act('resume');
  await drainReactorPendingTurns({cwd});
  assert.equal(trace().trim(),'start:0\nstart:2');
  assert.match(handleReadBoard({cwd}).messages[1].text,/resumed/);
  assert.equal(readBoardRoster(board).members['res-dev'].lastReadSeq,1);
  assert.match(fs.readFileSync(path.join(board,'tasks','res-dev-w2-a0.md'),'utf8'),/original/);
});

test('v32: a drain allows in-flight output, forbids follow-on launches; stop discards the backlog but accepts subsequent work', async t => {
  const { act, cwd, board, mock, trace, post } = fixture(t);
  process.env.EUREKA_SWARM_CONTROL_KEY = randomBytes(32).toString('hex');
  act('control-bind');
  act('add',{name:'worker-one',brief:'first'});
  act('add',{name:'worker-two',brief:'queued'});
  mock(`
    trace(role);
    if(role==='worker-one') {
      const end = Date.now()+5000;
      while(!fs.existsSync(path.join(dir,'go')) && Date.now() < end) await new Promise(r=>setTimeout(r,20));
      reply('@worker-two [done] follow-up');
    } else reply('@coordinator [done] second');`);
  for(const name of ['worker-one','worker-two']) act('model',{name,runner:'codex',executionMode:'cli'});
  const pending = drainReactorPendingTurns({cwd});
  await until(()=>trace().includes('worker-one'));
  act('drain');
  fs.writeFileSync(path.join(board,'go'),'1');
  await pending;
  assert.equal(trace().trim(),'worker-one');
  assert.match(handleReadBoard({cwd}).messages.at(-1).text,/follow-up/);
  act('stop');
  act('resume');
  await drainReactorPendingTurns({cwd});
  assert.equal(trace().trim(),'worker-one');
  post('@worker-two fresh');
  await drainReactorPendingTurns({cwd});
  assert.equal(trace().trim(),'worker-one\nworker-two');
  const input = fs.readFileSync(path.join(board,'tasks','worker-two-w1-a0.md'),'utf8');
  assert.match(input,/fresh/);
  assert.doesNotMatch(input,/queued|follow-up/);
});

test('v32: fast isolated output wakes shared controller before slow checkout finishes, repeated drains coalesce',async t=>{
  const { act, cwd, board, mock, trace } = fixture(t);
  act('add',{name:'slow',brief:'slow',workspace:'share'});
  act('add',{name:'fast',brief:'fast',workspace:'share'});
  act('dispatch',{message:'initial'});
  mock(`
    if(role==='slow'){
      trace('slow-start');
      const end=Date.now()+5000;
      while(!fs.existsSync(path.join(dir,'released')) && Date.now()<end) await new Promise(r=>setTimeout(r,20));
      trace('slow-end'); reply('@coordinator [done] slow');
    } else if(role==='fast'){
      trace('fast'); reply('@res-controller [done] ready');
    } else {
      trace('controller'); fs.writeFileSync(path.join(dir,'released'),'1'); reply('@user-liaison CONTROLLER_STATUS: DISPATCHED ok');
    }`);
  for(const name of ['slow','fast','res-controller']) act('model',{name,runner:'codex',executionMode:'cli'});
  const r=readBoardRoster(board);
  r.members['res-controller'].lastReadSeq=readBoardMeta(board).headSeq;
  writeBoardRoster(board,r);
  await Promise.all(Array.from({length:6},()=>drainReactorPendingTurns({cwd})));
  const sequence=trace().trim().split('\n');
  assert.deepEqual(sequence.slice().sort(),['controller','fast','slow-end','slow-start']);
  assert.ok(sequence.indexOf('controller')<sequence.indexOf('slow-end'),trace());
  assert.ok(sequence.indexOf('fast')<sequence.indexOf('controller'));
});

test('v32: explicit user commands bypass model turns, quoted text and background hook events never toggle state', t=>{
  const { cwd, act }=fixture(t);
  const opts={cwd,host:'codex',sessionKeys:['foreground-session'],hookEventName:'UserPromptSubmit'};
  const hook = (prompt, extra={})=>evaluatePrePromptSticky({}, {...opts,prompt,...extra});
  hook('$eureka-research-swarm test');
  assert.notEqual(hook('请解释 pause 的含义').action,'runtime-control');
  assert.equal(act('control-status').mode,'running');
  registerActiveCliWorkerLease({pid:process.pid,workerName:'worker',mainRoot:cwd,cwd});
  try {
    assert.equal(hook('暂停',{env:{...process.env,EUREKA_SWARM_ROLE:'res-dev'}}).worker,true);
    assert.equal(hook('暂停').control?.mode,'pause');
    assert.notEqual(hook('恢复',{sessionKeys:['unbound']}).action,'runtime-control');
    assert.equal(act('control-status').mode,'pause');
    assert.equal(hook('恢复').control?.mode,'running');
  } finally { unregisterActiveCliWorkerLease(process.pid); }
});

test('v32: foreground MCP stays responsive through concurrent wait, priority input, and cancellation without a shared secret', async t=>{
  const { cwd, board, mock, trace }=fixture(t);
  mock(`trace('running'); setTimeout(()=>reply('@user-liaison [clarify] late'),9000)`);
  const proc=spawn(process.execPath,[cli,'--mcp','--cwd',cwd],{ cwd,windowsHide:true,stdio:['pipe','pipe','pipe'] });
  const replies=new Map();
  let buf='',err='';
  proc.stdout.on('data',data=>{
    buf+=data.toString();
    while(buf.includes('\n')){
      const offset=buf.indexOf('\n');
      const msg=JSON.parse(buf.slice(0,offset));
      replies.set(msg.id,msg.result?.structuredContent || msg.error);
      buf=buf.slice(offset+1);
    }
  });
  proc.stderr.on('data',data=>{err+=data.toString()});
  const send=(id,args,tool='swarm')=>proc.stdin.write(JSON.stringify({
    jsonrpc:'2.0',id,method:'tools/call',params:{name:tool,arguments:{cwd,...args}}
  })+'\n');
  try {
    send(1,{action:'dispatch',runner:'codex',message:'initial'});
    await until(()=>trace().includes('running') && replies.has(1));
    send(2,{since:replies.get(1).head,as:'user-liaison',timeout_sec:8},'swarm_wait');
    send(3,{action:'reprioritize',message:'verify the negative outcome before dispatching again'});
    await until(()=>replies.has(3));
    assert.ok(replies.get(3).ok,err);
    assert.throws(()=>handleSwarmAction({cwd,action:'add',callerRole:'res-controller',name:'new-work',brief:'stale'}),
      {code:'CONTROL_INPUT_PENDING'});
    process.env.EUREKA_SWARM_ROLE = 'res-controller';
    try {
      assert.throws(() => handlePostMessage({cwd,text:'@res-specialist stale group handoff'}),
        {code:'CONTROL_INPUT_PENDING'});
    } finally { delete process.env.EUREKA_SWARM_ROLE; }
    send(4,{action:'pause'});
    await until(()=>replies.has(4) && replies.has(2));
    assert.equal(replies.get(2).control.mode,'pause');
    assert.equal(replies.get(4).mode,'pause');
    await until(()=>readBoardRoster(board).members['res-controller'].state==='waiting');
    assert.equal(handleReadBoard({cwd}).messages.at(-1).kind,'control');
    assert.equal(trace().trim(),'running');
  } finally {
    proc.stdin.end();
    await until(()=>proc.exitCode!==null,3000).catch(()=>proc.kill());
  }
});

test('v32: independent run-managed child responds to a cross-process pause', async t=>{
  const { cwd, board }=fixture(t);
  fs.mkdirSync(board,{recursive:true});
  const started=path.join(board,'started');
  const pending=runManagedProcess({cwd,command:process.execPath,args:['-e',
    "require('fs').writeFileSync(process.argv[1],'ok');setTimeout(()=>{},10000)",started]});
  await until(()=>fs.existsSync(started));
  const cliResult=spawnSync(process.execPath,[cli,'pause','--cwd',cwd,'--json'],{cwd,encoding:'utf8'});
  assert.equal(cliResult.status,0,cliResult.stdout);
  const result=await pending;
  assert.ok(result.controlInterrupted && !result.ok);
});

test('v32: worktree conditions surface once across audits and ack, resurface after resolution or escalation', t=>{
  const { cwd, board, act }=fixture(t);
  const wt=act('add',{name:'res-dev',workspace:'share',brief:'code'}).added[0].cwd;
  const p=path.join(wt,'work','methods','example.txt');
  fs.mkdirSync(path.dirname(p),{recursive:true});
  fs.writeFileSync(p,'one');
  appendBoardMessageUnlocked(board,readBoardMeta(board),{agent:'res-dev',text:'[done]'});
  const audit=()=>auditSwarmPostTurnInvariants({mainRoot:cwd}).filter(i=>i.code==='UNMERGED_DONE_WORKTREE');
  const file=path.join(path.dirname(board),'diagnostics','incidents.jsonl');
  assert.equal(audit().length,1);
  const size=fs.statSync(file).size;
  runDiagnosticsCliAction({cwd,subcommand:'ack'});
  for(let i=0;i<4;i++) assert.equal(audit().length,0);
  assert.equal(fs.statSync(file).size,size);
  fs.unlinkSync(p);
  assert.equal(audit().length,0);
  fs.writeFileSync(p,'two');
  assert.equal(audit().length,1);
  const event={code:'SEVERITY',role:'res-dev',rootCause:'first',severity:'P1',persistent:true};
  const a=recordSwarmDiagnosticIncident(cwd,event).incident;
  const b=recordSwarmDiagnosticIncident(cwd,{...event,rootCause:'second'}).incident;
  assert.notEqual(a.fingerprint,b.fingerprint);
  consumeUnreadDiagnosticsForLiaison(cwd,{markSurfaced:true});
  recordSwarmDiagnosticIncident(cwd,{...event,severity:'P0'});
  assert.equal(consumeUnreadDiagnosticsForLiaison(cwd,{markSurfaced:true}).incidents[0].severity,'P0');
  assert.equal(consumeUnreadDiagnosticsForLiaison(cwd),null);
});

test('v32: targeted context preserves briefs, group aliases, control and full evidence references under pressure',()=>{
  const member={name:'res-specialist-2', groupPrefix:'team'};
  const messages=['@res-specialist-2 first','@res-specialist base','@team group','@all common','@other noise']
    .map((text,i)=>({seq:i+1,text,agent:'sender',kind:i?'post':'brief'}));
  messages.push({seq:6,text:'@all self',agent:member.name});
  const delivered=routeWorkerContext(messages,member);
  assert.deepEqual(delivered.map(m=>m.seq),[1,2,3,4]);
  for(let i=0;i<200;i++) delivered.push({agent:'sender',seq:7+i,text:'@team '+'a'.repeat(800)});
  delivered.push({agent:'user-liaison',kind:'control',seq:207,text:'@team priority'});
  const rendered=formatWorkerContext(delivered);
  assert.ok(rendered.length <= 12000);
  assert.match(rendered,/first/);
  assert.match(rendered,/priority/);
  assert.match(rendered,/read_board/);
});

test('v32: separate reactor processes cannot claim the same worker or overlap turns in one checkout', async t => {
  const { cwd, act, trace, mock } = fixture(t);
  for (const name of ['first','second']) act('add',{name, brief:'run'});
  mock(`trace(role+':start'); await new Promise(r=>setTimeout(r,300)); trace(role+':end'); reply('@coordinator [done]');`);
  for (const name of ['first','second']) act('model',{name,runner:'codex',executionMode:'cli'});
  const entry = new URL('../plugin/hooks/swarm-mcp-server.mjs', import.meta.url).href;
  const drain = () => new Promise((resolve,reject) => {
    const code = `import { drainReactorPendingTurns } from '${entry}'; await drainReactorPendingTurns();`;
    const p = spawn(process.execPath,['--input-type=module','-e',code],{cwd,windowsHide:true});
    let err = '';
    p.stderr.on('data',b=>{err+=b});
    p.once('error',reject);
    p.once('exit',code=>code===0?resolve():reject(Error(err)));
  });
  await Promise.all([drain(),drain()]);
  assert.equal(trace().trim(),'first:start\nfirst:end\nsecond:start\nsecond:end');
});

test('v32: project isolation, rapid resume fencing, and corrupt runtime storage fail closed', async t => {
  const { cwd, act, tmp } = fixture(t);
  const other = path.join(tmp,'other');
  fs.mkdirSync(other);
  act('pause');
  assert.equal(handleSwarmAction({cwd:other,action:'control-status'}).mode,'running');
  act('resume');
  const { assertAdmission } = await import('../plugin/hooks/lib-runtime-control.mjs');
  assert.throws(()=>assertAdmission(cwd,{epoch:0}),{code:'SWARM_CONTROL_BLOCKED'});
  const controlDir=path.join(process.env.SWARM_STATE_ROOT,'guards','runtime-control');
  fs.writeFileSync(path.join(controlDir,fs.readdirSync(controlDir)[0],'state.json'),'{');
  assert.equal(act('control-status').mode,'fault');
  assert.throws(()=>act('resume'),{code:'SWARM_CONTROL_BLOCKED'});
  assert.throws(()=>act('add',{name:'res-dev',brief:'do not start'}),{code:'SWARM_CONTROL_BLOCKED'});
});

test('v32: a warm 10k-message board reads only the appended tail plus fixed probes', t=>{
  const { board, cwd }=fixture(t);
  fs.mkdirSync(board,{recursive:true});
  const file=path.join(board,'messages.jsonl');
  const line=i=>JSON.stringify({seq:i,text:'@other item '+i})+'\n';
  fs.writeFileSync(file,Array.from({length:10000},(_,i)=>line(i+1)).join(''));
  assert.equal(handleReadBoard({cwd,since:9999}).head,10000);
  const read = fs.readSync;
  let bytes = 0;
  t.mock.method(fs,'readSync',(...args)=>{
    const n = read(...args);
    bytes += n;
    return n;
  });
  fs.appendFileSync(file,line(10001));
  assert.deepEqual(handleReadBoard({cwd,since:10000}).messages.map(m=>m.seq),[10001]);
  assert.ok(bytes < 1024,'bytes read on append: '+bytes);
});
