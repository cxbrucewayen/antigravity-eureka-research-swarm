#!/usr/bin/env node
/**
 * Minimal, model-free acceptance runner for v3.2.2-R2.
 *
 * 0 + 5 + 1:
 *   0 candidate states on the generic path,
 *   5 candidate-adapter states (DRAFT..EVALUATED),
 *   1 RoundBarrier with two terminal reports.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handlePostMessage,
  handleSwarmAction,
  handleSwarmWait,
} from '../plugin/hooks/swarm-mcp-server.mjs';
import { boardDirPath, readBoardRoster } from '../plugin/hooks/lib-board-store.mjs';
import { activeDomainAdapterId } from '../plugin/hooks/lib-domain-adapter-binding.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FOCUSED_TESTS = [
  'tests/eureka-v32-runtime.test.mjs',
  'tests/eureka-v321-feedback.test.mjs',
  'tests/eureka-v322-decision-barrier.test.mjs',
  'tests/eureka-v322-r2-adapter-isolation.test.mjs',
  'tests/eureka-v322-round-runtime.test.mjs',
];

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function makeWorkspace(label, stateRoot) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `eureka-${label}-`));
  const cwd = path.join(tmp, 'workspace');
  fs.mkdirSync(cwd);
  fs.mkdirSync(stateRoot, { recursive: true });
  return { tmp, cwd };
}

function write(cwd, rel, value) {
  const target = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, value);
  return rel;
}

function assertOk(result, label) {
  assert.equal(result?.ok, true, `${label}: ${JSON.stringify(result)}`);
}

function run(command, args, env) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    const detail = (result.stdout || '') + (result.stderr || '');
    throw new Error(`${command} ${args.join(' ')}\n${detail}`);
  }
  return (result.stdout || '') + (result.stderr || '');
}

function parseTapSummary(output) {
  const tests = Number(/# tests (\d+)/.exec(output)?.[1] || 0);
  const pass = Number(/# pass (\d+)/.exec(output)?.[1] || 0);
  const fail = Number(/# fail (\d+)/.exec(output)?.[1] || 0);
  assert.ok(tests > 0, 'focused test run emitted no TAP summary');
  assert.equal(fail, 0, `focused tests reported ${fail} failures`);
  assert.equal(pass, tests, 'focused tests are not all passing');
  return { tests, pass };
}

async function runAdapterSmoke(stateRoot) {
  const { tmp, cwd } = makeWorkspace('r2-adapter', stateRoot);
  try {
    const act = (action, options = {}) => handleSwarmAction({ cwd, action, ...options });
    const experiment = (payload) => act('experiment', { experiment: payload });
    const advance = (topic, candidateId, state, data = {}) =>
      experiment({ topic, candidateId, state, ...data });

    // One evaluator is enough to prove explicit assignment and external release.
    assertOk(act('add', {
      name: 'res-specialist',
      brief: 'R2 acceptance evaluator',
      executionMode: 'subagent',
    }), 'add evaluator');

    const source = 'int candidate() { return 1; }\n';
    const sourcePath = write(cwd, 'research/T-EVAL-c1.cpp', source);
    const sourceSha256 = sha256(source);
    advance('T-EVAL', 'c1', 'DRAFT', { hypothesis: 'minimal adapter smoke' });
    advance('T-EVAL', 'c1', 'FROZEN', { path: sourcePath, sha256: sourceSha256 });
    advance('T-EVAL', 'c1', 'EVAL_QUEUED', { evaluator: 'res-specialist', runId: 'r2-run' });
    advance('T-EVAL', 'c1', 'EVALUATING', { runId: 'r2-run' });

    const board = boardDirPath(cwd);
    assert.equal(
      activeDomainAdapterId(readBoardRoster(board).members['res-specialist']),
      'candidate-evaluation',
      'EVAL_QUEUED creates an explicit evaluator assignment'
    );

    experiment({
      op: 'receipt',
      path: write(cwd, 'experiments/T-EVAL-c1.json', JSON.stringify({
        topic: 'T-EVAL',
        candidateId: 'c1',
        state: 'EVALUATED',
        runId: 'r2-run',
        sourceSha256,
        measurements: [{ site: 'local', samples: 1, score: 1 }],
      })),
    });
    assert.equal(
      activeDomainAdapterId(readBoardRoster(board).members['res-specialist']),
      null,
      'external EVALUATED receipt releases the assignment'
    );

    // Leave another candidate pending, then exercise the generic path.
    const pendingSource = 'int pending() { return 2; }\n';
    const pendingPath = write(cwd, 'research/T-PENDING-c2.cpp', pendingSource);
    const pendingSha256 = sha256(pendingSource);
    advance('T-PENDING', 'c2', 'DRAFT', { hypothesis: 'generic path remains runnable' });
    advance('T-PENDING', 'c2', 'FROZEN', { path: pendingPath, sha256: pendingSha256 });
    advance('T-PENDING', 'c2', 'EVAL_QUEUED', { evaluator: 'res-specialist', runId: 'pending-run' });
    advance('T-PENDING', 'c2', 'EVALUATING', { runId: 'pending-run' });

    assert.equal(act('status').experiments, undefined, 'generic status stays candidate-free');
    assertOk(act('dispatch', { message: 'generic research remains runnable' }), 'generic dispatch');
    assertOk(act('add', {
      name: 'res-dev',
      brief: 'generic research remains runnable',
      executionMode: 'subagent',
    }), 'generic add');

    return { states: 5, generic: 'pass' };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function runBarrierSmoke(stateRoot) {
  const { tmp, cwd } = makeWorkspace('r2-barrier', stateRoot);
  try {
    const act = (action, options = {}) => handleSwarmAction({ cwd, action, ...options });
    const start = act('dispatch', {
      message: 'compare two explanations',
      roundId: 'R1',
      executionMode: 'subagent',
    });
    assertOk(start, 'round dispatch');
    for (const name of ['theory', 'proof']) {
      assertOk(act('add', {
        callerRole: 'res-controller',
        name,
        brief: 'terminal report for R1',
        roundId: 'R1',
        executionMode: 'subagent',
      }), `add ${name}`);
    }

    const first = handlePostMessage({
      cwd,
      as: 'theory',
      text: '@res-controller [done] evidence-A',
      roundId: 'R1',
      roundStatus: 'done',
    });
    assertOk(first, 'theory report');
    const waiting = await handleSwarmWait({
      cwd,
      as: 'res-controller',
      since: start.seq,
      timeoutMs: 30,
      mentions_only: false,
    });
    assert.equal(waiting.woke, false, 'barrier waits for the second participant');

    const second = handlePostMessage({
      cwd,
      as: 'proof',
      text: '@res-controller [blocked] evidence-B',
      roundId: 'R1',
      roundStatus: 'blocked',
    });
    assertOk(second, 'proof report');
    const ready = await handleSwarmWait({
      cwd,
      as: 'res-controller',
      since: waiting.head,
      timeoutMs: 500,
      mentions_only: false,
    });
    assert.equal(ready.woke, true, 'barrier wakes after both terminal reports');
    assert.match(ready.decisionPacket || '', /complete:true/);
    assert.match(ready.decisionPacket || '', /evidence-A/);
    assert.match(ready.decisionPacket || '', /evidence-B/);
    return { reports: 2, packet: 'complete' };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main() {
  const originalEnv = { ...process.env };
  const sessionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'eureka-r2-accept-'));
  const env = {
    ...process.env,
    SWARM_STATE_ROOT: path.join(sessionRoot, 'state'),
    EUREKA_DISABLE_DETACHED_REACTOR: '1',
    EUREKA_MOCK_RUNNERS_JSON: '{}',
  };
  Object.assign(process.env, env);
  try {
    console.log('v3.2.2-R2 minimal acceptance (0 + 5 + 1)');
    console.log('[1/3] static architecture validation');
    run(process.execPath, ['scripts/validate-plugin.mjs'], env);
    console.log('      PASS');

    console.log('[2/3] focused v3.2 runtime tests');
    const output = run(process.execPath, ['--test', ...FOCUSED_TESTS], env);
    const summary = parseTapSummary(output);
    console.log(`      PASS (${summary.pass}/${summary.tests})`);

    console.log('[3/3] direct smoke: generic path + 5 adapter states + 1 barrier');
    const adapter = await runAdapterSmoke(env.SWARM_STATE_ROOT);
    const barrier = await runBarrierSmoke(env.SWARM_STATE_ROOT);
    console.log(`      PASS (adapterStates=${adapter.states}, barrierReports=${barrier.reports})`);
    console.log('RESULT: PASS');
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!Object.hasOwn(originalEnv, key)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
    fs.rmSync(sessionRoot, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch(error => {
  console.error('RESULT: FAIL');
  console.error(error?.stack || error);
  process.exitCode = 1;
});
