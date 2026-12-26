import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { handleSwarmAction } from '../plugin/hooks/swarm-mcp-server.mjs';
import { boardDirPath, readBoardRoster } from '../plugin/hooks/lib-board-store.mjs';
import { activeDomainAdapterId, bindDomainAdapterTurn } from '../plugin/hooks/lib-domain-adapter-binding.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v322-r2-'));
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
  const exp = (experiment, options = {}) => act('experiment', { experiment, ...options });
  const advance = (topic, candidateId, state, data = {}) => exp({ topic, candidateId, state, ...data });
  const score = (topic, candidateId, value) => {
    const source = `int ${candidateId} = 1;`;
    const sourcePath = file(`research/${topic}-${candidateId}.cpp`, source);
    const sourceSha256 = sha(source);
    advance(topic, candidateId, 'DRAFT', { hypothesis: 'isolate adapter scope' });
    advance(topic, candidateId, 'FROZEN', { path: sourcePath, sha256: sourceSha256 });
    const runId = `${candidateId}-run`;
    advance(topic, candidateId, 'EVAL_QUEUED', { evaluator: 'user-liaison', runId });
    advance(topic, candidateId, 'EVALUATING', { runId });
    exp({
      op: 'receipt',
      path: file(`experiments/${topic}-${candidateId}.json`, {
        topic, candidateId, state: 'EVALUATED', runId, sourceSha256,
        measurements: [{ site: 'local', samples: 1, score: value }],
      }),
    });
    advance(topic, candidateId, 'SUBMIT_READY');
    const submissionId = `submission-${candidateId}`;
    exp({
      op: 'receipt',
      path: file(`submissions/${topic}-${candidateId}/submitted.json`, {
        topic, candidateId, state: 'SUBMITTED', sourceSha256, submissionId,
      }),
    });
    return exp({
      op: 'receipt',
      path: file(`submissions/${topic}-${candidateId}/score.json`, {
        topic, candidateId, state: 'SCORED', sourceSha256, submissionId, score: value,
      }),
    });
  };
  return { tmp, cwd, file, act, exp, advance, score };
}

test('R2 generic status and dispatch ignore a damaged candidate journal', t => {
  const { cwd, act, exp, score } = fixture(t);
  score('T1', 'candidate', 9);
  const candidate = exp({ op: 'get', topic: 'T1', candidateId: 'candidate' }).candidate;
  const journal = path.join(path.dirname(candidate.source.artifactPath), '..', 'events.jsonl');
  const original = fs.readFileSync(journal, 'utf8');
  fs.writeFileSync(journal, original.slice(0, -4));

  assert.equal(act('status').experiments, undefined);
  assert.equal(act('dispatch', { message: 'continue general research' }).ok, true);
  assert.equal(act('add', { name: 'res-dev', brief: 'continue general research' }).ok, true);
  assert.throws(() => exp({ op: 'queue', state: 'SCORED' }), { code: 'EXPERIMENT_LOG_DAMAGED' });
});

test('R2 candidate feedback is scoped to its topic and never blocks generic worker admission', t => {
  const { file, act, exp, advance, score } = fixture(t);
  score('T1', 'scored', 9);

  const source = 'int t2 = 2;';
  const sourcePath = 'research/T2-pending.cpp';
  const sourceSha256 = sha(source);
  file(sourcePath, source);
  advance('T2', 'pending', 'DRAFT', { hypothesis: 'independent topic' });
  advance('T2', 'pending', 'FROZEN', { path: sourcePath, sha256: sourceSha256 });
  advance('T2', 'pending', 'EVAL_QUEUED', { evaluator: 'user-liaison', runId: 't2-run' });
  advance('T2', 'pending', 'EVALUATING', { runId: 't2-run' });
  assert.equal(exp({ op: 'queue', topic: 'T1', state: 'SCORED' }).items.length, 1);
  assert.equal(act('add', { name: 'res-specialist', brief: 'T2 remains runnable' }).ok, true);
  assert.equal(exp({ op: 'queue', topic: 'T2', state: 'SCORED' }).items.length, 0);
});

test('R2 adapter binding is explicit and expires at the next worker turn', () => {
  const native = { activeTurnId: 'turn-a', wakeCount: 4 };
  assert.equal(bindDomainAdapterTurn(native, 'candidate-evaluation'), true);
  assert.equal(activeDomainAdapterId(native), 'candidate-evaluation');
  native.activeTurnId = 'turn-b';
  assert.equal(activeDomainAdapterId(native), null);

  const cli = { activeTurnId: null, wakeCount: 7 };
  bindDomainAdapterTurn(cli, 'candidate-evaluation');
  assert.equal(activeDomainAdapterId(cli), 'candidate-evaluation');
  cli.wakeCount = 8;
  assert.equal(activeDomainAdapterId(cli), null);
});

test('R2 external EVALUATED receipts release the assigned evaluator binding', t => {
  const { cwd, file, act, advance, exp } = fixture(t);
  act('add', { name: 'res-specialist', brief: 'external evaluation handoff' });
  const source = 'int external_receipt = 1;';
  const sourcePath = 'research/T3-external.cpp';
  const sourceSha256 = sha(source);
  file(sourcePath, source);
  advance('T3', 'external', 'DRAFT', { hypothesis: 'external handoff releases assignment' });
  advance('T3', 'external', 'FROZEN', { path: sourcePath, sha256: sourceSha256 });
  advance('T3', 'external', 'EVAL_QUEUED', { evaluator: 'res-specialist', runId: 'external-run' });
  advance('T3', 'external', 'EVALUATING', { runId: 'external-run' });

  const board = boardDirPath(cwd);
  assert.equal(activeDomainAdapterId(readBoardRoster(board).members['res-specialist']), 'candidate-evaluation');

  exp({
    op: 'receipt',
    path: file('experiments/T3-external.json', {
      topic: 'T3',
      candidateId: 'external',
      state: 'EVALUATED',
      runId: 'external-run',
      sourceSha256,
      measurements: [{ site: 'local', samples: 1, score: 1 }],
    }),
  });

  assert.equal(activeDomainAdapterId(readBoardRoster(board).members['res-specialist']), null);
});

