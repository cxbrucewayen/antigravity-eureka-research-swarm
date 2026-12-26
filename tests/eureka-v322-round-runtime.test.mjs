import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture } from './board-runtime-fixture.mjs';
import {
  drainReactorPendingTurns, handlePostMessage, handleReadBoard, handleSwarmWait,
} from '../plugin/hooks/swarm-mcp-server.mjs';
import { readBoardRoster, readBoardMeta, writeBoardRoster } from '../plugin/hooks/lib-board-store.mjs';
import { claimPendingTurn, scanRunnable } from '../plugin/hooks/lib-reactor-scheduler.mjs';
import { projectGuardDir } from '../plugin/hooks/lib-swarm-scope.mjs';

const ctrl = 'res-controller';
const cli = fileURLToPath(new URL('../plugin/hooks/swarm-mcp-server.mjs', import.meta.url));
function round(t, extra = {}) {
  const f = fixture(t);
  const { cwd, act, board } = f;
  const start = act('dispatch', { message: 'Compare two explanations', roundId: 'R1', ...extra });
  const add = (name, opts = {}) => act('add', { callerRole: ctrl, name, brief: 'Check assumptions independently', ...opts });
  const send = (as, text, opts = {}) => handlePostMessage({ cwd, as, text, ...opts });
  const wait = (since, opts = {}) => handleSwarmWait({ cwd, as: ctrl, since, timeoutMs: 30, ...opts });
  const roster = () => readBoardRoster(board);
  const head = () => readBoardMeta(board).headSeq;
  const runner = name => act('model', { name, runner: 'codex', executionMode: 'cli' });
  return { ...f, start, add, send, wait, roster, head, runner };
}

test('native: staged adds, intervening user input and a heartbeat preserve early reports and the same controller snapshot', async t => {
  const { act, cwd, start, add, send, wait, roster, head } = round(t);
  const origin = roster().members[ctrl].roundOpenedSeq;
  add('theory', { roundId: 'R1' });
  add('reading', { roundId: 'R1' });
  const before = roster().members[ctrl].activeTurnId;
  const first = send('theory', '@res-controller [done] Lemma holds only for finite samples.');
  assert.equal(roster().members[ctrl].activeTurnId, before, 'no wake on a partial barrier');
  add('methods', { roundId: 'R1' });
  assert.equal(roster().members[ctrl].roundOpenedSeq, origin);
  const pending = await wait(start.seq, { mentions_only: false });
  assert.equal(pending.woke, false);
  assert.deepEqual(pending.round.missingAgents, ['reading', 'methods']);
  assert.equal(pending.next_call.arguments.as, ctrl);
  assert.deepEqual(pending.messages, []);
  assert.throws(() => add('new-strategy', { roundId: 'R2' }), { code: 'ROUND_PENDING' });
  act('inject', { message: 'Do not assume independence.' });
  const interim = await wait(pending.head);
  assert.equal(interim.woke, true);
  assert.match(interim.decisionPacket, /complete:false status:waiting/);
  assert.match(interim.decisionPacket, /Do not assume independence/);
  send('reading', 'A published counterexample.', { roundStatus: 'blocked' });
  assert.equal(roster().members.reading.snapshotActiveTurn, false);
  const retry = await wait(interim.head);
  assert.equal(retry.woke, false);
  assert.deepEqual(retry.round.missingAgents, ['methods']);
  const previousTurn = roster().members[ctrl].activeTurnId;
  send('methods', 'No identifiable effect.', { roundStatus: 'failed' });
  const done = await wait(retry.head);
  assert.equal(done.woke, true, 'explicit terminal status wakes even without a mention');
  assert.notEqual(roster().members[ctrl].activeTurnId, previousTurn);
  assert.match(done.decisionPacket, /complete:true/);
  assert.match(done.decisionPacket, /Lemma holds only for finite samples/);
  assert.match(done.decisionPacket, /reading \[blocked\]/);
  assert.match(done.decisionPacket, /methods \[failed\]/);
  assert.match(done.decisionPacket, /Do not assume independence/);
  assert.equal(done.head, head());
  assert.equal(handleReadBoard({ cwd, seqs: [first.seq] }).messages[0].roundId, 'R1');
  assert.equal(act('status').experiments, undefined);
  assert.equal(fs.existsSync(projectGuardDir(cwd, 'experiments')), false);
});

test('validation: malformed round metadata, cross-round reports and historical tags never silently release a round', t => {
  const { add, act, send, head, cwd } = round(t);
  add('proof');
  const before = head();
  for (const roundId of ['../bad', 'x y', 'a'.repeat(65), '', null, 42, ['R1']]) {
    assert.throws(() => act('dispatch', { message: 'do not apply', roundId }), { code: 'INVALID_ROUND_ID' });
    assert.throws(() => add('unused', { roundId }), { code: 'INVALID_ROUND_ID' });
    assert.throws(() => send('proof', '[done]', { roundId }), { code: 'INVALID_ROUND_ID' });
  }
  assert.throws(() => send('proof', '[done]', { roundStatus: 'pending' }), { code: 'INVALID_ROUND_STATUS' });
  assert.throws(() => send('proof', '[done]', { roundId: 'old' }), { code: 'ROUND_MISMATCH' });
  assert.throws(() => add('extra', { roundId: 'R1', roundDeadlineAt: '2026-02-31T14:00:00Z' }), { code: 'INVALID_ROUND_DEADLINE' });
  const invalid = spawnSync(process.execPath, [cli, 'post', '--cwd', cwd, '--as', 'proof', '--text', 'no', '--round-id', '--json'], { encoding: 'utf8' });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr + invalid.stdout, /INVALID_ROUND_ID/);
  assert.equal(head(), before);
});

test('CLI: claim rechecks the barrier; controls do not consume the decision evidence cursor', async t => {
  const { act, board, add, send, cwd, mock, runner, head, trace } = round(t);
  add('analysis');
  add('replication');
  send('analysis', '@res-controller [done] Sensitive to sampling.');
  mock("trace(role); fs.writeFileSync(path.join(dir,'packet-' + (prompt.includes('complete:true')?'final':'control')),prompt); reply('@user-liaison CONTROLLER_STATUS: DISPATCHED noted');");
  runner(ctrl);
  const params = { mainRoot: cwd, boardDir: board, isFrozen: () => false };
  assert.deepEqual(scanRunnable(params), []);
  assert.equal(claimPendingTurn({ ...params, workerName: ctrl }), null);
  act('reprioritize', { message: 'Recheck the cohort boundary' });
  await drainReactorPendingTurns({ cwd });
  assert.match(fs.readFileSync(path.join(board, 'packet-control'), 'utf8'), /complete:false status:waiting/);
  assert.deepEqual(scanRunnable(params), []);
  const since = head();
  send('replication', '@res-controller [blocked] Missing consent data.');
  await drainReactorPendingTurns({ cwd });
  const final = fs.readFileSync(path.join(board, 'packet-final'), 'utf8');
  assert.match(final, /\[DecisionPacket v1\]/);
  assert.match(final, /Sensitive to sampling/);
  assert.match(final, /Missing consent data/);
  assert.match(final, /Recheck the cohort boundary/);
  assert.ok(head() > since);
  assert.equal(trace().trim(), ctrl + '\n' + ctrl);
});

test('CLI: isolated workers, slower negative report, non-zero child exit, one complete controller prompt', async t => {
  const { board, add, cwd, mock, runner, trace, head, roster } = round(t);
  for (const name of ['proof', 'survey', 'replica']) add(name, { workspace: 'share' });
  mock("if(role==='res-controller'){trace('decision'); fs.writeFileSync(path.join(dir,'packet'),prompt); reply('@user-liaison CONTROLLER_STATUS: DISPATCHED ok');}" +
    "else if(role==='replica'){trace('error'); process.exitCode=3;}" +
    "else if(role==='proof'){trace('fast'); reply('@res-controller [done] upper bound holds');}" +
    "else {await new Promise(r=>setTimeout(r,250)); trace('slow'); reply('[blocked] contradictory inclusion criteria');}");
  for (const name of [ctrl, 'proof', 'survey', 'replica']) runner(name);
  const r = roster();
  r.members[ctrl].lastReadSeq = head();
  writeBoardRoster(board, r);
  await drainReactorPendingTurns({ cwd });
  const lines = trace().trim().split('\n');
  assert.equal(lines.at(-1), 'decision');
  assert.deepEqual(lines.slice(0, -1).sort(), ['error', 'fast', 'slow']);
  const prompt = fs.readFileSync(path.join(board, 'packet'), 'utf8');
  assert.match(prompt, /round:R1 complete:true/);
  assert.match(prompt, /upper bound holds/);
  assert.match(prompt, /contradictory inclusion criteria/);
  assert.match(prompt, /replica \[failed\].*WORKER_TURN_ERROR/);
  assert.doesNotMatch(prompt, /SCORED|SUBMIT_READY|OFFICIAL_FEEDBACK_PENDING/);
});

test('native: a quiet deadline returns missing names, a late report completes the round, a new round reuses participants', async t => {
  const { add, send, wait, head, roster } = round(t);
  add('proof', { roundId: 'R1', roundDeadlineAt: new Date(Date.now() + 400).toISOString() });
  const overdue = await wait(head(), { timeoutMs: 2000 });
  assert.equal(overdue.woke, true);
  assert.match(overdue.decisionPacket, /status:incomplete/);
  assert.deepEqual(overdue.round.missingAgents, ['proof']);
  send('proof', '@res-controller [done] First proof');
  assert.match((await wait(overdue.head)).decisionPacket, /complete:true/);
  send(ctrl, '@proof CONTROLLER_STATUS: DISPATCHED Test revised premise', { roundId: 'R2' });
  assert.equal(roster().members.proof.roundId, 'R2');
  const next = await wait(head());
  assert.equal(next.woke, false);
  assert.deepEqual(next.round.missingAgents, ['proof']);
  send('proof', '@res-controller [done] Revised proof');
  const packet = (await wait(next.head)).decisionPacket;
  assert.match(packet, /round:R2 complete:true/);
  assert.doesNotMatch(packet, /First proof/);
});

test('CLI: deadline timer wakes once without pending messages or model polling', async t => {
  const { add, mock, runner, board, cwd, trace, head, roster } = round(t);
  add('missing', { roundId: 'R1', roundDeadlineAt: new Date(Date.now() + 500).toISOString() });
  mock("trace(role);fs.writeFileSync(path.join(dir,'packet'),prompt);reply('@user-liaison CONTROLLER_STATUS: DISPATCHED missing');");
  runner(ctrl);
  const r = roster();
  r.members[ctrl].lastReadSeq = head();
  writeBoardRoster(board, r);
  await drainReactorPendingTurns({ cwd });
  await drainReactorPendingTurns({ cwd });
  assert.equal(trace().trim(), ctrl);
  const prompt = fs.readFileSync(path.join(board, 'packet'), 'utf8');
  assert.match(prompt, /complete:false status:incomplete/);
  assert.match(prompt, /missing:missing/);
});

test('controller: clarification is urgent but does not open a new strategy; explicit cancellation remains visible', async t => {
  const { act, head, add, send, wait } = round(t);
  add('reader');
  add('skeptic');
  const start = head();
  send('reader', '@res-controller [ask] What population?');
  const clarification = await wait(start);
  assert.equal(clarification.woke, true);
  assert.match(clarification.decisionPacket, /Coordination only/);
  assert.equal(act('status').round.status, 'waiting');
  send('reader', '@res-controller [done] Narrow population only');
  assert.deepEqual(act('status').round.missingAgents, ['skeptic']);
  act('kill', { name: 'skeptic' });
  const result = await wait(clarification.head);
  assert.equal(result.round.status, 'ready');
  assert.match(result.decisionPacket, /skeptic \[cancelled\]/);
  assert.equal(act('status').round.status, 'ready');
});

test('a rejected native handoff cannot rebind participants or erase an existing decision window', t => {
  const { add, send, head, roster } = round(t);
  add('proof');
  send('proof', '@res-controller [done] valid premise');
  const before = head();
  assert.throws(() => send(ctrl, '@proof [discuss] missing controller status', { roundId: 'R2' }), {
    code: 'DELIVERY_CONTRACT_UNMET',
  });
  assert.equal(head(), before);
  assert.equal(roster().members[ctrl].roundId, 'R1');
  assert.equal(roster().members.proof.roundId, 'R1');
});

test('stop discards an unfinished cohort; untagged dispatch can start normally without obsolete obligations', async t => {
  const { act, add, wait, head } = round(t);
  add('reader');
  assert.equal(act('status').round.status, 'waiting');
  act('stop');
  act('resume');
  const cursor = head();
  act('dispatch', { message: 'Independent brainstorming' });
  assert.equal(act('status').round, undefined);
  const legacy = await wait(cursor);
  assert.equal(legacy.woke, true);
  assert.equal(legacy.decisionPacket, undefined);
  assert.match(legacy.messages.at(-1).text, /Independent brainstorming/);
});

test('cold CLI round trip: persisted membership, one missing worker, and two terminal reports via real flags', t => {
  const { cwd } = fixture(t);
  const command = (...argv) => {
    const result = spawnSync(process.execPath, [cli, ...argv, '--cwd', cwd, '--json'], { encoding: 'utf8', timeout: 12000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  };
  const start = command('dispatch', '--round-id', 'review:1', '--message', 'Check source coverage');
  const deadline = new Date(Date.now() + 60000).toISOString();
  command('add', '--round-id', 'review:1', '--round-deadline-at', deadline, '--name', 'reader', '--n', '2', '--brief', 'Check independently');
  command('post', '--as', 'reader-1', '--text', 'Overlapping cohorts.', '--round-status', 'ready');
  const pending = command('wait', '--as', ctrl, '--since', String(start.seq), '--timeout-ms', '40');
  assert.equal(pending.woke, false);
  assert.deepEqual(pending.round.missingAgents, ['reader-2']);
  assert.equal(command('status').round.deadlineAt, deadline);
  command('post', '--as', 'reader-2', '--text', 'Translation missing.', '--round-id', 'review:1', '--round-status', 'blocked');
  const decision = command('wait', '--as', ctrl, '--since', String(pending.head), '--timeout-ms', '50');
  assert.match(decision.decisionPacket, /round:review:1 complete:true/);
  assert.match(decision.decisionPacket, /Overlapping cohorts/);
  assert.match(decision.decisionPacket, /Translation missing/);
});

test('stdio MCP: real literature and methods roles report limitations without a score, candidate or code artifact', t => {
  const { cwd } = fixture(t);
  const call = (name, args = {}) => {
    const request = name ? { method: 'tools/call', params: { name, arguments: args } } : { method: 'tools/list' };
    const input = JSON.stringify({ jsonrpc: '2.0', id: 1, ...request }) + '\n';
    const rpc = spawnSync(process.execPath, [cli, '--mcp', '--cwd', cwd], { input, encoding: 'utf8', timeout: 12000 });
    assert.equal(rpc.status, 0, rpc.stderr);
    const result = JSON.parse(rpc.stdout).result;
    assert.ok(result && !result.isError, rpc.stdout);
    return name ? result.structuredContent : result.tools;
  };
  const tools = call();
  const props = name => tools.find(tool => tool.name === name).inputSchema.properties;
  assert.equal(props('swarm').roundDeadlineAt.format, 'date-time');
  assert.ok(props('post_message').roundStatus.enum.includes('blocked'));
  const first = call('swarm', { action: 'dispatch', roundId: 'screening', message: '核对文献范围和方法条件' });
  for (const name of ['res-librarian', 'res-methodologist']) {
    call('swarm', { action: 'add', name, brief: '核对范围与限制', roundId: 'screening' });
  }
  call('post_message', { as: 'res-librarian', roundStatus: 'blocked', text: '@res-controller LIT_STATUS: BLOCKED 缺原始数据表' });
  const pending = call('swarm_wait', { as: ctrl, since: first.seq, timeout_sec: 0.04 });
  assert.equal(pending.woke, false);
  assert.deepEqual(pending.round.missingAgents, ['res-methodologist']);
  call('post_message', { as: 'res-methodologist', text: '@res-controller [blocked] METHOD_STATUS: BLOCKED 外推条件不成立' });
  const done = call('swarm_wait', { as: ctrl, since: pending.head, timeout_sec: 0.04 });
  assert.equal(done.woke, true);
  assert.match(done.decisionPacket, /complete:true/);
  assert.match(done.decisionPacket, /缺原始数据表/);
  assert.match(done.decisionPacket, /外推条件不成立/);
  assert.equal(fs.existsSync(projectGuardDir(cwd, 'experiments')), false);
});
