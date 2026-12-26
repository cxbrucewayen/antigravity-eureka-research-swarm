import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDecisionPacket,
  classifyDecisionMessage,
  renderDecisionPacket,
} from '../plugin/hooks/lib-decision-packet.mjs';
import {
  barrierHasProtocol,
  createRoundBarrier,
  deriveRoundBarrier,
  isUrgentRoundMessage,
  observeRoundBarrier,
} from '../plugin/hooks/lib-round-barrier.mjs';
import { scanRunnable } from '../plugin/hooks/lib-reactor-scheduler.mjs';
import {
  appendBoardMessageUnlocked,
  boardDirPath,
  readBoardMeta,
  writeBoardRoster,
} from '../plugin/hooks/lib-board-store.mjs';

const report = (seq, agent, text, extra = {}) => ({ seq, agent, text, roundId: 'R1', ...extra });

test('v3.2.2-R1 DecisionPacket keeps current-round reports whole and defers historical chatter by sequence', () => {
  const messages = [
    { seq: 1, agent: 'res-lead', text: 'old unrelated discussion' },
    report(2, 'res-a', 'full A report '.repeat(80)),
    report(3, 'res-b', 'full B report', { done: true }),
    { seq: 4, agent: 'res-reviewer', text: '[CONTRADICTION] local and external evidence disagree' },
  ];
  const packet = buildDecisionPacket({
    messages,
    roundId: 'R1',
    expectedAgents: ['res-a', 'res-b'],
    completedAgents: ['res-b'],
    missingAgents: ['res-a'],
    head: 4,
    budget: 180,
  });
  assert.equal(packet.complete, false);
  assert.deepEqual(packet.missingAgents, ['res-a']);
  assert.equal(packet.requiredMessages.some(m => m.seq === 2), true);
  assert.equal(packet.requiredMessages.some(m => m.seq === 3), true);
  assert.equal(packet.requiredMessages.some(m => m.seq === 4), true);
  assert.deepEqual(packet.deferredSeqs, [1]);
  assert.match(packet.rendered, /full A report/);
  assert.match(packet.rendered, /CONTRADICTION/);
  assert.ok(packet.budgetExceeded, 'required reports remain intact instead of being silently truncated');
});

test('v3.2.2-R1 DecisionPacket marks critical control and failure messages even outside the current round', () => {
  const critical = { seq: 8, agent: 'user-liaison', text: '[URGENT] pause after failed assumption' };
  const cls = classifyDecisionMessage(critical, { roundId: 'R1', expectedAgents: ['res-a'] });
  assert.equal(cls.critical, true);
  assert.equal(cls.urgent, true);
  const packet = buildDecisionPacket({
    messages: [critical, report(9, 'res-a', 'report', { done: true })],
    roundId: 'R1',
    expectedAgents: ['res-a'],
    completedAgents: ['res-a'],
    head: 9,
  });
  assert.equal(packet.complete, true);
  assert.match(renderDecisionPacket(packet), /URGENT/);
});

test('v3.2.2-R1 RoundBarrier waits for every expected participant and accepts blocked reports as terminal evidence', () => {
  const members = [
    { name: 'res-a', roundId: 'R1', state: 'waiting' },
    { name: 'res-b', roundId: 'R1', state: 'waiting' },
    { name: 'res-controller', roundId: 'R1', state: 'waiting' },
  ];
  const first = [report(2, 'res-a', '[done] A', { done: true })];
  const waiting = deriveRoundBarrier({ roundId: 'R1', members, messages: first, openedAtSeq: 1, head: 2 });
  assert.equal(barrierHasProtocol(waiting), true);
  assert.equal(waiting.ready, false);
  assert.deepEqual(waiting.missingAgents, ['res-b']);

  const ready = observeRoundBarrier(waiting, [...first, report(3, 'res-b', '[blocked] B', { roundStatus: 'blocked' })], { head: 3 });
  assert.equal(ready.ready, true);
  assert.equal(ready.status, 'ready');
  assert.deepEqual(ready.completedAgents, ['res-a', 'res-b']);
});

test('v3.2.2-R1 RoundBarrier exposes an incomplete deadline instead of inventing a completion', () => {
  const barrier = createRoundBarrier({ roundId: 'R1', expectedAgents: ['res-a', 'res-b'], deadlineAt: '2020-01-01T00:00:00.000Z' });
  const observed = observeRoundBarrier(barrier, [report(1, 'res-a', '[done]', { done: true })], {
    head: 1,
    now: Date.parse('2020-01-02T00:00:00.000Z'),
  });
  assert.equal(observed.ready, false);
  assert.equal(observed.expired, true);
  assert.equal(observed.status, 'incomplete');
  assert.deepEqual(observed.missingAgents, ['res-b']);
  assert.equal(isUrgentRoundMessage({ kind: 'control', text: 'pause' }), true);
});

test('v3.2.2-R1 scheduler holds the controller until the tagged round barrier is ready', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ers322-barrier-'));
  const oldStateRoot = process.env.SWARM_STATE_ROOT;
  process.env.SWARM_STATE_ROOT = path.join(root, 'state');
  try {
    const boardDir = boardDirPath(root);
    fs.mkdirSync(boardDir, { recursive: true });
    let meta = readBoardMeta(boardDir);
    appendBoardMessageUnlocked(boardDir, meta, { agent: 'user-liaison', text: '@res-controller start', kind: 'brief', roundId: 'R1' });
    meta = readBoardMeta(boardDir);
    appendBoardMessageUnlocked(boardDir, meta, { agent: 'res-a', text: '@res-controller [done] A', roundId: 'R1' });
    meta = readBoardMeta(boardDir);
    appendBoardMessageUnlocked(boardDir, meta, { agent: 'res-b', text: '@res-controller interim', roundId: 'R1' });
    writeBoardRoster(boardDir, {
      schemaVersion: '2.4.2',
      revokedInstanceIds: [],
      members: {
        'res-controller': { name: 'res-controller', state: 'waiting', executionMode: 'cli', cwd: root, lastReadSeq: 1, roundId: 'R1', roundOpenedSeq: 1 },
        'res-a': { name: 'res-a', state: 'waiting', executionMode: 'cli', cwd: root, lastReadSeq: 1, roundId: 'R1', roundOpenedSeq: 1 },
        'res-b': { name: 'res-b', state: 'waiting', executionMode: 'cli', cwd: root, lastReadSeq: 1, roundId: 'R1', roundOpenedSeq: 1 },
      },
    });
    assert.deepEqual(scanRunnable({ mainRoot: root, boardDir, isFrozen: () => false }), []);
    meta = readBoardMeta(boardDir);
    appendBoardMessageUnlocked(boardDir, meta, { agent: 'res-b', text: '@res-controller [done] B', roundId: 'R1' });
    assert.deepEqual(scanRunnable({ mainRoot: root, boardDir, isFrozen: () => false }), ['res-controller']);
  } finally {
    if (oldStateRoot === undefined) delete process.env.SWARM_STATE_ROOT;
    else process.env.SWARM_STATE_ROOT = oldStateRoot;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('evidence replay: four unrelated domains × all six arrival orders, no early consensus or lost dissent', () => {
  const fields = {
    theory: ['The exchange step is valid for finite chains.', 'A limit may not exist.', '反例：无穷递增链没有最大元。'],
    review: ['Seven articles meet the criteria.', 'Two articles share a cohort.', 'A retraction applies to one article.'],
    systems: ['Mean latency improved.', 'Tail latency violates the service target.', 'The clock source changed during the run.'],
    interviews: ['Preference for shorter prompts.', 'Interviews exclude nonreaders.', '撤回同意的访谈须排除。'],
  };
  const orders = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]];
  const expectedAgents = ['author', 'checker', 'skeptic'];
  for (const [roundId, facts] of Object.entries(fields)) {
    const spec = createRoundBarrier({ roundId, expectedAgents });
    for (const order of orders) {
      const messages = order.map((worker, i) => ({
        roundId, agent: expectedAgents[worker], seq: i + 1, text: facts[worker], roundStatus: 'ready',
      }));
      for (const length of [0,1,2,3]) {
        const window = messages.slice(0, length);
        const round = observeRoundBarrier(spec, window);
        assert.equal(round.ready, length === 3);
        const packet = buildDecisionPacket({ round, messages: window, budget: 120 });
        assert.equal(packet.complete, length === 3);
        assert.equal(packet.missingAgents.length, 3 - length);
        for (const message of window) assert.equal(packet.rendered.split(message.text).length, 2);
        for (const message of messages.slice(length)) assert.equal(packet.rendered.includes(message.text), false);
      }
    }
  }
});

test('packet: long evidence retains its middle, late correction and all exact historical pointers with no inflated completion', () => {
  const historic = Array.from({ length: 150 }, (_, i) => ({ seq: i + 1, agent: 'checker', text: 'idle historical chat' }));
  const correction = { seq: 151, agent: 'user-liaison', text: 'Exclude withdrawn interviews.' };
  const finding = report(152, 'checker', 'x'.repeat(8000) + '中文反例' + 'y'.repeat(8000), { roundStatus: 'ready' });
  const packet = buildDecisionPacket({ messages: [...historic, correction, finding], roundId: 'R1', expectedAgents: ['checker', 'skeptic'] });
  assert.deepEqual(packet.missingAgents, ['skeptic']);
  assert.equal(packet.complete, false);
  assert.equal(packet.budgetExceeded, true);
  assert.equal(packet.renderedBytes, Buffer.byteLength(packet.rendered));
  assert.match(packet.rendered, /budgetExceeded/);
  assert.ok(packet.rendered.includes(finding.text));
  assert.match(packet.rendered, /Exclude withdrawn interviews/);
  assert.doesNotMatch(packet.rendered, /idle historical chat/);
  assert.match(packet.rendered, /1-150/);
  assert.deepEqual(packet.deferredSeqs, historic.map(m => m.seq));
});

test('votes are not receipts: duplicates, old instances, assignments, untagged reports and unvalidated CLI posts never fill missing slots', () => {
  const workers = [{ name: 'a', roundId: 'R1' }, { name: 'b', roundId: 'R1', roundJoinedSeq: 4 }];
  const reports = [
    report(1, 'a', '[done]'),
    report(2, 'a', '[done] duplicate'),
    report(3, 'b', '[done] stale'),
    report(4, 'b', '[done] old instance'),
    report(5, 'b', 'Say [done] once finished', { kind: 'brief', done: true }),
    report(6, 'b', '[done] other round', { roundId: 'old' }),
    { seq: 7, agent: 'b', text: '[done] not assigned' },
    report(8, 'b', 'still collecting evidence'),
  ];
  const observe = () => deriveRoundBarrier({ roundId: 'R1', members: workers, messages: reports });
  assert.deepEqual(observe().missingAgents, ['b']);
  Object.assign(workers[1], { state: 'working', executionMode: 'cli' });
  reports.push(report(9, 'b', '[done] before guard'));
  assert.equal(observe().ready, false);
  workers[1].state = 'waiting';
  reports.push(report(10, 'b', '[failed] invalid delivery'));
  assert.equal(observe().ready, true);
  assert.deepEqual(observe().reports.b, { seq: 10, status: 'failed' });
});
