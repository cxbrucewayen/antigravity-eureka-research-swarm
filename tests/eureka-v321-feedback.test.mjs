import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  handleSwarmAction,
  handlePostMessage,
  handleReadBoard,
  handleSwarmWait,
  drainReactorPendingTurns,
} from '../plugin/hooks/swarm-mcp-server.mjs';
import {
  boardDirPath,
  readBoardRoster,
  registerActiveCliWorkerLease,
  unregisterActiveCliWorkerLease,
} from '../plugin/hooks/lib-board-store.mjs';

const cli = fileURLToPath(new URL('../plugin/hooks/swarm-mcp-server.mjs', import.meta.url));
const sha = (v) => createHash('sha256').update(v).digest('hex');
const lessons = { cause: 'distribution shift?', useful: 'ordering', conditions: 'sparse', nextTest: 'new seeds' };

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v321-'));
  const cwd = path.join(tmp, 'project');
  fs.mkdirSync(cwd);
  const original = { ...process.env };
  Object.assign(process.env, {
    SWARM_STATE_ROOT: path.join(tmp, 'state'),
    EUREKA_MOCK_RUNNERS_JSON: '{}',
    EUREKA_DISABLE_DETACHED_REACTOR: '1',
  });
  delete process.env.EUREKA_SWARM_CONTROL_KEY;
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!Object.hasOwn(original, key)) delete process.env[key];
    Object.assign(process.env, original);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  });
  const file = (rel, value) => {
    const abs = path.join(cwd, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, typeof value === 'string' ? value : JSON.stringify(value));
    return rel;
  };
  const act = (action, options = {}) => handleSwarmAction({ cwd, action, ...options });
  const exp = (experiment, options) => act('experiment', { experiment, ...options });
  const advance = (candidateId, state, data = {}, options) => exp({ topic: 'T1', candidateId, state, ...data }, options);
  const get = (candidateId) => exp({ op: 'get', topic: 'T1', candidateId }).candidate;
  const board = () => handleReadBoard({ cwd, since: 0, limit: 100 });
  const freeze = (id, extra = {}) => {
    advance(id, 'DRAFT', { hypothesis: 'swap insertion', ...extra });
    const source = 'int ' + id + ' = 1;';
    const src = file('research/' + id + '.cpp', source);
    const hash = sha(source);
    assert.equal(advance(id, 'FROZEN', { path: src, sha256: hash }).sha256, hash);
    return hash;
  };
  const submit = (id, extra = {}, measurements) => {
    const sourceSha256 = freeze(id, extra);
    const runId = id + '-01';
    advance(id, 'EVAL_QUEUED', { runId, evaluator: 'user-liaison' });
    advance(id, 'EVALUATING', { runId });
    const common = { topic: 'T1', candidateId: id, sourceSha256 };
    const result = {
      ...common,
      state: 'EVALUATED',
      runId,
      ...(extra.parentId ? { parentSha256: get(extra.parentId).source.sha256 } : {}),
      measurements: measurements || [
        { site: 'local', samples: 80, score: 10, ...(extra.parentId ? { parentScore: 9 } : {}) },
      ],
    };
    exp({ op: 'receipt', path: file('experiments/' + id + '.json', result) });
    advance(id, 'SUBMIT_READY');
    const submitted = { ...common, submissionId: 's-' + id, state: 'SUBMITTED' };
    exp({ op: 'receipt', path: file('submissions/' + id + '/submitted.json', submitted) });
    return (score) => ({
      op: 'receipt',
      path: file('submissions/' + id + '/score.json', { ...submitted, state: 'SCORED', score }),
    });
  };
  const decide = (id, scoreSeq, data = {}) =>
    advance(id, 'ANALYZED', { scoreSeq, decision: 'adopt', reason: 'next branch uses new evidence', ...data });
  return { tmp, cwd, file, act, exp, advance, freeze, submit, decide, get, board };
}

test('mix12: local and official evidence stay explicit while generic research keeps running', (t) => {
  const { act, cwd, exp, get, submit, decide, board } = fixture(t);
  act('dispatch', { message: 'go' });
  const parent = exp(submit('choice11')(100));
  decide('choice11', parent.seq);
  const result = submit('mix12', { parentId: 'choice11' }, [
    { site: 'cwb', samples: 80, score: 101.487, parentScore: 100 },
    { site: 'cyh', samples: 80, score: 101.825, parentScore: 100 },
  ])(97.458);
  const scored = exp(result);
  assert.equal(scored.comparison.parentDelta, -2.542);
  assert.deepEqual(get('mix12').measurements.map(m => m.parentDelta), [1.487, 1.825]);
  assert.equal(scored.comparison.championDelta, -2.542);
  assert.equal(scored.comparison.localReversal, true);
  assert.equal(scored.comparison.newRecord, false);
  const before = board();
  assert.deepEqual(before.messages.at(-1).mentions, ['res-controller']);
  assert.match(before.messages.at(-1).text, /mix12.*-2\.542/);
  assert.equal(exp(result).duplicate, true);
  assert.deepEqual(board(), before);
  assert.equal(act('add', { name: 'res-specialist', brief: 'old plan' }).ok, true);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 1);
  assert.throws(() => decide('mix12', parent.seq, { lessons }), { code: 'STALE_SCORE' });
  assert.throws(() => decide('mix12', scored.seq), { code: 'INVALID_EXPERIMENT' });
  assert.throws(() => decide('mix12', scored.seq, { decision: 'defer', reason: ' ', lessons }), {
    code: 'INVALID_EXPERIMENT',
  });
  decide('mix12', scored.seq, { decision: 'defer', reason: 'check generator bias', lessons });
  assert.deepEqual(get('mix12').lessons, lessons);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 0);
  assert.equal(act('add', { name: 'res-specialist-2', brief: 'new plan' }).ok, true);
  assert.equal(exp(result).seq, scored.seq);
});

test('no record != no gain; decisions are per score, the champion is the prior official best in that topic', (t) => {
  const { exp, submit, get, decide, act } = fixture(t);
  const a = submit('parent')(100);
  const b = submit('record')(120);
  const c = submit('window01', { parentId: 'parent' })(105.779);
  const scores = [a, b, c].map((receipt) => exp(receipt));
  const diff = get('window01').comparison;
  assert.deepEqual([diff.parentDelta, diff.championDelta, diff.beatParent, diff.newRecord], [5.779, -14.221, true, false]);
  assert.equal(diff.championId, 'record');
  decide('window01', scores[2].seq, { lessons });
  assert.equal(exp({ op: 'queue', state: 'SCORED', limit: 1 }).items[0].candidateId, 'parent');
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 2);
  assert.equal(act('add', { name: 'res-specialist', brief: 'still stale' }).ok, true);
  decide('record', scores[1].seq);
  decide('parent', scores[0].seq);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 0);
});

test('look19: immutable bytes + exact run handoff, no READY_FOR_REVIEW on text or staging evidence', (t) => {
  const { cwd, act, exp, freeze, advance, file, get, board } = fixture(t);
  const role = 'res-specialist-1';
  const { instanceId, turnId } = act('add', { name: role, brief: 'evaluate' }).added[0];
  const native = { name: role, instanceId, turnId };
  const id = 'look19';
  const sourceSha256 = freeze(id);
  file('research/look19.cpp', 'modified after freeze');
  const runId = 'run19';
  advance(id, 'EVAL_QUEUED', { evaluator: role, runId });
  const source = get(id).source;
  assert.equal(source.sha256, sourceSha256);
  assert.equal(sha(fs.readFileSync(source.artifactPath)), sourceSha256);
  assert.deepEqual(board().messages.at(-1).mentions, [role]);
  assert.match(board().messages.at(-1).text, /look19.*run19/);
  const ready = () =>
    handlePostMessage({ cwd, as: role, instanceId, turnId, text: '@res-controller EXPERIMENT_STATUS: READY_FOR_REVIEW' });
  assert.throws(ready, { code: 'DELIVERY_CONTRACT_UNMET' });
  assert.throws(() => advance(id, 'EVALUATING', { runId: 'wrong' }, native), { code: 'EVIDENCE_MISMATCH' });
  advance(id, 'EVALUATING', { runId }, native);
  const result = { topic: 'T1', candidateId: id, state: 'EVALUATED', runId, sourceSha256 };
  const send = (more) => exp({ op: 'receipt', path: file('work/experiments/metrics.json', { ...result, ...more }) }, native);
  assert.throws(() => send({ status: 'STAGED' }));
  assert.throws(() => send({ measurements: [{ site: 'cwb', samples: 1, score: '1' }] }));
  assert.throws(() => send({ measurements: [{ site: 'cwb', samples: 1, score: 7 }], sourceSha256: 'f'.repeat(64) }), {
    code: 'EVIDENCE_MISMATCH',
  });
  assert.throws(ready, { code: 'DELIVERY_CONTRACT_UNMET' });
  send({ measurements: [{ site: 'cwb', samples: 80, score: 7 }] });
  assert.equal(get(id).state, 'EVALUATED');
  assert.equal(ready().ok, true);
  assert.equal(advance(id, 'SUBMIT_READY').ok, true);
  assert.deepEqual(
    exp({ op: 'queue', state: 'SUBMIT_READY' }).items.map((x) => x.candidateId),
    [id]
  );
});

test('strict ordering, bounded regular paths, digest checks, no mutation on failure', (t) => {
  const { tmp, cwd, exp, file, get, advance } = fixture(t);
  assert.throws(() => advance('a', 'FROZEN', { path: file('research/a.cpp', 'A') }), {
    code: 'INVALID_CANDIDATE_TRANSITION',
  });
  assert.throws(() => advance('__proto__', 'DRAFT', { hypothesis: 'test' }), { code: 'INVALID_EXPERIMENT' });
  advance('a', 'DRAFT', { hypothesis: 'h' });
  assert.throws(() => advance('a', 'DRAFT', { hypothesis: 'changed' }), { code: 'EXPERIMENT_CONFLICT' });
  assert.throws(() => advance('a', 'SUBMIT_READY'), { code: 'INVALID_CANDIDATE_TRANSITION' });
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'x'), 'forbidden');
  fs.symlinkSync(outside, path.join(cwd, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const p of [
    '../outside/x',
    'link/x',
    '.git/config',
    '.eureka-research-swarm/board/meta.json',
    'research/a.cpp:stream',
    path.join(outside, 'x'),
    file('research/empty', ''),
  ]) {
    assert.throws(() => advance('a', 'FROZEN', { path: p }), { code: 'INVALID_EXPERIMENT_EVIDENCE' });
  }
  const src = { path: 'research/a.cpp', sha256: sha('A') };
  assert.throws(() => advance('a', 'FROZEN', { ...src, sha256: sha('B') }), { code: 'EVIDENCE_MISMATCH' });
  advance('a', 'FROZEN', src);
  assert.equal(advance('a', 'FROZEN', src).duplicate, true);
  const c = get('a');
  fs.writeFileSync(c.source.artifactPath, 'B');
  assert.throws(() => advance('a', 'EVAL_QUEUED', { runId: 'q', evaluator: 'user-liaison' }), { code: 'EVIDENCE_MISMATCH' });
  assert.equal(exp({ op: 'events' }).head, 2);
});

test('score is bound to the exact submission and receipt bytes; text, wrong ids and conflicts cannot replace it', (t) => {
  const { file, advance, act, exp, submit, get } = fixture(t);
  const receipt = submit('a')(32);
  const valid = {
    topic: 'T1',
    candidateId: 'a',
    state: 'SCORED',
    sourceSha256: get('a').source.sha256,
    score: 32,
    submissionId: 's-a',
  };
  const forged = (extra) => exp({ op: 'receipt', path: file('submissions/other.json', { ...valid, ...extra }) });
  act('dispatch', { message: 'go' });
  act('inject', { message: 'a scored 100' });
  assert.throws(() => advance('a', 'SCORED', { score: 100 }), { code: 'INVALID_EXPERIMENT' });
  assert.throws(() => forged({ sourceSha256: sha('tampered') }), { code: 'EVIDENCE_MISMATCH' });
  assert.throws(() => forged({ submissionId: 's-b' }), { code: 'EVIDENCE_MISMATCH' });
  assert.throws(() => forged({ score: null }), { code: 'INVALID_EXPERIMENT' });
  assert.throws(() => forged({ status: 'PENDING' }), { code: 'INVALID_EXPERIMENT_EVIDENCE' });
  assert.equal(get('a').state, 'SUBMITTED');
  exp(receipt);
  assert.throws(() => forged({ score: 100 }), { code: 'EXPERIMENT_CONFLICT' });
  assert.equal(get('a').score, 32);
});

test('min objective, tie handling and topic isolation, monotone paged reads and non-mutating returned data', (t) => {
  const { cwd, exp, submit, decide, get, act, advance } = fixture(t);
  const a = submit('a', { objective: 'min' })(10);
  const b = submit('b', { parentId: 'a' })(9);
  const c = submit('c', { parentId: 'b' })(9);
  exp(a);
  const better = exp(b);
  assert.equal(better.comparison.beatParent, true);
  assert.equal(better.comparison.parentDelta, -1);
  assert.equal(exp(c).comparison.newRecord, false);
  decide('c', get('c').scoreSeq, { lessons });
  assert.throws(() => advance('d', 'DRAFT', { objective: 'max', hypothesis: 'different' }));
  advance('a', 'DRAFT', { topic: 'T2', objective: 'max', hypothesis: 'different' });
  assert.equal(exp({ op: 'get', topic: 'T2', candidateId: 'a' }).candidate.state, 'DRAFT');
  const first = exp({ op: 'events', limit: 2 });
  first.items[0].data.hypothesis = 'mutated';
  assert.equal(get('a').hypothesis, 'swap insertion');
  const rest = exp({ op: 'events', since: first.nextSince, state: 'SCORED' });
  assert.deepEqual(
    rest.items.map((e) => e.seq),
    [22, 23, 24]
  );
  assert.equal(exp({ op: 'events', since: rest.nextSince }).items.length, 0);
  assert.throws(() => exp({ op: 'events', since: -1 }));
  assert.throws(() => exp({ op: 'events', limit: 1000 }));
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 2);
  const other = path.join(cwd, 'other');
  fs.mkdirSync(other);
  assert.equal(act('status', { cwd: other }).experiments, undefined);
});

test('native credentials: assigned evaluator only, scores foreground-only, adoption by controller; stale/terminated fail', (t) => {
  const { exp, submit, act, get, advance, freeze, decide } = fixture(t);
  const receipt = submit('candidate')(90);
  const ctrl = act('dispatch', { message: 'go' }).subagentDispatch[0];
  const native = { name: ctrl.worker, instanceId: ctrl.instanceId, turnId: ctrl.turnId };
  const add = (name) => {
    const { instanceId, turnId } = act('add', { name, brief: 'evaluate' }).added[0];
    return { name, instanceId, turnId };
  };
  const role = add('res-specialist-1');
  const other = add('res-specialist-2');
  freeze('handoff');
  const runId = 'h1';
  advance('handoff', 'EVAL_QUEUED', { evaluator: role.name, runId }, native);
  const forbidden = { code: 'FORBIDDEN_SWARM_ACTION' };
  assert.throws(() => advance('handoff', 'EVALUATING', { runId }, other), forbidden);
  assert.throws(() => advance('handoff', 'EVALUATING', { runId }, { ...role, turnId: 'stale' }), {
    code: 'STALE_WORKER_CREDENTIAL',
  });
  advance('handoff', 'EVALUATING', { runId }, role);
  assert.throws(() => exp(receipt, role), forbidden);
  assert.throws(() => exp(receipt, native), forbidden);
  const scoreSeq = exp(receipt).seq;
  const decision = { scoreSeq, decision: 'adopt', reason: 'apply' };
  assert.throws(() => advance('candidate', 'ANALYZED', decision, role), forbidden);
  assert.throws(() => advance('candidate', 'ANALYZED', decision, { name: ctrl.worker }), forbidden);
  advance('candidate', 'ANALYZED', decision, native);
  assert.equal(get('candidate').decision, 'adopt');
  act('kill', { name: role.name });
  assert.throws(() => advance('handoff', 'EVALUATING', { runId }, role), { code: 'WORKER_TERMINATED' });
  assert.throws(() => decide('candidate', scoreSeq), { code: 'EXPERIMENT_CONFLICT' });
});

test('only a bound foreground can push a receipt across a live CLI lease, including during pause', (t) => {
  const { exp, submit, act, cwd, decide } = fixture(t);
  const receipt = submit('late')(5);
  const key = randomBytes(32).toString('hex');
  process.env.EUREKA_SWARM_CONTROL_KEY = key;
  act('control-bind');
  act('pause');
  registerActiveCliWorkerLease({ pid: process.pid, workerName: 'res-dev', mainRoot: cwd, cwd });
  try {
    delete process.env.EUREKA_SWARM_CONTROL_KEY;
    assert.throws(() => exp(receipt, { callerRole: 'coordinator' }), { code: 'FORBIDDEN_SWARM_ACTION' });
    process.env.EUREKA_SWARM_CONTROL_KEY = key;
    process.env.EUREKA_SWARM_ROLE = 'res-dev';
    assert.throws(() => exp(receipt), { code: 'FORBIDDEN_SWARM_ACTION' });
    delete process.env.EUREKA_SWARM_ROLE;
    const score = exp(receipt);
    assert.equal(act('control-status').mode, 'pause');
    assert.throws(() => decide('late', score.seq), { code: 'SWARM_CONTROL_BLOCKED' });
    act('resume');
    decide('late', score.seq);
  } finally {
    unregisterActiveCliWorkerLease(process.pid);
  }
});

function childJson(cwd, ...args) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [cli, 'experiment', '--cwd', cwd, '--json', ...args], { windowsHide: true });
    let out = '',
      err = '';
    p.stdout.on('data', (x) => (out += x));
    p.stderr.on('data', (x) => (err += x));
    p.on('error', reject);
    p.on('close', (code) => {
      try {
        assert.equal(code, 0, err + out);
        resolve(JSON.parse(out));
      } catch (error) {
        reject(error);
      }
    });
  });
}

test('cross-process idempotent score publication + cold CLI replay + stdio MCP query', async (t) => {
  const { cwd, exp, submit, board, act } = fixture(t);
  const receipt = submit('mix12')(9.1);
  const results = await Promise.all(Array.from({ length: 4 }, () => childJson(cwd, '--receipt', receipt.path)));
  assert.deepEqual(
    results.map((r) => r.seq),
    [8, 8, 8, 8]
  );
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  assert.equal(board().messages.filter((m) => m.kind === 'score').length, 1);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 1);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items[0].score, 9.1);
  const query = await childJson(cwd, '--data', JSON.stringify({ op: 'events', since: 7 }));
  assert.equal(query.items.length, 1);
  const request = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'swarm',
      arguments: { action: 'experiment', experiment: { op: 'get', topic: 'T1', candidateId: 'mix12' } },
    },
  });
  const rpc = spawnSync(process.execPath, [cli, '--mcp', '--cwd', cwd], { input: request + '\n', encoding: 'utf8' });
  assert.equal(rpc.status, 0, rpc.stderr);
  assert.equal(JSON.parse(rpc.stdout).result.structuredContent.candidate.score, 9.1);
});

test('journal checksum or truncation fails closed rather than silently unblocking dispatch', (t) => {
  const { exp, submit, act, get } = fixture(t);
  exp(submit('candidate')(99));
  const journal = path.join(path.dirname(get('candidate').source.artifactPath), '..', 'events.jsonl');
  const full = fs.readFileSync(journal, 'utf8');
  for (const bad of [
    full.replace('"score":99', '"score":98'),
    full.slice(0, -4),
    full.slice(0, full.lastIndexOf('\n', full.length - 2) + 1),
  ]) {
    fs.writeFileSync(journal, bad);
    assert.equal(act('status').ok, true);
    assert.throws(() => exp({ op: 'queue', state: 'SCORED' }), { code: 'EXPERIMENT_LOG_DAMAGED' });
  }
  fs.writeFileSync(journal, full);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 1);
});

test('receipt imports do not wake unrelated roles; readers see at most three passive score pointers on real wakes', async (t) => {
  const { exp, submit, board, act } = fixture(t);
  const { routeWorkerContext, formatWorkerContext } = await import('../plugin/hooks/lib-context-router.mjs');
  assert.equal(act('status').experiments, undefined);
  const receipts = Array.from({ length: 8 }, (_, i) => submit('x' + i)(100 + i));
  for (const r of receipts) exp(r);
  const { messages } = board();
  const reviewer = { name: 'res-reviewer' };
  assert.equal(routeWorkerContext(messages, reviewer).length, 0);
  const wake = { seq: 100, text: '@all new task', agent: 'res-controller' };
  const seen = routeWorkerContext([...messages, wake], reviewer);
  assert.equal(seen.length, 4);
  assert.match(seen[0].text, /x5/);
  assert.equal(routeWorkerContext([...messages, wake], { name: 'res-illustrator' }).length, 1);
  assert.ok(formatWorkerContext(seen).length < 600);
  assert.doesNotMatch(formatWorkerContext(seen), /measurements|sha256|sample/);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 8);
});

test('live CLI: late score leaves queued work runnable, then controller adopts with fresh evidence', async (t) => {
  const { tmp, cwd, act, exp, submit, get, board } = fixture(t);
  process.env.EUREKA_SWARM_CONTROL_KEY = randomBytes(32).toString('hex');
  act('control-bind');
  const receipt = submit('mix12')(91);
  act('dispatch', { message: 'start' });
  act('add', { name: 'queued', brief: 'queued before score' });
  const dir = boardDirPath(cwd);
  const file = path.join(tmp, 'runner.mjs');
  fs.writeFileSync(
    file,
    `
    import fs from 'node:fs';
    import path from 'node:path';
    import { spawnSync } from 'node:child_process';
    const {EUREKA_SWARM_ROLE:role,EUREKA_SWARM_BOARD_DIR:dir}=process.env;
    const prompt=fs.readFileSync(0,'utf8');
    const trace=x=>fs.appendFileSync(path.join(dir,'trace'),x+'\\n');
    const reply=text=>console.log(JSON.stringify({thread_id:'sess-'+role,text}));
    if (role === 'queued') {trace('queued');reply('@coordinator [done] offline');}
    else if (!prompt.includes('mix12 SCORED')) {
      trace('start');
      const end=Date.now()+10000;
      while(!fs.existsSync(path.join(dir,'go')) && Date.now()<end) await new Promise(r=>setTimeout(r,20));
      reply('@queued continue old plan');
    } else {
      const scoreSeq=Number(/scoreSeq=(\\d+)/.exec(prompt)[1]);
      const decision={topic:'T1',candidateId:'mix12',state:'ANALYZED',scoreSeq,decision:'adopt',reason:'pivot'};
      const res=spawnSync(process.execPath,[${JSON.stringify(cli)},'experiment','--json','--data',JSON.stringify(decision)],{encoding:'utf8'});
      if (res.status!==0) trace(res.stderr+res.stdout);
      else trace('adopt');
      reply('@user-liaison CONTROLLER_STATUS: DISPATCHED fresh');
    }`
  );
  process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ codex: file });
  for (const name of ['res-controller', 'queued']) act('model', { name, runner: 'codex', executionMode: 'cli' });
  const pending = drainReactorPendingTurns({ cwd });
  const trace = path.join(dir, 'trace');
  const end = Date.now() + 10000;
  try {
    while ((!fs.existsSync(trace) || !fs.readFileSync(trace, 'utf8').includes('queued')) && Date.now() < end)
      await new Promise((r) => setTimeout(r, 20));
    assert.ok(fs.existsSync(trace));
    exp(receipt);
    assert.notEqual(readBoardRoster(dir).members.queued.state, 'killed');
  } finally {
    fs.writeFileSync(path.join(dir, 'go'), '1');
    await pending;
  }
  assert.deepEqual(fs.readFileSync(trace, 'utf8').trim().split('\n'), ['start', 'queued', 'adopt']);
  assert.equal(get('mix12').state, 'ANALYZED');
  assert.ok(!board().messages.some((m) => m.text.includes('continue old plan')));
});

test('isolated native builder and evaluator share the main journal, not mutable source or group notifications', async (t) => {
  const { cwd, act, exp, advance, get, board } = fixture(t);
  const { messageWakesTarget } = await import('../plugin/hooks/lib-board-store.mjs');
  const { evaluateStopContract } = await import('../plugin/hooks/stop-gate.mjs');
  const add = (name) => act('add', { name, workspace: 'share', brief: 'candidate work' }).added[0];
  const dev = add('fw-developer');
  const evaluator = add('res-specialist');
  assert.notEqual(dev.cwd, cwd);
  const source = 'int example() { return 0; }';
  const rel = 'work/framework/module.cpp';
  fs.mkdirSync(path.join(dev.cwd, 'work', 'framework'), { recursive: true });
  fs.writeFileSync(path.join(dev.cwd, rel), source);
  advance('branch', 'DRAFT', { hypothesis: 'isolate change' }, dev);
  advance('branch', 'FROZEN', { path: rel }, dev);
  assert.equal(fs.existsSync(path.join(cwd, rel)), false);
  const runId = 'runX';
  advance('branch', 'EVAL_QUEUED', { evaluator: evaluator.name, runId });
  const msg = board().messages.at(-1);
  assert.equal(messageWakesTarget(msg, 'res-specialist-1', 'res-specialist'), false);
  assert.equal(messageWakesTarget(msg, 'res-specialist'), true);
  const retrieved = exp({ op: 'get', topic: 'T1', candidateId: 'branch' }, evaluator).candidate;
  assert.equal(retrieved.source.sha256, sha(source));
  assert.equal(fs.readFileSync(retrieved.source.artifactPath, 'utf8'), source);
  assert.equal(get('branch').seq, retrieved.seq);
  fs.mkdirSync(path.join(evaluator.cwd, 'work/experiments'), { recursive: true });
  fs.writeFileSync(path.join(evaluator.cwd, 'work/experiments/old.json'), '{"score":1}');
  const stop = evaluateStopContract(
    { cwd: evaluator.cwd },
    {
      explicitRole: evaluator.name,
      cwd: evaluator.cwd,
      assistantText: 'EXPERIMENT_STATUS: READY_FOR_REVIEW',
      stateless: true,
    }
  );
  assert.equal(stop.decision, 'continue');
  assert.match(stop.reason, /EVALUATION_EVIDENCE_PENDING/);
  advance('branch', 'EVALUATING', { runId }, evaluator);
  const pathInEval = 'work/experiments/new.json';
  fs.writeFileSync(
    path.join(evaluator.cwd, pathInEval),
    JSON.stringify({
      topic: 'T1',
      candidateId: 'branch',
      state: 'EVALUATED',
      runId,
      sourceSha256: sha(source),
      measurements: [{ site: 'local', samples: 8, score: 2 }],
    })
  );
  exp({ op: 'receipt', path: pathInEval }, evaluator);
  assert.equal(get('branch').state, 'EVALUATED');
});

test('if notification fails after commit, replay repairs the pointer once; no dispatch window or duplicate score', (t) => {
  const { cwd, act, exp, submit, board } = fixture(t);
  const receipt = submit('lost')(17);
  const unavailable = path.join(boardDirPath(cwd), 'messages.jsonl');
  fs.mkdirSync(unavailable);
  try {
    assert.throws(() => exp(receipt), { code: /^(?:EPERM|EACCES|EISDIR)$/ });
  } finally {
    fs.rmdirSync(unavailable);
  }
  assert.equal(board().messages.length, 0);
  assert.equal(act('add', { name: 'res-dev', brief: 'old' }).ok, true);
  assert.equal(exp(receipt).duplicate, true);
  exp(receipt);
  assert.equal(board().messages.filter((m) => m.kind === 'score').length, 1);
  assert.equal(exp({ op: 'events', state: 'SCORED' }).items.length, 1);
  const fresh = act('dispatch', { message: 'restart @all' });
  assert.doesNotMatch(fresh.subagentDispatch[0].brief, /official score/);
  assert.deepEqual(board().messages.at(-1).mentions, ['res-controller', 'all']);
});

test('warm projection only tails new journal bytes from another process and does not reread history for admission', async (t) => {
  const { cwd, exp, advance, act } = fixture(t);
  for (let n = 0; n < 24; n++) advance('old' + n, 'DRAFT', { hypothesis: 'a'.repeat(450) });
  const input = { state: 'DRAFT', topic: 'T1', candidateId: 'added', hypothesis: 'new' };
  await childJson(cwd, '--data', JSON.stringify(input));
  const read = fs.readSync,
    open = fs.openSync,
    close = fs.closeSync;
  let bytes = 0;
  const fds = new Set();
  try {
    fs.openSync = (p, ...args) => {
      const fd = open(p, ...args);
      if (String(p).endsWith('events.jsonl')) fds.add(fd);
      return fd;
    };
    fs.closeSync = (fd) => {
      fds.delete(fd);
      return close(fd);
    };
    fs.readSync = (fd, ...args) => {
      const n = read(fd, ...args);
      if (fds.has(fd)) bytes += n;
      return n;
    };
    assert.equal(exp({ op: 'events', since: 24 }).items[0].candidateId, 'added');
    assert.ok(bytes > 0 && bytes < 1024, 'tail bytes: ' + bytes);
    const prior = bytes;
    act('add', { name: 'res-specialist', brief: 'new work' });
    assert.equal(bytes, prior);
  } finally {
    fs.readSync = read;
    fs.openSync = open;
    fs.closeSync = close;
  }
});

test('opt-in receipt interrupts a round for acknowledgement, never as a substitute for the remaining reports', async t => {
  const { cwd, act, exp, submit, decide } = fixture(t);
  const start = act('dispatch', { message: 'Independent assessment', roundId: 'study' });
  act('add', { name: 'reader', brief: 'Independent review' });
  const receipt = exp(submit('reference')(5));
  const wait = since => handleSwarmWait({ cwd, as: 'res-controller', since, timeoutMs: 40 });
  const interim = await wait(start.seq);
  assert.equal(interim.woke, true);
  assert.match(interim.decisionPacket, /SCORED/);
  assert.match(interim.decisionPacket, /complete:false status:waiting/);
  assert.deepEqual(interim.round.missingAgents, ['reader']);
  decide('reference', receipt.seq);
  assert.equal((await wait(interim.head)).woke, false);
  handlePostMessage({ cwd, as: 'reader', text: '@res-controller [done] independent limitations' });
  const final = await wait(interim.head);
  assert.match(final.decisionPacket, /complete:true/);
  assert.match(final.decisionPacket, /independent limitations/);
  assert.equal(exp({ op: 'queue', state: 'SCORED' }).items.length, 0);
});
