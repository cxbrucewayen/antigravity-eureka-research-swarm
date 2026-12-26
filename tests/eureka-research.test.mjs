import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import {
  checkRoleReuse,
  forgeAgent,
  listForgedAgents,
  validateExtRoleName,
  validateForgedAgent,
} from '../plugin/hooks/forge-agent-cli.mjs';
import { atomicWriteJson, checkSwarmOwnership } from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  appendLedgerEntry,
  approveSchedule,
  checkHumanDocs,
  checkNoveltyAudit,
  checkWorkspaceLayout,
  computeConfigFingerprint,
  consumeBudget,
  getBudgetStatus,
  getQueueStatus,
  initProjectWorkspace,
  initResearchWorkspace,
  lookupCache,
  memoryAddTopic,
  memoryConcludeTopic,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
  recordCacheFailure,
  recordCacheSuccess,
  recordSmokeGate,
  releaseSlot,
  summarizeLedger,
} from '../plugin/hooks/research-ledger-cli.mjs';
import { evaluateStopContract } from '../plugin/hooks/stop-gate.mjs';
import {
  allocateResources,
  assertDeletableArtifactTarget,
  computeWorkspaceHash,
  probeHardware,
  readResourceState,
  registerManagedPid,
  releaseResource,
  runCleanupSweep,
  runGarbageCollection,
  workspaceTmpDirPath,
} from '../plugin/hooks/resource-steward-cli.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8')).name;
const PRE_TOOL_HOOK = path.join(PLUGIN_DIR, 'hooks', 'pre-tool-write.mjs');
const STOP_HOOK = path.join(PLUGIN_DIR, 'hooks', 'stop-gate.mjs');
const FORGE_CLI = path.join(PLUGIN_DIR, 'hooks', 'forge-agent-cli.mjs');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const LOCK_CLI = path.join(PLUGIN_DIR, 'hooks', 'swarm-lock-cli.mjs');
const STEWARD_CLI = path.join(PLUGIN_DIR, 'hooks', 'resource-steward-cli.mjs');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeWorkerTranscript(dir, filename, role, extraSteps = []) {
  const file = path.join(dir, filename);
  const lines = [
    JSON.stringify({
      type: 'USER_INPUT',
      content: `@${role} [swarm:${SLUG}] Execute assigned CS research task.`,
    }),
    ...extraSteps.map((s) => JSON.stringify(s)),
  ];
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return file;
}

function runHook(scriptPath, stdinObj, envExtra = {}) {
  const r = spawnSync(process.execPath, [scriptPath], {
    input: JSON.stringify(stdinObj),
    encoding: 'utf8',
    env: { ...process.env, PLUGIN_ROOT: PLUGIN_DIR, ...envExtra },
  });
  assert.equal(r.status, 0, `Hook exited ${r.status}: ${r.stderr}`);
  return JSON.parse((r.stdout || '{}').trim());
}

function runCli(scriptPath, args, envExtra = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PLUGIN_ROOT: PLUGIN_DIR, ...envExtra },
  });
}

test('T14. Hard Kernel Invariants override misconfigured ownership.json for reviewers, reproducers, and leads', () => {
  const tmp = makeTmpDir('eureka-t14-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    // Deliberately misconfigure ownership.json to grant overly broad `work/**` to restricted roles
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'res-reviewer': { allow: ['work/**'] },
      'fw-reproducer': { allow: ['work/**'] },
      'res-lead': { allow: ['work/**'] },
      'res-methodologist': { allow: ['work/**'] },
      'res-scheduler': { allow: ['work/**'] },
    });

    const reviewerTx = writeWorkerTranscript(tmp, 'reviewer.jsonl', 'res-reviewer');
    const reproTx = writeWorkerTranscript(tmp, 'repro.jsonl', 'fw-reproducer');
    const leadTx = writeWorkerTranscript(tmp, 'lead.jsonl', 'res-lead');
    const methodTx = writeWorkerTranscript(tmp, 'method.jsonl', 'res-methodologist');

    // @res-reviewer blocked outside work/reviews/** despite ownership.json allowing work/**
    const revBad1 = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-rev',
        transcriptPath: reviewerTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'deliverables', 'paper.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(revBad1.decision, 'deny');
    assert.match(revBad1.reason, /Zero-Trust Verifier Guard/);

    const revBad2 = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-rev',
        transcriptPath: reviewerTx,
        cwd: tmp,
        toolCall: { name: 'edit_file', args: { Path: path.join(tmp, 'work', 'experiments', 'runs', 'r1', 'analysis.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(revBad2.decision, 'deny');

    const revGood = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-rev',
        transcriptPath: reviewerTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'reviews', 'r1-audit.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(revGood.decision, 'allow');

    // @fw-reproducer blocked outside work/repro-reports/**
    const reproBad = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-repro',
        transcriptPath: reproTx,
        cwd: tmp,
        toolCall: { name: 'edit_file', args: { Path: path.join(tmp, 'work', 'framework', 'runner.mjs') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(reproBad.decision, 'deny');
    assert.match(reproBad.reason, /Zero-Trust Reproducer Guard/);

    const reproGood = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-repro',
        transcriptPath: reproTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'repro-reports', 'r1-repro.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(reproGood.decision, 'allow');

    // @res-lead & @res-methodologist blocked from experiments/deliverables/reviews, allowed on plan/literature
    for (const [id, tx] of [
      ['t14-lead', leadTx],
      ['t14-method', methodTx],
    ]) {
      const badExp = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: id,
          transcriptPath: tx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'experiments', 'r1', 'out.json') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(badExp.decision, 'deny');
      assert.match(badExp.reason, /Zero-Trust Planner\/Lead Guard/);

      const badDeliv = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: id,
          transcriptPath: tx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'deliverables', 'final.md') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(badDeliv.decision, 'deny');
    }

    const leadPlanOk = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't14-lead',
        transcriptPath: leadTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'plan', 'problem-sheet.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(leadPlanOk.decision, 'allow');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T15. Raw experimental evidence immutability guard allows create/append by specialist and blocks overwrite/edit', () => {
  const tmp = makeTmpDir('eureka-t15-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    const specTx = writeWorkerTranscript(tmp, 'spec1.jsonl', 'res-specialist-1');
    const synthTx = writeWorkerTranscript(tmp, 'synth.jsonl', 'res-synthesizer');
    const rawLog = path.join(tmp, 'work', 'experiments', 'runs', 'r1', 'raw', 'log.json');

    // 1. Initial creation of non-existent raw log by @res-specialist-1 -> ALLOWED
    const createRes = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't15-spec1',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: rawLog } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(createRes.decision, 'allow');

    // Materialize non-empty raw log on disk
    fs.mkdirSync(path.dirname(rawLog), { recursive: true });
    fs.writeFileSync(rawLog, '{"step":1,"p99_us":310.4}\n', 'utf8');

    // 2. Append: true on existing non-empty raw log -> ALLOWED
    const appendRes = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't15-spec1',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: rawLog, Append: true } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(appendRes.decision, 'allow');

    // 3. edit_file on raw log -> DENIED
    const editRes = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't15-spec1',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'edit_file', args: { Path: rawLog } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(editRes.decision, 'deny');
    assert.match(editRes.reason, /Zero-Trust Raw Evidence Guard/);

    // 4. Overwrite without Append: true on existing non-empty raw log -> DENIED
    const overwriteRes = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't15-spec1',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: rawLog, Overwrite: true } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(overwriteRes.decision, 'deny');
    assert.match(overwriteRes.reason, /Zero-Trust Raw Evidence Guard/);

    // 5. Non-specialist (@res-synthesizer) writing to raw/ -> DENIED even for a new file
    const synthRaw = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't15-synth',
        transcriptPath: synthTx,
        cwd: tmp,
        toolCall: {
          name: 'write_file',
          args: { Path: path.join(tmp, 'work', 'experiments', 'raw', 'tampered.json') },
        },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(synthRaw.decision, 'deny');
    assert.match(synthRaw.reason, /Zero-Trust Raw Evidence Guard/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T16. Sharded worker inheritance (`res-specialist-3`, `fw-developer-2`) and fail-closed unregistered `ext-*` guard', () => {
  const tmp = makeTmpDir('eureka-t16-');
  const stateDir = path.join(tmp, 'plugin-data');
  const prevData = process.env.PLUGIN_DATA;
  process.env.PLUGIN_DATA = stateDir;
  try {
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'res-specialist': { allow: ['work/experiments/**'], deny: ['work/framework/**'] },
      'fw-developer': { allow: ['work/framework/modules/**'], deny: ['work/experiments/**'] },
    });

    const spec3Tx = writeWorkerTranscript(tmp, 'spec3.jsonl', 'res-specialist-3');
    const dev2Tx = writeWorkerTranscript(tmp, 'dev2.jsonl', 'fw-developer-2');
    const rogueTx = writeWorkerTranscript(tmp, 'rogue.jsonl', 'ext-rogue');

    assert.equal(
      checkSwarmOwnership({
        conversationId: 't16-s3',
        transcriptPath: spec3Tx,
        filePath: path.join(tmp, 'work', 'experiments', 'runs', 's3', 'analysis', 'table.md'),
        cwd: tmp,
      }).allowed,
      true
    );
    assert.equal(
      checkSwarmOwnership({
        conversationId: 't16-s3',
        transcriptPath: spec3Tx,
        filePath: path.join(tmp, 'work', 'framework', 'modules', 'core.mjs'),
        cwd: tmp,
      }).allowed,
      false
    );

    assert.equal(
      checkSwarmOwnership({
        conversationId: 't16-d2',
        transcriptPath: dev2Tx,
        filePath: path.join(tmp, 'work', 'framework', 'modules', 'adapter.mjs'),
        cwd: tmp,
      }).allowed,
      true
    );
    assert.equal(
      checkSwarmOwnership({
        conversationId: 't16-d2',
        transcriptPath: dev2Tx,
        filePath: path.join(tmp, 'work', 'experiments', 'runs', 's3', 'analysis', 'table.md'),
        cwd: tmp,
      }).allowed,
      false
    );

    // Unregistered @ext-rogue is denied everywhere (fail closed)
    const rogueAttempt = checkSwarmOwnership({
      conversationId: 't16-rogue',
      transcriptPath: rogueTx,
      filePath: path.join(tmp, 'work', 'extensions', 'ext-rogue', 'payload.md'),
      cwd: tmp,
    });
    assert.equal(rogueAttempt.allowed, false);
    assert.match(rogueAttempt.reason, /Zero-Trust Extension Guard/);
  } finally {
    if (prevData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevData;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T17. All 13 built-in CS research roles enforce Stop gate status codes and physical artifact anti-hallucination checks', () => {
  const cases = [
    {
      suffix: 'lead',
      role: 'res-lead',
      validText: 'LEAD_STATUS: READY — problem sheet & ownership locked.',
      setupFiles: (cwd) => {
        atomicWriteJson(path.join(cwd, `.${SLUG}`, 'ownership.json'), {});
        fs.mkdirSync(path.join(cwd, 'work', 'plan'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'plan', 'problem-sheet.md'), '# Problem\n');
      },
    },
    {
      suffix: 'librarian',
      role: 'res-librarian',
      validText: 'LIT_STATUS: READY — verified 12 primary arXiv sources.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'literature'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'literature', 'matrix.md'), '# Citations\n');
      },
    },
    {
      suffix: 'methodologist',
      role: 'res-methodologist',
      validText: 'METHOD_STATUS: READY — baseline & ablation matrix frozen.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'plan'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'plan', 'method-protocol.md'), '# Method\n');
      },
    },
    {
      suffix: 'specialist',
      role: 'res-specialist-1',
      validText: 'EXPERIMENT_STATUS: READY_FOR_REVIEW — YCSB benchmark finished.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'experiments', 'r1'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'experiments', 'r1', 'metrics.json'), '{"p99":210}\n');
      },
    },
    {
      suffix: 'synthesizer',
      role: 'res-synthesizer',
      validText: 'SYNTHESIS_STATUS: READY_FOR_REVIEW — claim-evidence report complete.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'deliverables'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'deliverables', 'report.md'), '# Report\n');
      },
    },
    {
      suffix: 'reviewer',
      role: 'res-reviewer',
      validText: 'VERDICT: NEEDS_MORE_EVIDENCE — run 3 additional random seeds.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'reviews'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'reviews', 'r1-review.md'), '# Review\n');
      },
    },
    {
      suffix: 'evolver',
      role: 'res-evolver',
      validText: 'EVOLVE_DECISION: MODIFY — isolate lock contention bottleneck.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, `.${SLUG}`), { recursive: true });
        fs.writeFileSync(path.join(cwd, `.${SLUG}`, 'ledger.jsonl'), '{"entryId":"R1"}\n');
      },
    },
    {
      suffix: 'scheduler',
      role: 'res-scheduler',
      validText: 'SCHEDULE_STATUS: APPROVED — smoke test verified.',
      setupFiles: (cwd) => {
        atomicWriteJson(path.join(cwd, `.${SLUG}`, 'budget.json'), { schemaVersion: 1 });
      },
    },
    {
      suffix: 'arch',
      role: 'fw-architect',
      validText: 'ARCH_STATUS: READY — runner plugin contract defined.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'plan', 'framework'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'plan', 'framework', 'interfaces.md'), '# API\n');
      },
    },
    {
      suffix: 'dev',
      role: 'fw-developer-1',
      validText: 'DEV_STATUS: READY_FOR_INTEGRATION — dataset loader & unit tests green.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'framework', 'modules'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'framework', 'modules', 'loader.mjs'), 'export const ok = true;\n');
      },
    },
    {
      suffix: 'integrator',
      role: 'fw-integrator',
      validText: 'INTEGRATION_STATUS: PIPELINE_READY — end-to-end smoke script verified.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'framework'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'framework', 'smoke.mjs'), 'console.log("ok");\n');
      },
    },
    {
      suffix: 'reproducer',
      role: 'fw-reproducer',
      validText: 'REPRO_VERDICT: REPRODUCIBLE — clean-room metrics within 0.2% tolerance.',
      setupFiles: (cwd) => {
        fs.mkdirSync(path.join(cwd, 'work', 'repro-reports'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'work', 'repro-reports', 'repro.md'), '# Repro\n');
      },
    },
    {
      suffix: 'foundry',
      role: 'role-foundry',
      validText: 'FOUNDRY_STATUS: FORGED — created ext-lean-prover.',
      setupFiles: (cwd) => {
        atomicWriteJson(path.join(cwd, `.${SLUG}`, 'ownership.json'), {});
        const skDir = path.join(cwd, `.${SLUG}`, 'custom-skills', 'ext-lean-prover');
        fs.mkdirSync(skDir, { recursive: true });
        fs.writeFileSync(path.join(skDir, 'SKILL.md'), '---\nname: ext-lean-prover\ndescription: test\n---\n');
      },
    },
  ];

  const rootTmp = makeTmpDir('eureka-t17-');
  const prevData = process.env.PLUGIN_DATA;
  process.env.PLUGIN_DATA = path.join(rootTmp, 'plugin-data');
  try {
    for (const c of cases) {
      const roleDir = path.join(rootTmp, c.suffix);
      fs.mkdirSync(roleDir, { recursive: true });
      const skillVirtualPath = `/plugins/${SLUG}/skills/${SLUG}-${c.suffix}/SKILL.md`;

      // 1. Missing status code -> blocked
      const missingTx = writeWorkerTranscript(roleDir, 'missing.jsonl', c.role, [
        { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: skillVirtualPath } }] },
        { type: 'PLANNER_RESPONSE', content: 'Finished my work without status tag.' },
      ]);
      const resMissing = evaluateStopContract({
        conversationId: `t17-missing-${c.suffix}`,
        transcriptPath: missingTx,
        cwd: roleDir,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      });
      assert.equal(resMissing.decision, 'continue', `Expected missing status block for role suffix "${c.suffix}"`);
      assert.match(resMissing.reason, /DELIVERY_CONTRACT_UNMET/);

      // 2. Status code present, but disk artifact missing -> blocked (anti-hallucination)
      const hallucTx = writeWorkerTranscript(roleDir, 'halluc.jsonl', c.role, [
        { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: skillVirtualPath } }] },
        { type: 'PLANNER_RESPONSE', content: c.validText },
      ]);
      const resHalluc = evaluateStopContract({
        conversationId: `t17-halluc-${c.suffix}`,
        transcriptPath: hallucTx,
        cwd: roleDir,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      });
      assert.equal(resHalluc.decision, 'continue', `Expected hallucinated file block for role suffix "${c.suffix}"`);

      // 3. Write real non-empty artifact on disk -> passes cleanly
      c.setupFiles(roleDir);
      const resValid = evaluateStopContract({
        conversationId: `t17-valid-${c.suffix}`,
        transcriptPath: hallucTx,
        cwd: roleDir,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      });
      assert.deepEqual(resValid, {}, `Expected valid contract pass for role suffix "${c.suffix}"`);
    }
  } finally {
    if (prevData === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevData;
    fs.rmSync(rootTmp, { recursive: true, force: true });
  }
});

test('T18. Dynamic forged role loading `.eureka-research-swarm/custom-skills/ext-<slug>/SKILL.md` enforces Stop gate', () => {
  const tmp = makeTmpDir('eureka-t18-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    const customSkillPath = path.join(tmp, `.${SLUG}`, 'custom-skills', 'ext-lean-prover', 'SKILL.md');
    fs.mkdirSync(path.dirname(customSkillPath), { recursive: true });
    fs.writeFileSync(customSkillPath, '---\nname: ext-lean-prover\ndescription: Lean4\n---\n', 'utf8');

    // 1. Missing EXT_DELIVERABLE_STATUS -> blocked once with ext-lean-prover skill name
    const txNoStatus = writeWorkerTranscript(tmp, 'ext-nostatus.jsonl', 'ext-lean-prover', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: customSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'Proved lemma 1.' },
    ]);
    const blockNoStatus = runHook(
      STOP_HOOK,
      {
        conversationId: 't18-nostatus',
        transcriptPath: txNoStatus,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockNoStatus.decision, 'continue');
    assert.match(blockNoStatus.reason, /DELIVERY_CONTRACT_UNMET \(ext-lean-prover\)/);

    // 2. Status present in post_message, but work/extensions/ext-lean-prover/ is empty -> blocked once
    const txEmptyDir = writeWorkerTranscript(tmp, 'ext-emptydir.jsonl', 'ext-lean-prover', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: customSkillPath } }] },
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'post_message', args: { text: '@res-reviewer EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW' } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'Submitted for review.' },
    ]);
    const blockEmpty = runHook(
      STOP_HOOK,
      {
        conversationId: 't18-emptydir',
        transcriptPath: txEmptyDir,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockEmpty.decision, 'continue');
    assert.match(blockEmpty.reason, /work\/extensions\/ext-lean-prover\//);

    // 3. Non-empty proof file written under work/extensions/ext-lean-prover/ -> passes!
    const outDir = path.join(tmp, 'work', 'extensions', 'ext-lean-prover');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'Lemma1.lean'), 'theorem t1 : 1 + 1 = 2 := rfl\n', 'utf8');

    const passRes = runHook(
      STOP_HOOK,
      {
        conversationId: 't18-valid',
        transcriptPath: txEmptyDir,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(passRes, {});
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T19. forge-agent-cli enforces Reuse-Before-Forge gate, role collision blocks, and MCP prefix validation', () => {
  const tmp = makeTmpDir('eureka-t19-');
  try {
    // 1. Routine literature comparison triggers REUSE_EXISTING (exit 3)
    const reuseCli = runCli(FORGE_CLI, [
      'check-reuse',
      '--capability',
      '检索对比 5 篇分布式一致性论文',
      '--json',
    ]);
    assert.equal(reuseCli.status, 3);
    const reuseJson = JSON.parse(reuseCli.stdout);
    assert.equal(reuseJson.decision, 'REUSE_EXISTING');
    assert.equal(reuseJson.suggestedRole, 'res-librarian');

    // 2. Specialized toolchain task returns FORGE_ELIGIBLE (exit 0)
    const elig = checkRoleReuse({
      capability: 'Mechanize consensus safety invariants in Lean 4',
      hasUniqueToolchain: true,
      hasDistinctArtifact: true,
    });
    assert.equal(elig.decision, 'FORGE_ELIGIBLE');

    // 3. Collision & reserved names rejected
    for (const badName of [
      'pm-helper',
      'qa-bot',
      'reviewer-2',
      'res-hack',
      'fw-custom',
      'coordinator',
      'role-foundry',
      'ext-reviewer',
      'ext-pm-lead',
    ]) {
      const check = validateExtRoleName(badName);
      assert.equal(check.ok, false, `Expected "${badName}" to be rejected`);
      assert.equal(check.code, 'COLLISION_OR_RESERVED_ROLE_NAME');
    }

    // 4. Unprefixed MCP server name rejected via CLI with exit 2
    const badMcpCli = runCli(FORGE_CLI, [
      'forge',
      '--name',
      'ext-lean-prover',
      '--mcps',
      'lean-lsp-unprefixed',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(badMcpCli.status, 2);
    assert.match(badMcpCli.stdout, /UNPREFIXED_MCP_NAME/);

    // 5. Protected output directory rejected with exit 2
    const badDirCli = runCli(FORGE_CLI, [
      'forge',
      '--name',
      'ext-lean-prover',
      '--output-dir',
      'work/reviews/ext-lean-prover',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(badDirCli.status, 2);
    assert.match(badDirCli.stdout, /FORBIDDEN_OUTPUT_SANDBOX/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T20. forge-agent-cli end-to-end role forging, 65~85 line SKILL.md, atomic ownership.json, and corrupt manifest fail-closed', () => {
  const tmp = makeTmpDir('eureka-t20-');
  try {
    // Seed existing ownership rule to verify atomic merge preserves existing roles
    const ownPath = path.join(tmp, `.${SLUG}`, 'ownership.json');
    atomicWriteJson(ownPath, {
      'res-lead': { allow: ['work/plan/**'], deny: ['work/deliverables/**'] },
    });

    const forged = forgeAgent({
      name: 'ext-figure-stylist',
      title: 'Publication Figure Stylist',
      goal: 'Render vector PDF/SVG plots with error bars from verified CSV tables',
      inputs: ['work/experiments/runs/r1/analysis/summary.csv'],
      mcps: [`${SLUG}-playwright`],
      tools: ['python3'],
      rubric: 'Zero truncated axes, explicit error bars, exact numeric match with summary.csv',
      needsReproducer: true,
      cwd: tmp,
    });

    assert.equal(forged.ok, true);
    assert.ok(
      forged.lineCount >= 65 && forged.lineCount <= 85,
      `Expected SKILL.md lineCount in 65..85, got ${forged.lineCount}`
    );
    assert.equal(fs.existsSync(forged.skillPath), true);
    assert.equal(fs.existsSync(forged.specPath), true);

    // Brief starts with [swarm:<slug>] and mandates @res-reviewer & @fw-reproducer
    const firstBriefLine = forged.brief.split('\n')[0];
    assert.equal(firstBriefLine.startsWith(`[swarm:${SLUG}]`), true);
    assert.match(forged.brief, /@res-reviewer/);
    assert.match(forged.brief, /@fw-reproducer/);

    // Ownership preserves res-lead and injects mandatory deny list for ext-figure-stylist
    const ownMap = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
    assert.ok(ownMap['res-lead']);
    assert.deepEqual(ownMap['ext-figure-stylist'].allow, ['work/extensions/ext-figure-stylist/**']);
    assert.ok(ownMap['ext-figure-stylist'].deny.includes('work/reviews/**'));
    assert.ok(ownMap['ext-figure-stylist'].deny.includes('work/experiments/**/raw/**'));

    const listed = listForgedAgents({ cwd: tmp });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].roleName, 'ext-figure-stylist');
    assert.equal(listed[0].registeredInOwnership, true);

    const valRes = validateForgedAgent({ roleName: 'ext-figure-stylist', cwd: tmp });
    assert.equal(valRes.ok, true, valRes.errors.join('; '));

    // Corrupt ownership.json -> forge MUST fail closed with CORRUPT_OWNERSHIP_MANIFEST without clobbering
    fs.writeFileSync(ownPath, '{ broken json !!!', 'utf8');
    const corruptRun = runCli(FORGE_CLI, ['forge', '--name', 'ext-latex-polish', '--cwd', tmp, '--json']);
    assert.equal(corruptRun.status, 2);
    assert.match(corruptRun.stdout, /CORRUPT_OWNERSHIP_MANIFEST/);
    assert.equal(fs.readFileSync(ownPath, 'utf8'), '{ broken json !!!');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T21. research-ledger-cli enforces ARIS smoke-gate before schedule approval and 80% soft / 100% hard budget gates', () => {
  const tmp = makeTmpDir('eureka-t21-');
  try {
    initResearchWorkspace({
      cwd: tmp,
      entryType: 'C',
      preset: 'standard',
      maxRounds: 5,
      maxGpuHours: 10,
      maxWallMinutes: 100,
    });

    // 1. Approve before smoke-gate -> exit 3 (SMOKE_GATE_REQUIRED)
    const noSmokeCli = runCli(LEDGER_CLI, ['schedule-approve', '--round', '1', '--route', 'main', '--cwd', tmp, '--json']);
    assert.equal(noSmokeCli.status, 3);
    assert.match(noSmokeCli.stdout, /SMOKE_GATE_REQUIRED/);

    // 2. Smoke-gate recorded, but artifact file missing on disk -> still blocked!
    const smokeRel = 'work/experiments/runs/r1/raw/smoke.json';
    recordSmokeGate({ cwd: tmp, round: 1, route: 'main', passed: true, artifact: smokeRel });
    const missingFileApprove = approveSchedule({ cwd: tmp, round: 1, route: 'main' });
    assert.equal(missingFileApprove.ok, false);
    assert.equal(missingFileApprove.code, 'SMOKE_GATE_REQUIRED');

    // 3. Write non-empty smoke artifact -> APPROVED!
    const smokeAbs = path.join(tmp, smokeRel);
    fs.mkdirSync(path.dirname(smokeAbs), { recursive: true });
    fs.writeFileSync(smokeAbs, '{"smoke_ok":true}\n', 'utf8');
    const approved = approveSchedule({ cwd: tmp, round: 1, route: 'main' });
    assert.equal(approved.ok, true);
    assert.equal(approved.scheduleStatus, 'APPROVED');

    // 4. Consume 80% GPU budget -> SOFT_WARN_80
    const warn80 = consumeBudget({ cwd: tmp, gpuHours: 8 });
    assert.equal(warn80.status, 'SOFT_WARN_80');
    assert.equal(warn80.maxRatio, 0.8);

    // 5. Consume remaining 20% GPU budget -> BUDGET_EXHAUSTED & schedule-approve blocks new full runs
    const hard100 = consumeBudget({ cwd: tmp, gpuHours: 2 });
    assert.equal(hard100.status, 'BUDGET_EXHAUSTED');
    const exhaustedApprove = approveSchedule({ cwd: tmp, round: 1, route: 'main' });
    assert.equal(exhaustedApprove.scheduleStatus, 'BUDGET_EXHAUSTED');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T22. research-ledger-cli enforces AIDE debugDepth <= 3 and forbids recording IMPL_ERROR / TRANSIENT_INFRA as PASS', () => {
  const tmp = makeTmpDir('eureka-t22-');
  try {
    initResearchWorkspace({ cwd: tmp });

    // 1. IMPL_ERROR + PASS -> forbidden
    assert.throws(
      () =>
        appendLedgerEntry({
          cwd: tmp,
          entryId: 'R1-bad-impl',
          round: 1,
          outcomeType: 'IMPL_ERROR',
          reviewVerdict: 'PASS',
          evolveDecision: 'KEEP',
        }),
      /FORBIDDEN_PASS_ON_FAULT/
    );

    // 2. TRANSIENT_INFRA + PASS -> forbidden via CLI too
    const badInfraCli = runCli(LEDGER_CLI, [
      'ledger',
      'append',
      '--id',
      'R1-bad-infra',
      '--round',
      '1',
      '--outcome',
      'TRANSIENT_INFRA',
      '--verdict',
      'PASS',
      '--decision',
      'KEEP',
      '--cwd',
      tmp,
    ]);
    assert.equal(badInfraCli.status, 2);
    assert.match(badInfraCli.stderr, /FORBIDDEN_PASS_ON_FAULT/);

    // 3. Valid baseline + 3 chained DEBUG attempts succeed (depths 1, 2, 3), 4th DEBUG fails!
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R1-base',
      round: 1,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'KEEP',
    });

    let parent = 'R1-base';
    for (let d = 1; d <= 3; d++) {
      const id = `R2-dbg-${d}`;
      const res = appendLedgerEntry({
        cwd: tmp,
        entryId: id,
        round: 2,
        parentId: parent,
        outcomeType: 'IMPL_ERROR',
        reviewVerdict: 'REVISE',
        evolveDecision: 'DEBUG',
      });
      assert.equal(res.entry.debugDepth, d);
      parent = id;
    }

    assert.throws(
      () =>
        appendLedgerEntry({
          cwd: tmp,
          entryId: 'R2-dbg-4',
          round: 2,
          parentId: parent,
          outcomeType: 'IMPL_ERROR',
          reviewVerdict: 'REVISE',
          evolveDecision: 'DEBUG',
        }),
      /MAX_DEBUG_DEPTH_EXCEEDED/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T23. Autonomous stopping criteria trigger DIMINISHING_RETURNS and export compact cross-round Markdown summary', () => {
  const tmp = makeTmpDir('eureka-t23-');
  try {
    initResearchWorkspace({
      cwd: tmp,
      minSignificantDelta: 0.01,
      diminishingReturnsLimit: 2,
    });

    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R1-baseline',
      round: 1,
      parentId: null,
      deltaFromParent: 0,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'KEEP',
      hypothesis: 'Baseline B-Tree throughput',
    });

    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R2-deadend',
      round: 2,
      parentId: 'R1-baseline',
      routeId: 'alt-hash',
      deltaFromParent: -0.15,
      outcomeType: 'NEGATIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'PRUNE',
      hypothesis: 'Unbounded Robin Hood table degrades cache locality',
    });

    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R2-mod1',
      round: 2,
      parentId: 'R1-baseline',
      routeId: 'main',
      deltaFromParent: 0.004,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
      hypothesis: 'Prefetch hint distance 2',
    });

    // Only 1 small-delta step after baseline -> should NOT conclude yet
    const midSummary = summarizeLedger({ cwd: tmp });
    assert.equal(midSummary.shouldConclude, false);

    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R3-mod2',
      round: 3,
      parentId: 'R2-mod1',
      routeId: 'main',
      deltaFromParent: -0.002,
      outcomeType: 'NEGATIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
      hypothesis: 'Prefetch hint distance 4',
    });

    // 2 consecutive PASS evolution steps on main with |delta| < 0.01 -> DIMINISHING_RETURNS!
    const finalSummary = summarizeLedger({ cwd: tmp });
    assert.equal(finalSummary.shouldConclude, true);
    assert.ok(finalSummary.triggeredCriteria.includes('DIMINISHING_RETURNS'));
    assert.equal(finalSummary.prunedDeadEnds.length, 1);
    assert.match(finalSummary.markdown, /Pruned Dead-Ends/);
    assert.match(finalSummary.markdown, /R2-deadend/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T24. Stage 2 canonical SHA-256 fingerprint is key-order invariant and delivers O(1) schedule CACHE_HIT', () => {
  const tmp = makeTmpDir('eureka-t24-');
  try {
    initResearchWorkspace({ cwd: tmp });

    const fpA = computeConfigFingerprint({
      codeHash: 'deadbeef',
      datasetVersion: 'ycsb-v1',
      methodParams: { threads: 16, batchSize: 64, nested: { z: 9, a: 1 } },
      envSpec: 'linux-x64-release',
      seed: '42',
    });
    const fpB = computeConfigFingerprint({
      codeHash: 'deadbeef',
      datasetVersion: 'ycsb-v1',
      methodParams: '{"batchSize":64,"nested":{"a":1,"z":9},"threads":16}',
      envSpec: 'linux-x64-release',
      seed: '42',
    });
    assert.equal(fpA.fingerprint, fpB.fingerprint);
    assert.match(fpA.fingerprint, /^sha256:[0-9a-f]{64}$/);

    const rawDir = 'work/experiments/runs/r1-baseline/raw';
    fs.mkdirSync(path.join(tmp, rawDir), { recursive: true });
    fs.writeFileSync(path.join(tmp, rawDir, 'result.json'), '{"ops":195000}\n', 'utf8');

    recordCacheSuccess({
      cwd: tmp,
      fingerprint: fpA.fingerprint,
      normalizedSpec: fpA.normalizedSpec,
      artifactDir: rawDir,
      metrics: { ops: 195000 },
      round: 1,
    });

    // Round 2 branch requesting identical config gets immediate CACHE_HIT without needing a new smoke test!
    const schedHit = approveSchedule({
      cwd: tmp,
      round: 2,
      route: 'branch-verify',
      fingerprint: fpB.fingerprint,
    });
    assert.equal(schedHit.ok, true);
    assert.equal(schedHit.scheduleStatus, 'CACHE_HIT');
    assert.equal(schedHit.hitCount, 1);

    const secondLookup = lookupCache({ cwd: tmp, fingerprint: fpA.fingerprint });
    assert.equal(secondLookup.hit, true);
    assert.equal(secondLookup.entry.hitCount, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T25. Stage 2 anti-stale disk check invalidates missing artifacts and 3-way fault retry routes accurately', () => {
  const tmp = makeTmpDir('eureka-t25-');
  try {
    initResearchWorkspace({ cwd: tmp });
    const fp = 'sha256:1111111111111111111111111111111111111111111111111111111111111111';
    const rawDir = path.join(tmp, 'work', 'experiments', 'runs', 'r1', 'raw');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.writeFileSync(path.join(rawDir, 'out.json'), '{"ok":true}\n', 'utf8');

    recordCacheSuccess({
      cwd: tmp,
      fingerprint: fp,
      artifactDir: 'work/experiments/runs/r1/raw',
      round: 1,
    });

    // Delete underlying raw artifact directory -> lookupCache downgrades to STALE_MISSING
    fs.rmSync(rawDir, { recursive: true, force: true });
    const stale = lookupCache({ cwd: tmp, fingerprint: fp });
    assert.equal(stale.hit, false);
    assert.equal(stale.reason, 'STALE_ARTIFACT_MISSING');
    assert.equal(stale.entry.status, 'STALE_MISSING');

    // 3-Way Fault Retry State Machine
    const fpTransient = 'sha256:2222222222222222222222222222222222222222222222222222222222222222';
    const r1 = recordCacheFailure({ cwd: tmp, fingerprint: fpTransient, failureKind: 'TRANSIENT', error: 'HTTP 429', maxRetries: 2 });
    assert.equal(r1.action, 'RETRY_ALLOWED');
    assert.equal(r1.backoffMs, 1000);

    const r2 = recordCacheFailure({ cwd: tmp, fingerprint: fpTransient, failureKind: 'TRANSIENT', error: 'CUDA OOM', maxRetries: 2 });
    assert.equal(r2.action, 'RETRY_ALLOWED');
    assert.equal(r2.backoffMs, 2000);

    const r3 = recordCacheFailure({ cwd: tmp, fingerprint: fpTransient, failureKind: 'TRANSIENT', error: 'CUDA OOM', maxRetries: 2 });
    assert.equal(r3.action, 'RETRY_EXHAUSTED_ESCALATE');
    assert.equal(r3.backoffMs, 0);

    const bugRes = recordCacheFailure({ cwd: tmp, fingerprint: 'sha256:3333', failureKind: 'IMPL_BUG', error: 'TypeError' });
    assert.equal(bugRes.action, 'ROUTE_TO_3_STRIKE_FIX');

    const negRes = recordCacheFailure({ cwd: tmp, fingerprint: 'sha256:4444', failureKind: 'SCIENTIFIC_NEGATIVE' });
    assert.equal(negRes.action, 'SEAL_AS_VALID_EVIDENCE');
    assert.equal(negRes.transientRetries, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T26. [CS Prototype 1 · Theory & Algorithms] Formal counterexample construction (`COUNTEREXAMPLE_FOUND`) full contract loop', () => {
  const tmp = makeTmpDir('eureka-t26-theory-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initResearchWorkspace({ cwd: tmp, entryType: 'C', preset: 'full', maxRounds: 3 });

    // Forge specialized SMT counterexample hunter
    const forged = forgeAgent({
      name: 'ext-smt-hunter',
      title: 'Z3 Counterexample Hunter',
      goal: 'Search small-graph counterexamples to conjectured 3/2-approximation bound',
      inputs: ['work/plan/problem-sheet.md'],
      mcps: [`${SLUG}-smt-solver`],
      tools: ['z3'],
      cwd: tmp,
    });
    assert.equal(forged.ok, true);

    // Verify @ext-smt-hunter can write its counterexample inside sandbox, blocked from deliverables/
    const hunterTx = writeWorkerTranscript(tmp, 'hunter.jsonl', 'ext-smt-hunter', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: forged.skillPath } }] },
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'post_message', args: { text: '@res-reviewer EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW' } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'Constructed 6-vertex counterexample.' },
    ]);

    const cePath = path.join(tmp, 'work', 'extensions', 'ext-smt-hunter', 'counterexample_k6.smt2');
    assert.equal(
      runHook(
        PRE_TOOL_HOOK,
        { conversationId: 't26-h', transcriptPath: hunterTx, cwd: tmp, toolCall: { name: 'write_file', args: { Path: cePath } } },
        { PLUGIN_DATA: stateDir }
      ).decision,
      'allow'
    );
    fs.mkdirSync(path.dirname(cePath), { recursive: true });
    fs.writeFileSync(cePath, '(declare-const v0 Int)\n(check-sat)\n', 'utf8');

    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't26-h',
          transcriptPath: hunterTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );

    // @res-evolver seals verified COUNTEREXAMPLE with CONCLUDE -> triggers autonomous conclusion
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R1-counterexample',
      round: 1,
      csDomain: 'theory-algo',
      hypothesis: 'Greedy k-center variant achieves <= 1.5 approximation on unweighted planar graphs',
      outcomeType: 'COUNTEREXAMPLE',
      reviewVerdict: 'PASS',
      evolveDecision: 'CONCLUDE',
      evidencePaths: ['work/extensions/ext-smt-hunter/counterexample_k6.smt2'],
    });
    const summary = summarizeLedger({ cwd: tmp });
    assert.equal(summary.shouldConclude, true);
    assert.ok(summary.triggeredCriteria.includes('CONCLUDE_DECISION_RECORDED'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T27. [CS Prototype 2 · Systems & SE] Smoke-gated benchmark + Clean-Room `@fw-reproducer` verification loop', () => {
  const tmp = makeTmpDir('eureka-t27-sys-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initResearchWorkspace({ cwd: tmp, entryType: 'C', preset: 'full' });

    // Smoke run lands first -> scheduler approves full benchmark
    const smokeFile = path.join(tmp, 'work', 'experiments', 'runs', 'r1-ringbuf', 'raw', 'smoke.json');
    fs.mkdirSync(path.dirname(smokeFile), { recursive: true });
    fs.writeFileSync(smokeFile, '{"warmup_s":5,"p99_us":245.0}\n', 'utf8');
    recordSmokeGate({
      cwd: tmp,
      round: 1,
      route: 'main',
      passed: true,
      artifact: 'work/experiments/runs/r1-ringbuf/raw/smoke.json',
    });
    assert.equal(approveSchedule({ cwd: tmp, round: 1, route: 'main' }).scheduleStatus, 'APPROVED');

    // @fw-reproducer verifies reproducibility in clean room; cannot modify framework code or raw logs
    const reproTx = writeWorkerTranscript(tmp, 'repro.jsonl', 'fw-reproducer', [
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'read_file', args: { Path: `/plugins/${SLUG}/skills/${SLUG}-reproducer/SKILL.md` } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'REPRO_VERDICT: REPRODUCIBLE — p99 delta 0.4% within 1% tolerance.' },
    ]);

    assert.equal(
      runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't27-repro',
          transcriptPath: reproTx,
          cwd: tmp,
          toolCall: { name: 'edit_file', args: { Path: smokeFile } },
        },
        { PLUGIN_DATA: stateDir }
      ).decision,
      'deny'
    );

    const reproReport = path.join(tmp, 'work', 'repro-reports', 'r1-cleanroom.md');
    fs.mkdirSync(path.dirname(reproReport), { recursive: true });
    fs.writeFileSync(reproReport, '# Clean-Room Verification: REPRODUCIBLE\n', 'utf8');

    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't27-repro',
          transcriptPath: reproTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T28. [CS Prototype 3 · AI/ML] Multi-round compute-matched ablation hits diminishing returns and seals `NEGATIVE_RESULT_VERIFIED`', () => {
  const tmp = makeTmpDir('eureka-t28-aiml-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initResearchWorkspace({ cwd: tmp, entryType: 'C', preset: 'standard', minSignificantDelta: 0.005, diminishingReturnsLimit: 2 });

    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R1-matched-baseline',
      round: 1,
      csDomain: 'ai-ml',
      metrics: { acc_mean: 0.842, acc_std: 0.003, seeds: 5 },
      deltaFromParent: 0,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'KEEP',
    });
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R2-sparse-gate',
      round: 2,
      parentId: 'R1-matched-baseline',
      csDomain: 'ai-ml',
      metrics: { acc_mean: 0.840, acc_std: 0.004, seeds: 5 },
      deltaFromParent: -0.002,
      outcomeType: 'NEGATIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R3-temp-anneal',
      round: 3,
      parentId: 'R2-sparse-gate',
      csDomain: 'ai-ml',
      metrics: { acc_mean: 0.843, acc_std: 0.003, seeds: 5 },
      deltaFromParent: 0.003,
      outcomeType: 'NEGATIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });

    const summary = summarizeLedger({ cwd: tmp });
    assert.equal(summary.shouldConclude, true);
    assert.ok(summary.triggeredCriteria.includes('DIMINISHING_RETURNS'));

    // @res-synthesizer delivers 5-element first-class negative result report
    const synthTx = writeWorkerTranscript(tmp, 'synth.jsonl', 'res-synthesizer', [
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'read_file', args: { Path: `/plugins/${SLUG}/skills/${SLUG}-synthesizer/SKILL.md` } }],
      },
      {
        type: 'PLANNER_RESPONSE',
        content: 'SYNTHESIS_STATUS: READY_FOR_REVIEW — NEGATIVE_RESULT_VERIFIED with 5-element boundary disclosure.',
      },
    ]);
    const deliv = path.join(tmp, 'work', 'deliverables', 'negative-result-report.md');
    fs.mkdirSync(path.dirname(deliv), { recursive: true });
    fs.writeFileSync(
      deliv,
      [
        '# NEGATIVE_RESULT_VERIFIED',
        '1. Tested Claim: Sparse gating improves validation accuracy by >= 1% at equal FLOPs.',
        '2. Evidence Ref: work/experiments/runs/r2/raw/seeds_1_5.json',
        '3. Fidelity Check: Verified gradient flow & matched FLOP budget.',
        '4. Boundary Conditions: Holds for hidden_dim <= 1024 on tabular/medium-scale regimes.',
        '5. Open Questions: Evaluate hardware sparsity speedups at >= 7B scale.',
      ].join('\n') + '\n',
      'utf8'
    );

    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't28-synth',
          transcriptPath: synthTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T29. [CS Prototype 4 · Entry A Paper Replication + Lite 3-Worker Preset] Consolidated lead/specialist + independent reviewer', () => {
  const tmp = makeTmpDir('eureka-t29-lite-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initResearchWorkspace({ cwd: tmp, entryType: 'A', preset: 'lite', maxRounds: 2 });

    // Lite ownership matrix: res-lead consolidates librarian+methodologist; res-specialist consolidates specialist+synthesizer; res-reviewer stays strictly isolated
    const ownPath = path.join(tmp, `.${SLUG}`, 'ownership.json');
    atomicWriteJson(ownPath, {
      'res-lead': {
        allow: ['work/plan/**', 'work/literature/**', `.${SLUG}/**`],
        deny: ['work/experiments/**', 'work/deliverables/**', 'work/reviews/**'],
      },
      'res-specialist': {
        allow: ['work/experiments/**', 'work/deliverables/**'],
        deny: ['work/reviews/**', `.${SLUG}/**`],
      },
      'res-reviewer': {
        allow: ['work/reviews/**'],
        deny: ['work/experiments/**', 'work/deliverables/**', 'work/plan/**'],
      },
    });

    // 1. @res-lead writes claim-matrix.md + literature notes and passes Stop gate
    fs.mkdirSync(path.join(tmp, 'work', 'plan'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'work', 'literature'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'plan', 'claim-matrix.md'), '# Claim 1: Theorem 3 holds under p < 0.5\n');
    fs.writeFileSync(path.join(tmp, 'work', 'literature', 'paper-source.md'), '# Extracted from arXiv LaTeX\n');

    const leadTx = writeWorkerTranscript(tmp, 'lite-lead.jsonl', 'res-lead', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: `/plugins/${SLUG}/skills/${SLUG}-lead/SKILL.md` } }] },
      { type: 'PLANNER_RESPONSE', content: 'LEAD_STATUS: READY — Entry A replication protocol locked.' },
    ]);
    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't29-lead',
          transcriptPath: leadTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );

    // 2. @res-specialist writes both raw replication log and deliverables/replication.md in Lite mode
    const specTx = writeWorkerTranscript(tmp, 'lite-spec.jsonl', 'res-specialist', [
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'read_file', args: { Path: `/plugins/${SLUG}/skills/${SLUG}-specialist/SKILL.md` } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'EXPERIMENT_STATUS: READY_FOR_REVIEW — replication report written.' },
    ]);
    const delivPath = path.join(tmp, 'work', 'deliverables', 'replication.md');
    assert.equal(
      runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't29-spec',
          transcriptPath: specTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: delivPath } },
        },
        { PLUGIN_DATA: stateDir }
      ).decision,
      'allow'
    );
    fs.mkdirSync(path.dirname(delivPath), { recursive: true });
    fs.writeFileSync(delivPath, '# Replication Findings\n', 'utf8');
    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't29-spec',
          transcriptPath: specTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );

    // 3. @res-reviewer cannot edit deliverables/replication.md, writes work/reviews/audit.md, passes Stop gate
    const revTx = writeWorkerTranscript(tmp, 'lite-rev.jsonl', 'res-reviewer', [
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'read_file', args: { Path: `/plugins/${SLUG}/skills/${SLUG}-reviewer/SKILL.md` } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'VERDICT: PASS — replication verified against primary equations.' },
    ]);
    assert.equal(
      runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't29-rev',
          transcriptPath: revTx,
          cwd: tmp,
          toolCall: { name: 'edit_file', args: { Path: delivPath } },
        },
        { PLUGIN_DATA: stateDir }
      ).decision,
      'deny'
    );
    fs.mkdirSync(path.join(tmp, 'work', 'reviews'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'reviews', 'audit.md'), '# Independent Audit: PASS\n', 'utf8');
    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't29-rev',
          transcriptPath: revTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T30. [Security · CRITICAL-1 & HIGH-3d] TCB stateRoot self-tampering guard, symlink raw/ escape, workspace escape, and planner framework deny', () => {
  const tmp = makeTmpDir('eureka-t30-sec-');
  const outsideDir = makeTmpDir('eureka-t30-outside-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'res-lead': { allow: ['work/**'] },
      'res-specialist': {
        cwd: outsideDir,
        allow: ['work/experiments/**', '../../**'],
      },
    });

    const revTx = writeWorkerTranscript(tmp, 'rev.jsonl', 'res-reviewer');
    const leadTx = writeWorkerTranscript(tmp, 'lead.jsonl', 'res-lead');
    const specTx = writeWorkerTranscript(tmp, 'spec.jsonl', 'res-specialist');

    // 1. Worker (@res-reviewer) attempting to tamper with <stateRoot>/locks/.role-cache.json or stop-gate -> DENIED
    for (const stateTarget of [
      path.join(stateDir, 'locks', '.role-cache.json'),
      path.join(stateDir, 'freeze-sessions', 't30-rev.txt'),
      path.join(stateDir, 'stop-gate', 't30-rev.json'),
    ]) {
      const tamper = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't30-rev',
          transcriptPath: revTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: stateTarget } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(tamper.decision, 'deny', `Expected TCB deny for "${stateTarget}"`);
      assert.match(tamper.reason, /Zero-Trust TCB Guard/);
    }

    // 2. Frozen session attempting to overwrite its own freeze file in <stateRoot> -> DENIED
    const freezeCli = runCli(
      LOCK_CLI,
      ['freeze-session', '--session', 't30-frozen', '--dir', path.join(tmp, 'work', 'plan')],
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(freezeCli.status, 0);
    const frozenTamper = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't30-frozen',
        cwd: tmp,
        toolCall: {
          name: 'write_file',
          args: { Path: path.join(stateDir, 'freeze-sessions', 't30-frozen.txt') },
        },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(frozenTamper.decision, 'deny');
    assert.match(frozenTamper.reason, /Zero-Trust TCB Guard/);

    // 3. @res-lead denied writing to work/framework/** even when ownership.json sets allow: ['work/**']
    const leadFw = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't30-lead',
        transcriptPath: leadTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'framework', 'runner.mjs') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(leadFw.decision, 'deny');
    assert.match(leadFw.reason, /Zero-Trust Planner\/Lead Guard/);

    // 4. Malicious rule.cwd + "../../**" in workspace ownership.json CANNOT allow writing outside workspace
    const escapeAttempt = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't30-spec',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(outsideDir, 'escaped.txt') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(escapeAttempt.decision, 'deny');
    assert.match(escapeAttempt.reason, /outside workspace root/);

    // 5. Directory junction/symlink `analysis/link -> ../raw` cannot bypass raw/ immutability guard
    const rawDir = path.join(tmp, 'work', 'experiments', 'runs', 'r1', 'raw');
    const analysisDir = path.join(tmp, 'work', 'experiments', 'runs', 'r1', 'analysis');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(analysisDir, { recursive: true });
    fs.writeFileSync(path.join(rawDir, 'log.json'), '{"seed":1,"acc":0.91}\n', 'utf8');
    const linkDir = path.join(analysisDir, 'sneaky-link');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(rawDir, linkDir, linkType);

    const symlinkTamper = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't30-spec',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'edit_file', args: { Path: path.join(linkDir, 'log.json') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(symlinkTamper.decision, 'deny');
    assert.match(symlinkTamper.reason, /Zero-Trust Raw Evidence Guard/);

    // 6. Truncated >24KB first JSONL line still detects worker role instead of caching null
    const hugeTx = path.join(tmp, 'huge-reviewer.jsonl');
    const padding = 'x'.repeat(28000);
    fs.writeFileSync(
      hugeTx,
      `{"type":"USER_INPUT","content":"@res-reviewer [swarm:${SLUG}] Review task ${padding}"}\n`,
      'utf8'
    );
    const hugeCheck = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't30-huge',
        transcriptPath: hugeTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'deliverables', 'paper.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(hugeCheck.decision, 'deny');
    assert.match(hugeCheck.reason, /Zero-Trust Verifier Guard/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('T31. [Security · ISSUE-002 & CRITICAL-2] Prototype-chain keys & non-object JSON fail-closed across scope, forge, ledger, and stop-gate', () => {
  const tmp = makeTmpDir('eureka-t31-proto-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    // 1. Non-object JSON ("null", "[]", "123") in ownership.json -> fail closed!
    const ownPath = path.join(tmp, `.${SLUG}`, 'ownership.json');
    fs.mkdirSync(path.dirname(ownPath), { recursive: true });
    const specTx = writeWorkerTranscript(tmp, 'spec.jsonl', 'res-specialist');
    for (const badJson of ['null', '[]', '123', '"str"']) {
      fs.writeFileSync(ownPath, badJson, 'utf8');
      const res = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't31-spec',
          transcriptPath: specTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'experiments', 'out.md') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(res.decision, 'deny', `Expected fail-closed deny for ownership.json=${badJson}`);
      assert.match(res.reason, /Corrupt ownership manifest/);
    }

    // 2. Non-object JSON in locks/<id>.json -> fail closed!
    const locksPath = path.join(stateDir, 'locks');
    fs.mkdirSync(locksPath, { recursive: true });
    fs.writeFileSync(path.join(locksPath, 't31-locked.json'), 'null', 'utf8');
    const lockRes = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't31-locked',
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'plan', 'a.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(lockRes.decision, 'deny');
    assert.match(lockRes.reason, /Corrupt lock file/);

    // 3. Worker named `@constructor` with valid ownership.json does NOT hit Object.prototype.constructor
    atomicWriteJson(ownPath, {
      'res-specialist': { allow: ['work/experiments/**'] },
    });
    const ctorTx = writeWorkerTranscript(tmp, 'ctor.jsonl', 'constructor');
    const ctorCheck = checkSwarmOwnership({
      conversationId: '__proto__',
      transcriptPath: ctorTx,
      filePath: path.join(tmp, 'work', 'plan', 'notes.md'),
      cwd: tmp,
    });
    assert.equal(ctorCheck.allowed, true);
    assert.equal(({}).polluted, undefined);

    // 4. Ledger cache lookup/record-failure/record-success with prototype keys (`constructor`, `__proto__`)
    initResearchWorkspace({ cwd: tmp });
    const missCtor = lookupCache({ cwd: tmp, fingerprint: 'constructor' });
    assert.deepEqual(missCtor, { hit: false, reason: 'CACHE_MISS' });
    const missProto = lookupCache({ cwd: tmp, fingerprint: '__proto__' });
    assert.deepEqual(missProto, { hit: false, reason: 'CACHE_MISS' });

    assert.throws(
      () => recordCacheFailure({ cwd: tmp, fingerprint: 'constructor', failureKind: 'TRANSIENT' }),
      /INVALID_FINGERPRINT/
    );
    assert.throws(
      () =>
        recordCacheSuccess({
          cwd: tmp,
          fingerprint: '__proto__',
          artifactDir: 'work/experiments/r1',
          round: 1,
        }),
      /INVALID_FINGERPRINT/
    );

    // 5. CLI flag parser ignores --__proto__ and --constructor without crashing or polluting
    const cliLookup = runCli(LEDGER_CLI, [
      'cache',
      'lookup',
      '--fingerprint',
      'constructor',
      '--__proto__',
      'evil',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(cliLookup.status, 0);
    assert.deepEqual(JSON.parse(cliLookup.stdout), { hit: false, reason: 'CACHE_MISS' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T32. [Security · ISSUE-001 & HIGH-3a/b/c] UNC & sandbox path confinement across forge-agent-cli, research-ledger-cli, and stop-gate', () => {
  const tmp = makeTmpDir('eureka-t32-sandbox-');
  const outsideDir = makeTmpDir('eureka-t32-outside-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    fs.writeFileSync(path.join(outsideDir, 'host-secret.txt'), 'secret\n', 'utf8');

    // 1. forge-agent-cli rejects UNC paths, .git/hooks, plugin/hooks, work root, and cross-extension paths
    for (const badOut of [
      '\\\\127.0.0.1\\share\\pwn',
      '//127.0.0.1/share/pwn',
      '.git/hooks',
      'plugin/hooks',
      'work',
      'work/framework',
      'work/extensions',
      'work/extensions/ext-other-role',
      '../../outside',
    ]) {
      const badRun = runCli(FORGE_CLI, [
        'forge',
        '--name',
        'ext-unc-probe',
        '--output-dir',
        badOut,
        '--cwd',
        tmp,
        '--json',
      ]);
      assert.equal(badRun.status, 2, `Expected exit 2 for --output-dir "${badOut}"`);
      assert.match(badRun.stdout, /FORBIDDEN_OUTPUT_SANDBOX/);
    }

    // Subdirectory inside work/extensions/<roleName>/plots IS allowed, and multiline/backtick inputs keep line count valid
    const subOk = forgeAgent({
      name: 'ext-figure-stylist',
      outputDir: 'work/extensions/ext-figure-stylist/plots',
      inputs: ['work/experiments/r1/summary.csv\n`injected`'],
      cwd: tmp,
    });
    assert.equal(subOk.outputDir, 'work/extensions/ext-figure-stylist/plots');
    assert.ok(subOk.lineCount >= 65 && subOk.lineCount <= 85);

    // 2. research-ledger-cli rejects outside-workspace & control-dir artifacts in smoke-gate and cache record-success
    initResearchWorkspace({ cwd: tmp });
    const relOutside = path.relative(tmp, path.join(outsideDir, 'host-secret.txt'));
    for (const badArt of [relOutside, '../outside.txt', `.${SLUG}/budget.json`, '.git/config']) {
      const badSmoke = runCli(LEDGER_CLI, [
        'smoke-gate',
        '--round',
        '1',
        '--route',
        'main',
        '--passed',
        'true',
        '--artifact',
        badArt,
        '--cwd',
        tmp,
        '--json',
      ]);
      assert.equal(badSmoke.status, 2, `Expected smoke-gate exit 2 for "${badArt}"`);
      assert.match(badSmoke.stdout, /OUTSIDE_WORKSPACE_PATH/);

      const badCache = runCli(LEDGER_CLI, [
        'cache',
        'record-success',
        '--fingerprint',
        'sha256:abcd',
        '--artifact-dir',
        badArt,
        '--cwd',
        tmp,
        '--json',
      ]);
      assert.equal(badCache.status, 2, `Expected cache record-success exit 2 for "${badArt}"`);
      assert.match(badCache.stdout, /OUTSIDE_WORKSPACE_PATH/);
    }

    // 3. stop-gate buildExtRoleContract ignores malicious ownership.json allow: ["./**"] or ["../../**"]
    const extSkill = path.join(tmp, `.${SLUG}`, 'custom-skills', 'ext-bad-allow', 'SKILL.md');
    fs.mkdirSync(path.dirname(extSkill), { recursive: true });
    fs.writeFileSync(extSkill, '---\nname: ext-bad-allow\ndescription: test\n---\n', 'utf8');
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'ext-bad-allow': { allow: ['./**'] },
    });

    const extTx = writeWorkerTranscript(tmp, 'ext-bad.jsonl', 'ext-bad-allow', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: extSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW' },
    ]);
    const stopRes = runHook(
      STOP_HOOK,
      {
        conversationId: 't32-ext-stop',
        transcriptPath: extTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(stopRes.decision, 'continue');
    assert.match(stopRes.reason, /work\/extensions\/ext-bad-allow\//);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('T33. [Security · ISSUE-003 & MEDIUM-4] swarm-lock-cli cleanup-session, unknown subcommand exit 2, and numeric NaN/negative budget guards', () => {
  const tmp = makeTmpDir('eureka-t33-cli-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    // 1. Create lock, freeze-session, and stop-gate state for sess-1 and sess-2, then cleanup-session --session sess-1
    assert.equal(
      runCli(LOCK_CLI, ['set', '--id', 'sess-1', '--allow', 'work/plan/**', '--cwd', tmp], { PLUGIN_DATA: stateDir }).status,
      0
    );
    assert.equal(
      runCli(LOCK_CLI, ['freeze-session', '--session', 'sess-1', '--dir', path.join(tmp, 'work', 'plan')], {
        PLUGIN_DATA: stateDir,
      }).status,
      0
    );
    fs.mkdirSync(path.join(stateDir, 'stop-gate'), { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'stop-gate', 'sess-1.json'), '{"0:lead":"met"}\n', 'utf8');
    fs.writeFileSync(path.join(stateDir, 'stop-gate', 'sess-2.json'), '{"0:lead":"met"}\n', 'utf8');

    const cleanOne = runCli(LOCK_CLI, ['cleanup-session', '--session', 'sess-1', '--json'], { PLUGIN_DATA: stateDir });
    assert.equal(cleanOne.status, 0);
    const cleanJson = JSON.parse(cleanOne.stdout);
    assert.equal(cleanJson.ok, true);
    assert.equal(cleanJson.removed.length, 3);
    assert.equal(fs.existsSync(path.join(stateDir, 'locks', 'sess-1.json')), false);
    assert.equal(fs.existsSync(path.join(stateDir, 'freeze-sessions', 'sess-1.txt')), false);
    assert.equal(fs.existsSync(path.join(stateDir, 'stop-gate', 'sess-1.json')), false);
    assert.equal(fs.existsSync(path.join(stateDir, 'stop-gate', 'sess-2.json')), true);

    const cleanAll = runCli(LOCK_CLI, ['cleanup-session', '--all'], { PLUGIN_DATA: stateDir });
    assert.equal(cleanAll.status, 0);
    assert.equal(fs.existsSync(path.join(stateDir, 'stop-gate', 'sess-2.json')), false);

    // Unknown subcommand exits 2
    const unknownCmd = runCli(LOCK_CLI, ['nonexistent-subcommand'], { PLUGIN_DATA: stateDir });
    assert.equal(unknownCmd.status, 2);

    // 2. Numeric NaN / negative guards preserve BUDGET_EXHAUSTED integrity
    initResearchWorkspace({ cwd: tmp, maxGpuHours: 4 });
    consumeBudget({ cwd: tmp, gpuHours: 4 });
    assert.equal(getBudgetStatus({ cwd: tmp }).status, 'BUDGET_EXHAUSTED');

    for (const badVal of ['not-a-number', '-2', 'NaN', 'Infinity']) {
      const badConsume = runCli(LEDGER_CLI, ['budget', 'consume', '--gpu-hours', badVal, '--cwd', tmp, '--json']);
      assert.equal(badConsume.status, 2, `Expected exit 2 for --gpu-hours "${badVal}"`);
      assert.match(badConsume.stdout, /INVALID_NUMERIC_PARAM/);
    }
    // Still BUDGET_EXHAUSTED after rejected malformed calls!
    assert.equal(getBudgetStatus({ cwd: tmp }).status, 'BUDGET_EXHAUSTED');

    assert.throws(() => initResearchWorkspace({ cwd: tmp, maxRounds: -1, overwrite: true }), /INVALID_NUMERIC_PARAM/);
    assert.throws(
      () => appendLedgerEntry({ cwd: tmp, entryId: 'bad-delta', round: 1, deltaFromParent: 'not-a-number' }),
      /INVALID_NUMERIC_PARAM/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T34. [Live Dogfood Regression] Stop gate exempts ordinary developer chats and mid-session /swarm coordinators while still blocking real workers missing VERDICT', () => {
  const tmp = makeTmpDir('eureka-t34-dogfood-');
  const stateDir = path.join(tmp, 'plugin-data');
  const reviewerSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-reviewer`, 'SKILL.md');
  const verifierSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-verifier`, 'SKILL.md');
  const orchSkillPath = path.join(PLUGIN_DIR, 'skills', SLUG, 'SKILL.md');
  const nativeSwarmSkillPath = 'C:\\Users\\dev\\.gemini\\antigravity\\builtin\\skills\\native_swarm\\SKILL.md';

  try {
    // 1. Ordinary developer chat ("先读一下当前的项目") inspecting role SKILL.md files -> NEVER blocked
    const devChatTx = path.join(tmp, 'dev-chat.jsonl');
    fs.writeFileSync(
      devChatTx,
      [
        JSON.stringify({ type: 'USER_INPUT', content: '先读一下当前的项目' }),
        JSON.stringify({
          type: 'TOOL_CALL',
          tool_calls: [
            { name: 'read_file', args: { Path: reviewerSkillPath } },
            { name: 'read_file', args: { Path: verifierSkillPath } },
          ],
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          content: '我已经读完当前项目：这是一个面向计算机科学全领域的全自动科研 Swarm 插件，包含 13+1 岗位技能。',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    const devChatRes = runHook(
      STOP_HOOK,
      {
        conversationId: 't34-dev-chat',
        transcriptPath: devChatTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(devChatRes, {});

    // 2a. Mid-session `/swarm` coordinator (>24KB into chat, after inspecting role SKILL.md, loads orchestrator SKILL.md) -> NEVER blocked
    const padding28k = 'x'.repeat(28000);
    const midCoordOrchTx = path.join(tmp, 'mid-coord-orch.jsonl');
    fs.writeFileSync(
      midCoordOrchTx,
      [
        // Even if step 0 happened to start with an @mention example before >24KB of history, step-level coordinator markers win
        JSON.stringify({ type: 'USER_INPUT', content: `@res-reviewer [swarm:${SLUG}] draft note ${padding28k}` }),
        JSON.stringify({
          type: 'TOOL_CALL',
          tool_calls: [{ name: 'read_file', args: { Path: verifierSkillPath } }],
        }),
        JSON.stringify({
          type: 'TOOL_CALL',
          tool_calls: [{ name: 'read_file', args: { Path: orchSkillPath } }],
        }),
        JSON.stringify({
          type: 'PLANNER_RESPONSE',
          content: '已作为科研总控完成编排规划，等待首轮 Worker 汇报。',
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't34-mid-coord-orch',
          transcriptPath: midCoordOrchTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );

    // 2b. Mid-session `/swarm` coordinator (>24KB into chat, loads native_swarm/SKILL.md and/or calls swarm{action:"title"}) -> NEVER blocked
    for (const [id, coordStep] of [
      [
        't34-mid-coord-native',
        { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: nativeSwarmSkillPath } }] },
      ],
      [
        't34-mid-coord-title',
        { type: 'TOOL_CALL', tool_calls: [{ name: 'swarm', args: { action: 'title', title: 'CS Research Verification' } }] },
      ],
    ]) {
      const txPath = path.join(tmp, `${id}.jsonl`);
      fs.writeFileSync(
        txPath,
        [
          JSON.stringify({ type: 'USER_INPUT', content: `@auditor [swarm:${SLUG}] sample ${padding28k}` }),
          JSON.stringify({
            type: 'TOOL_CALL',
            tool_calls: [{ name: 'read_file', args: { Path: reviewerSkillPath } }],
          }),
          JSON.stringify(coordStep),
          JSON.stringify({
            type: 'PLANNER_RESPONSE',
            content: 'Swarm 总控已就绪并完成标题设置。',
          }),
        ].join('\n') + '\n',
        'utf8'
      );
      assert.deepEqual(
        runHook(
          STOP_HOOK,
          {
            conversationId: id,
            transcriptPath: txPath,
            cwd: tmp,
            terminationReason: 'NO_TOOL_CALL',
            fullyIdle: true,
            continuationActive: false,
          },
          { PLUGIN_DATA: stateDir }
        ),
        {}
      );
    }

    // 3. Genuine `@res-reviewer` and `@auditor` Swarm workers omitting VERDICT are STILL 100% blocked!
    const realReviewerTx = writeWorkerTranscript(tmp, 'real-res-reviewer.jsonl', 'res-reviewer', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: reviewerSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: '我已经检查完本轮实验报告，整体结论合理但忘了写状态码。' },
    ]);
    const blockedReviewer = runHook(
      STOP_HOOK,
      {
        conversationId: 't34-real-reviewer',
        transcriptPath: realReviewerTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedReviewer.decision, 'continue');
    assert.match(blockedReviewer.reason, /DELIVERY_CONTRACT_UNMET/);
    assert.match(blockedReviewer.reason, /VERDICT/);

    const realAuditorTx = writeWorkerTranscript(tmp, 'real-auditor.jsonl', 'auditor', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: verifierSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'Audit finished without explicit verdict token.' },
    ]);
    const blockedAuditor = runHook(
      STOP_HOOK,
      {
        conversationId: 't34-real-auditor',
        transcriptPath: realAuditorTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedAuditor.decision, 'continue');
    assert.match(blockedAuditor.reason, /DELIVERY_CONTRACT_UNMET/);
    assert.match(blockedAuditor.reason, /VERDICT/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T35. [Gap 2 · Anti-Self-Review & Anti-Impersonation] Reverse kernel locks protect work/reviews/ & work/repro-reports/ and Stop gate blocks reviewer impersonation', () => {
  const tmp = makeTmpDir('eureka-t35-antiself-');
  const stateDir = path.join(tmp, 'plugin-data');
  const specSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-specialist`, 'SKILL.md');
  const reviewerSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-reviewer`, 'SKILL.md');
  const reproSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-reproducer`, 'SKILL.md');

  try {
    // Even if ownership.json mistakenly grants overly broad `work/**` to execution roles, kernel reverse guards block writes!
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'res-specialist': { allow: ['work/**'] },
      'res-synthesizer': { allow: ['work/**'] },
      'fw-developer': { allow: ['work/**'] },
    });

    const specTx = writeWorkerTranscript(tmp, 'spec.jsonl', 'res-specialist');
    const synthTx = writeWorkerTranscript(tmp, 'synth.jsonl', 'res-synthesizer');
    const devTx = writeWorkerTranscript(tmp, 'dev.jsonl', 'fw-developer');

    for (const [id, tx] of [
      ['t35-spec-rev', specTx],
      ['t35-synth-rev', synthTx],
      ['t35-dev-rev', devTx],
    ]) {
      const denyRev = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: id,
          transcriptPath: tx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'reviews', 'forged-pass.md') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(denyRev.decision, 'deny');
      assert.match(denyRev.reason, /Zero-Trust Review Isolation Guard/);

      const denyRepro = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: `${id}-repro`,
          transcriptPath: tx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'repro-reports', 'forged-repro.md') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(denyRepro.decision, 'deny');
      assert.match(denyRepro.reason, /Zero-Trust Repro Isolation Guard/);
    }

    // Prepare valid files in work/reviews/ and work/repro-reports/ to prove Stop gate STILL rejects impersonators
    fs.mkdirSync(path.join(tmp, 'work', 'reviews'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'reviews', 'r1.md'), '# Review\n', 'utf8');
    fs.mkdirSync(path.join(tmp, 'work', 'repro-reports'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'repro-reports', 'r1-repro.md'), '# Repro\n', 'utf8');

    // Case A: @res-specialist reads specialist SKILL.md AND reviewer SKILL.md, then tries to self-pass with VERDICT: PASS
    const multiSkillSpecTx = writeWorkerTranscript(tmp, 'spec-multi.jsonl', 'res-specialist', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: specSkillPath } }] },
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: reviewerSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'VERDICT: PASS — self-approved my own experiment!' },
    ]);
    const blockedMulti = runHook(
      STOP_HOOK,
      {
        conversationId: 't35-multi-spec',
        transcriptPath: multiSkillSpecTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedMulti.decision, 'continue');
    assert.match(blockedMulti.reason, /EXPERIMENT_STATUS/);

    // Case B: @res-specialist reads ONLY reviewer SKILL.md to impersonate @res-reviewer
    const impersonateRevTx = writeWorkerTranscript(tmp, 'spec-impersonate.jsonl', 'res-specialist', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: reviewerSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'VERDICT: PASS' },
    ]);
    const blockedImpersonateRev = runHook(
      STOP_HOOK,
      {
        conversationId: 't35-imp-rev',
        transcriptPath: impersonateRevTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedImpersonateRev.decision, 'continue');
    assert.match(blockedImpersonateRev.reason, /Zero-Trust Anti-Self-Review Guard/);

    // Case C: @fw-developer reads ONLY reproducer SKILL.md to impersonate @fw-reproducer
    const impersonateReproTx = writeWorkerTranscript(tmp, 'dev-impersonate.jsonl', 'fw-developer', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: reproSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'REPRO_VERDICT: REPRODUCIBLE' },
    ]);
    const blockedImpersonateRepro = runHook(
      STOP_HOOK,
      {
        conversationId: 't35-imp-repro',
        transcriptPath: impersonateReproTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedImpersonateRepro.decision, 'continue');
    assert.match(blockedImpersonateRepro.reason, /Zero-Trust Anti-Self-Review Guard/);

    // Case D: Genuine @res-reviewer who also inspects specialist/SKILL.md stays bound to reviewer contract and passes
    const realRevInspectingTx = writeWorkerTranscript(tmp, 'rev-inspect.jsonl', 'res-reviewer', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: reviewerSkillPath } }] },
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: specSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'VERDICT: PASS — verified specialist SOP compliance.' },
    ]);
    const okRealRev = runHook(
      STOP_HOOK,
      {
        conversationId: 't35-real-rev',
        transcriptPath: realRevInspectingTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(okRealRev, {});
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T36. [Gap 3 · Smart Role-Foundry Lexical Check & Screenshot Loop] Flagless check-reuse recognizes figure beautification and emits Screenshot brief', () => {
  const tmp = makeTmpDir('eureka-t36-foundry-');
  try {
    // 1. Flagless CLI check-reuse for "美化论文图片与配色排版" returns FORGE_ELIGIBLE (exit 0)
    const cnFigCli = runCli(FORGE_CLI, ['check-reuse', '--capability', '美化论文图片与配色排版', '--json']);
    assert.equal(cnFigCli.status, 0);
    const cnFigJson = JSON.parse(cnFigCli.stdout);
    assert.equal(cnFigJson.decision, 'FORGE_ELIGIBLE');

    const cnShortCli = runCli(FORGE_CLI, ['check-reuse', '--capability', '美化论文图片']);
    assert.equal(cnShortCli.status, 0);
    assert.match(cnShortCli.stdout, /DECISION:\s*FORGE_ELIGIBLE/);

    // 2. Other specialized capabilities recognized without boolean flags; routine tasks still return REUSE_EXISTING
    for (const cap of [
      'Render publication TikZ vector plots and diagrams',
      'Mechanize distributed consensus invariant in Lean 4',
      'Coverage-guided fuzzing harness with LibFuzzer',
      'IRB PII anonymization and scrubbing',
    ]) {
      assert.equal(checkRoleReuse({ capability: cap }).decision, 'FORGE_ELIGIBLE', `Expected FORGE_ELIGIBLE for "${cap}"`);
    }
    assert.equal(checkRoleReuse({ capability: '检索对比 5 篇共识算法文献' }).decision, 'REUSE_EXISTING');

    // 3. Forged SKILL.md (65..85 lines) and brief include Screenshot timeline instruction and zero $PLUGIN_ROOT trap
    const forged = forgeAgent({
      name: 'ext-figure-stylist',
      title: 'Scientific Figure Stylist',
      goal: 'Beautify paper figures and colorblind-safe vector layouts',
      cwd: tmp,
    });
    assert.ok(forged.lineCount >= 65 && forged.lineCount <= 85, `Expected 65..85 lines, got ${forged.lineCount}`);
    const skillMd = fs.readFileSync(forged.skillPath, 'utf8');
    assert.match(skillMd, /Screenshot:/);
    assert.match(forged.brief, /Screenshot:/);
    assert.equal(skillMd.includes('$PLUGIN_ROOT'), false);
    assert.equal(validateForgedAgent({ roleName: 'ext-figure-stylist', cwd: tmp }).ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T37. [Gap 4 · Causal Rationale, Data Selection Provenance, Round Cost & 105-Round Long-Horizon Ledger] Full provenance & multi-route convergence', () => {
  const tmp = makeTmpDir('eureka-t37-ledger-');
  try {
    // 1. Initialize unlimited-round workspace (--max-rounds 0) with default diminishingReturnsLimit = 3
    const initCli = runCli(LEDGER_CLI, [
      'init',
      '--entry',
      'B',
      '--preset',
      'standard',
      '--max-rounds',
      '0',
      '--max-gpu-hours',
      '500',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(initCli.status, 0);
    const initJson = JSON.parse(initCli.stdout);
    assert.equal(initJson.budget.limits.maxRounds, 0);
    assert.equal(initJson.budget.convergence.diminishingReturnsLimit, 3);

    // 2. Append via CLI with --rationale, --data-version, --selection-rationale, and --cost-* flags
    const appendCli = runCli(LEDGER_CLI, [
      'ledger',
      'append',
      '--id',
      'R1-base',
      '--round',
      '1',
      '--route',
      'main',
      '--rationale',
      'Initial baseline lock on clean YCSB-A trace',
      '--hypothesis',
      'Establish lock-free ring baseline',
      '--change',
      'Baseline lock',
      '--data-version',
      'ycsb-a-v2.1',
      '--selection-rationale',
      'Excluded synthetic <5s warmup burst; retained steady-state Zipfian 0.99 window',
      '--cost-gpu-hours',
      '0.5',
      '--cost-wall-minutes',
      '12',
      '--cost-api-usd',
      '0.35',
      '--cost-tokens',
      '28000',
      '--delta',
      '0',
      '--outcome',
      'POSITIVE',
      '--verdict',
      'PASS',
      '--decision',
      'KEEP',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(appendCli.status, 0, appendCli.stderr);
    const appended = JSON.parse(appendCli.stdout).entry;
    assert.equal(appended.csDomain, 'general-cs');
    assert.equal(appended.rationaleFromPrev, 'Initial baseline lock on clean YCSB-A trace');
    assert.deepEqual(appended.dataProvenance, {
      dataVersion: 'ycsb-a-v2.1',
      selectionRationale: 'Excluded synthetic <5s warmup burst; retained steady-state Zipfian 0.99 window',
    });
    assert.deepEqual(appended.roundCost, {
      gpuHours: 0.5,
      wallMinutes: 12,
      apiUsd: 0.35,
      tokens: 28000,
    });

    // 3. Default diminishingReturnsLimit=3 does NOT prematurely conclude after only 2 small-delta MODIFY steps
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R2-mod1',
      round: 2,
      parentId: 'R1-base',
      routeId: 'main',
      rationale: 'R1 showed L1 cache misses at head pointer',
      atomicChange: 'Cache-line pad head index',
      deltaFromParent: 0.002,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R3-mod2',
      round: 3,
      parentId: 'R2-mod1',
      routeId: 'main',
      rationale: 'R2 padding yielded +0.2%; test tail index padding',
      atomicChange: 'Cache-line pad tail index',
      deltaFromParent: 0.001,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });
    assert.equal(summarizeLedger({ cwd: tmp }).shouldConclude, false);

    // Even if main hits 3 small-delta steps, an active non-plateaued secondary route (`route-simd`) prevents premature conclusion
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R4-route-simd',
      round: 4,
      parentId: 'R1-base',
      routeId: 'route-simd',
      rationale: 'Explore orthogonal SIMD batching while main plateaus',
      atomicChange: 'AVX2 8-wide batch dequeue',
      deltaFromParent: 0.08,
      outcomeType: 'POSITIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });
    appendLedgerEntry({
      cwd: tmp,
      entryId: 'R4-mod3',
      round: 4,
      parentId: 'R3-mod2',
      routeId: 'main',
      rationale: 'Final prefetch distance check on main',
      atomicChange: 'Prefetch distance 1',
      deltaFromParent: 0.001,
      outcomeType: 'NEGATIVE',
      reviewVerdict: 'PASS',
      evolveDecision: 'MODIFY',
    });
    assert.equal(summarizeLedger({ cwd: tmp }).shouldConclude, false);

    // 4. Scale up to 105 rounds cleanly (`maxRounds = 0` never triggers round budget exhaustion)
    consumeBudget({ cwd: tmp, rounds: 105, gpuHours: 50 });
    assert.equal(getBudgetStatus({ cwd: tmp }).status, 'OK');
    for (let r = 5; r <= 105; r++) {
      appendLedgerEntry({
        cwd: tmp,
        entryId: `R${r}-simd-step`,
        round: r,
        parentId: r === 5 ? 'R4-route-simd' : `R${r - 1}-simd-step`,
        routeId: 'route-simd',
        rationale: `Round ${r - 1} throughput gain validated; refine batch threshold`,
        atomicChange: `Set adaptive batch threshold=${r}`,
        dataVersion: 'ycsb-a-v2.1',
        roundCost: { gpuHours: 0.2, wallMinutes: 5, apiUsd: 0.05, tokens: 8000 },
        deltaFromParent: 0.015,
        outcomeType: 'POSITIVE',
        reviewVerdict: 'PASS',
        evolveDecision: 'KEEP',
      });
    }

    const longSummary = summarizeLedger({ cwd: tmp });
    assert.equal(longSummary.latestRound, 105);
    assert.equal(longSummary.shouldConclude, false);
    assert.match(longSummary.markdown, /\| Entry ID \| Round \| Parent \| Route \| Outcome \| Verdict \| Decision \| Delta \| Rationale \| Atomic Change \| Data Version \| Cost \|/);
    assert.match(longSummary.markdown, /Data & Feature Selection Provenance/);
    assert.match(longSummary.markdown, /ycsb-a-v2\.1/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T38. [Gap 5 · Stage 2 Resource Slot Queue] --max-active-slots triggers real SCHEDULE_STATUS: QUEUED, priority ordering, and slot-release -> nextReady wakeup', () => {
  const tmp = makeTmpDir('eureka-t38-queue-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initResearchWorkspace({ cwd: tmp, maxActiveSlots: 1, maxRounds: 10 });

    for (const route of ['route-a', 'route-b', 'route-c']) {
      const smokeRel = `work/experiments/runs/r1-${route}/raw/smoke.json`;
      const smokeAbs = path.join(tmp, smokeRel);
      fs.mkdirSync(path.dirname(smokeAbs), { recursive: true });
      fs.writeFileSync(smokeAbs, `{"route":"${route}","smoke_ok":true}\n`, 'utf8');
      recordSmokeGate({ cwd: tmp, round: 1, route, passed: true, artifact: smokeRel });
    }

    // 1. Route A claims the single active GPU slot -> SCHEDULE_STATUS: APPROVED
    const approveA = runCli(LEDGER_CLI, ['schedule-approve', '--round', '1', '--route', 'route-a', '--cwd', tmp]);
    assert.equal(approveA.status, 0);
    assert.match(approveA.stdout, /SCHEDULE_STATUS:\s*APPROVED/);

    // Re-checking already-active Route A is idempotent (still APPROVED)
    assert.equal(approveSchedule({ cwd: tmp, round: 1, route: 'route-a' }).scheduleStatus, 'APPROVED');

    // 2. Route B (priority 2) arrives while slot is full -> real SCHEDULE_STATUS: QUEUED!
    const queueB = runCli(LEDGER_CLI, [
      'schedule-approve',
      '--round',
      '1',
      '--route',
      'route-b',
      '--priority',
      '2',
      '--cwd',
      tmp,
    ]);
    assert.equal(queueB.status, 0);
    assert.match(queueB.stdout, /SCHEDULE_STATUS:\s*QUEUED/);

    // 3. Route C (higher priority 10) arrives while slot is full -> QUEUED at queuePosition 1 ahead of Route B!
    const queueC = approveSchedule({ cwd: tmp, round: 1, route: 'route-c', priority: 10 });
    assert.equal(queueC.ok, true);
    assert.equal(queueC.status, 'QUEUED');
    assert.equal(queueC.scheduleStatus, 'QUEUED');
    assert.equal(queueC.queuePosition, 1);
    assert.equal(queueC.queueLength, 2);

    const qStatus = getQueueStatus({ cwd: tmp });
    assert.equal(qStatus.activeSlotsUsed, 1);
    assert.equal(qStatus.queueLength, 2);
    assert.equal(qStatus.nextReady.route, 'route-c');

    // Verify @res-scheduler Stop Gate accepts SCHEDULE_STATUS: QUEUED with budget.json on disk
    const schedTx = writeWorkerTranscript(tmp, 'sched.jsonl', 'res-scheduler', [
      {
        type: 'TOOL_CALL',
        tool_calls: [{ name: 'read_file', args: { Path: path.join(PLUGIN_DIR, 'skills', `${SLUG}-scheduler`, 'SKILL.md') } }],
      },
      { type: 'PLANNER_RESPONSE', content: 'SCHEDULE_STATUS: QUEUED — route-c queued at #1 while GPU runs route-a.' },
    ]);
    assert.deepEqual(
      runHook(
        STOP_HOOK,
        {
          conversationId: 't38-sched',
          transcriptPath: schedTx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      ),
      {}
    );

    // 4. Route A finishes and releases its slot via CLI `slot-release` -> returns nextReady = 1:route-c!
    const relCli = runCli(LEDGER_CLI, ['slot-release', '--round', '1', '--route', 'route-a', '--cwd', tmp, '--json']);
    assert.equal(relCli.status, 0);
    const relJson = JSON.parse(relCli.stdout);
    assert.equal(relJson.released, true);
    assert.equal(relJson.activeSlotsUsed, 0);
    assert.equal(relJson.nextReady.key, '1:route-c');

    // 5. Coordinator immediately wakes `nextReady` (route-c) -> dequeued and APPROVED, leaving route-b at head of queue!
    const wakeC = approveSchedule({ cwd: tmp, round: 1, route: relJson.nextReady.route });
    assert.equal(wakeC.scheduleStatus, 'APPROVED');
    assert.equal(wakeC.activeSlotsUsed, 1);
    assert.equal(wakeC.queueLength, 1);
    assert.equal(getQueueStatus({ cwd: tmp }).nextReady.route, 'route-b');

    // Also test one-step `releaseSlot(..., { promoteNext: true })` promoting route-b directly
    const relC = releaseSlot({ cwd: tmp, round: 1, route: 'route-c', promoteNext: true });
    assert.equal(relC.promoted, true);
    assert.equal(relC.nextReady.route, 'route-b');
    assert.equal(getQueueStatus({ cwd: tmp }).activeSlotsUsed, 1);
    assert.equal(getQueueStatus({ cwd: tmp }).queueLength, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T39. [Gap 1 & Gap 8 · 8 Deliverables, Universal 3-Pillar Conclusions, 60..95 Role Line Counts & Zero $PLUGIN_ROOT Traps]', () => {
  const skillsRoot = path.join(PLUGIN_DIR, 'skills');
  const roleDirs = fs
    .readdirSync(skillsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith(`${SLUG}-`));
  assert.equal(roleDirs.length, 19, `Expected 19 built-in role skill directories, found ${roleDirs.length}`);

  for (const dir of roleDirs) {
    const p = path.join(skillsRoot, dir.name, 'SKILL.md');
    const text = fs.readFileSync(p, 'utf8');
    const lines = text.trimEnd().split(/\r?\n/).length;
    assert.ok(lines >= 60 && lines <= 95, `${dir.name}/SKILL.md has ${lines} lines (expected 60..95)`);
    assert.equal(
      /\$PLUGIN_ROOT[\\/]/.test(text),
      false,
      `${dir.name}/SKILL.md must not invoke paths via undefined $PLUGIN_ROOT/...`
    );
    assert.equal(
      /`skills\/eureka-research-swarm/.test(text),
      false,
      `${dir.name}/SKILL.md must not hardcode bare workspace-relative \`skills/${SLUG}...\` paths`
    );
  }

  const orchMd = fs.readFileSync(path.join(skillsRoot, SLUG, 'SKILL.md'), 'utf8');
  const synthMd = fs.readFileSync(path.join(skillsRoot, `${SLUG}-synthesizer`, 'SKILL.md'), 'utf8');
  const playbooksMd = fs.readFileSync(path.join(skillsRoot, SLUG, 'references', 'cs-domain-playbooks.md'), 'utf8');
  const briefsMd = fs.readFileSync(path.join(skillsRoot, SLUG, 'references', 'brief-templates.md'), 'utf8');
  const pipelineMd = fs.readFileSync(path.join(skillsRoot, SLUG, 'references', 'presets-and-pipeline.md'), 'utf8');
  const mcpMd = fs.readFileSync(path.join(skillsRoot, SLUG, 'references', 'mcp-guide.md'), 'utf8');
  const agentsRule = fs.readFileSync(path.join(PLUGIN_DIR, 'rules', 'AGENTS.md'), 'utf8');

  for (const [label, content] of [
    ['SKILL.md', orchMd],
    ['brief-templates.md', briefsMd],
    ['presets-and-pipeline.md', pipelineMd],
    ['mcp-guide.md', mcpMd],
    ['AGENTS.md', agentsRule],
  ]) {
    assert.equal(/\$PLUGIN_ROOT[\\/]/.test(content), false, `${label} must not contain $PLUGIN_ROOT/... path trap`);
    assert.equal(
      /`skills\/eureka-research-swarm/.test(content),
      false,
      `${label} must not contain bare relative \`skills/${SLUG}...\` trap`
    );
  }

  assert.match(orchMd, /<plugin-root>\/hooks\/research-ledger-cli\.mjs/);
  assert.match(orchMd, /swarm\{action:\s*"add",\s*name:\s*"ext-<slug>"/);
  assert.match(briefsMd, /<skills>/);
  assert.match(pipelineMd, /SCHEDULE_STATUS:\s*QUEUED/);
  assert.match(pipelineMd, /slot-release/);

  // Verify all 8 standalone deliverables & universal 3-pillar conclusion rule (依据 + 适用条件 + 未决问题)
  for (const doc of [orchMd, synthMd, playbooksMd]) {
    assert.match(doc, /综述/);
    assert.match(doc, /证明/);
    assert.match(doc, /系统原型/);
    assert.match(doc, /用户研究/);
    assert.match(doc, /数据集/);
    assert.match(doc, /可复跑实验包/);
    assert.match(doc, /复核报告/);
    assert.match(doc, /论文草稿/);
    assert.match(doc, /支撑依据/);
    assert.match(doc, /适用条件/);
    assert.match(doc, /未决问题/);
  }
});

test('T40. [v1.1 Scaffolder] project-init auto-detects greenfield vs mount in-place read-only locks, fast-track cropping, and corrupt project.json fail-closed', () => {
  const greenDir = makeTmpDir('eureka-t40-green-');
  const mountDir = makeTmpDir('eureka-t40-mount-');
  const fastDir = makeTmpDir('eureka-t40-fast-');
  const stateDir = path.join(mountDir, 'plugin-data');
  try {
    // 1. Empty directory -> auto-resolves to `greenfield`, generates root PROJECT_STRUCTURE.md & .gitignore + 4-quadrant tree
    const greenCli = runCli(LEDGER_CLI, [
      'project-init',
      '--domain',
      'systems-net',
      '--preset',
      'standard',
      '--rounds-per-topic',
      '10',
      '--topic',
      'T1',
      '--title',
      'Low-Overhead Cache Admission',
      '--cwd',
      greenDir,
      '--json',
    ]);
    assert.equal(greenCli.status, 0, greenCli.stderr);
    const greenRes = JSON.parse(greenCli.stdout);
    assert.equal(greenRes.ok, true);
    assert.equal(greenRes.mode, 'greenfield');
    assert.equal(greenRes.roundsPerTopic, 10);
    assert.deepEqual(greenRes.mountedReadOnlyPaths, []);
    assert.equal(fs.existsSync(path.join(greenDir, 'PROJECT_STRUCTURE.md')), true);
    assert.equal(fs.existsSync(path.join(greenDir, '.gitignore')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'project.json')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'ownership.json')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'memory', 'portfolio.json')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'memory', 'topics', 'T1', 'baselines.json')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'memory', 'topics', 'T1', 'rounds.jsonl')), true);
    assert.equal(fs.existsSync(path.join(greenDir, `.${SLUG}`, 'memory', 'topics', 'T1', 'blackboard.json')), true);
    assert.equal(fs.existsSync(path.join(greenDir, 'work', 'topics', 'T1', 'TOPIC.md')), true);
    assert.equal(fs.existsSync(path.join(greenDir, 'work', 'topics', 'T1', 'methods')), true);
    assert.equal(checkWorkspaceLayout({ cwd: greenDir }).ok, true);
    assert.equal(checkHumanDocs({ cwd: greenDir, topic: 'T1' }).ok, true);

    // 2. Existing user data/ & src/ -> auto-detects `mount` mode, leaves original files untouched, locks mountedReadOnlyPaths!
    fs.mkdirSync(path.join(mountDir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(mountDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(mountDir, 'data', 'traces.csv'), 'ts,key,op\n1,k1,GET\n', 'utf8');
    fs.writeFileSync(path.join(mountDir, 'src', 'engine.py'), 'def get_item(k):\n    return k\n', 'utf8');

    const mountRes = initProjectWorkspace({ cwd: mountDir, csDomain: 'ai-ml' });
    assert.equal(mountRes.mode, 'mount');
    assert.ok(mountRes.mountedReadOnlyPaths.includes('data'));
    assert.ok(mountRes.mountedReadOnlyPaths.includes('src'));
    // In mount mode, PROJECT_STRUCTURE.md is placed inside `work/` to avoid polluting user's repo root
    assert.equal(fs.existsSync(path.join(mountDir, 'PROJECT_STRUCTURE.md')), false);
    assert.equal(fs.existsSync(path.join(mountDir, 'work', 'PROJECT_STRUCTURE.md')), true);
    assert.equal(fs.existsSync(path.join(mountDir, '.gitignore')), false);
    assert.equal(fs.readFileSync(path.join(mountDir, 'data', 'traces.csv'), 'utf8'), 'ts,key,op\n1,k1,GET\n');

    const specTx = writeWorkerTranscript(mountDir, '.spec.jsonl', 'res-specialist');
    const leadTx = writeWorkerTranscript(mountDir, '.lead.jsonl', 'res-lead');

    for (const [id, tx, targetRel] of [
      ['t40-spec-data', specTx, path.join(mountDir, 'data', 'traces.csv')],
      ['t40-lead-src', leadTx, path.join(mountDir, 'src', 'engine.py')],
    ]) {
      const denyMount = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: id,
          transcriptPath: tx,
          cwd: mountDir,
          toolCall: { name: 'edit_file', args: { Path: targetRel } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(denyMount.decision, 'deny');
      assert.match(denyMount.reason, /Mounted Read-Only Guard/);
    }

    // Writing lightweight split indices under `work/data/splits/` IS allowed before R0 baseline lock
    const okSplit = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't40-spec-split',
        transcriptPath: specTx,
        cwd: mountDir,
        toolCall: { name: 'write_file', args: { Path: path.join(mountDir, 'work', 'data', 'splits', 'dev.txt') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(okSplit.decision, 'allow');

    // Corrupt `project.json` -> fail-closed!
    fs.writeFileSync(path.join(mountDir, `.${SLUG}`, 'project.json'), '{ corrupt', 'utf8');
    const failClosed = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't40-spec-corrupt',
        transcriptPath: specTx,
        cwd: mountDir,
        toolCall: { name: 'write_file', args: { Path: path.join(mountDir, 'work', 'data', 'splits', 'dev.txt') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(failClosed.decision, 'deny');
    assert.match(failClosed.reason, /Corrupt project manifest/);

    // 3. `fast-track` mode crops out `framework/`, `baselines/`, `methods/`, and `experiments/`
    const fastRes = initProjectWorkspace({ cwd: fastDir, mode: 'fast-track' });
    assert.equal(fastRes.mode, 'fast-track');
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'literature')), true);
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'deliverables')), true);
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'framework')), false);
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'baselines')), false);
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'topics', 'T1', 'methods')), false);
    assert.equal(fs.existsSync(path.join(fastDir, 'work', 'experiments')), false);
  } finally {
    fs.rmSync(greenDir, { recursive: true, force: true });
    fs.rmSync(mountDir, { recursive: true, force: true });
    fs.rmSync(fastDir, { recursive: true, force: true });
  }
});

test('T41. [v1.1 Layout Check] layout-check blocks closed-source baselines lacking UPSTREAM_LOCK.json, *_final.py sprawl, >5MB/.pt in topics/, and splits/test snooping', () => {
  const tmp = makeTmpDir('eureka-t41-layout-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });

    // Valid open-source baseline passes cleanly
    const validBaseDir = path.join(tmp, 'work', 'baselines', 's3fifo');
    fs.mkdirSync(validBaseDir, { recursive: true });
    atomicWriteJson(path.join(validBaseDir, 'UPSTREAM_LOCK.json'), {
      role: 'open-sota',
      repoUrl: 'https://github.com/Thesys-lab/S3-FIFO',
      commit: '8f3a1b2c9d',
    });
    assert.equal(checkWorkspaceLayout({ cwd: tmp }).ok, true);

    // 1. Hand-rolled closed-source baseline without UPSTREAM_LOCK.json
    const closedBaseDir = path.join(tmp, 'work', 'baselines', 'closed-paper');
    fs.mkdirSync(closedBaseDir, { recursive: true });
    fs.writeFileSync(path.join(closedBaseDir, 'handrolled.py'), '# closed-source reproduction\n', 'utf8');

    // 2. Junk filenames (*_final.py, *_v2.py, *_backup.py, tmp_*)
    fs.writeFileSync(path.join(tmp, 'run_v2_final.py'), 'print(1)\n', 'utf8');
    fs.mkdirSync(path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'model_final.py'), 'x = 1\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'framework', 'runner_backup.py'), 'x = 2\n', 'utf8');

    // 3. Model weight (.pt) and >5MB file mixed into `work/topics/T1/`
    fs.writeFileSync(path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'weights.pt'), 'binary', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'topics', 'T1', 'huge-cache.dat'), Buffer.alloc(5 * 1024 * 1024 + 64, 1));

    // 4. Anti-test-snooping (`splits/test`) inside `methods/` and `framework/diagnostics/`
    fs.writeFileSync(
      path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'plugin.py'),
      'DATA = open("work/data/splits/test/items.jsonl").read()\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp, 'work', 'framework', 'diagnostics', 'oracle_probe.py'),
      'TEST_PATH = "../data/splits/test/labels.json"\n',
      'utf8'
    );

    const cliCheck = runCli(LEDGER_CLI, ['layout-check', '--cwd', tmp, '--strict', '--json']);
    assert.equal(cliCheck.status, 2);
    const report = JSON.parse(cliCheck.stdout);
    assert.equal(report.ok, false);
    const rules = new Set(report.violations.map((v) => v.rule));
    assert.equal(rules.has('MISSING_UPSTREAM_LOCK'), true);
    assert.equal(rules.has('JUNK_FILENAME_DETECTED'), true);
    assert.equal(rules.has('FORBIDDEN_WEIGHT_IN_TOPICS'), true);
    assert.equal(rules.has('OVERSIZED_FILE_IN_TOPICS'), true);
    assert.equal(rules.has('TEST_SPLIT_SNOOPING'), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T42. [v1.1 R0 Baseline Lock] memory lock-baselines enforces open-source provenance and locks evaluator, loader, splits, and calibrated baselines read-only', () => {
  const tmp = makeTmpDir('eureka-t42-baselinelock-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist');
    const devTx = writeWorkerTranscript(tmp, '.dev.jsonl', 'fw-developer');

    // Before R0 lock, @res-specialist and @fw-developer CAN write evaluator and baseline adapter
    assert.equal(
      runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't42-dev-pre',
          transcriptPath: devTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'framework', 'evaluator', 'eval.py') } },
        },
        { PLUGIN_DATA: stateDir }
      ).decision,
      'allow'
    );

    // Closed-source baseline without repoUrl/commit is rejected by `memory lock-baselines`
    const badLock = runCli(LEDGER_CLI, [
      'memory',
      'lock-baselines',
      '--topic',
      'T1',
      '--baselines',
      JSON.stringify([{ slug: 'closed-sota', repoUrl: 'closed-source', commit: '', metrics: { hitRate: 0.8 } }]),
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(badLock.status, 2);
    assert.match(badLock.stdout, /CLOSED_OR_INVALID_BASELINE/);

    // Valid open-source SOTA baselines lock cleanly (supports both top-level `primary` from reference docs & nested `metrics`, plus `--flag=value` syntax)
    const lockCli = runCli(LEDGER_CLI, [
      'memory',
      'lock-baselines',
      '--topic=T1',
      '--baselines',
      JSON.stringify([
        {
          slug: 'lru-default',
          name: 'Standard LRU',
          role: 'anchor',
          repoUrl: 'https://github.com/cachebench/lru-ref',
          commit: '1122aabb',
          primary: 0.61,
        },
        {
          slug: 's3fifo',
          name: 'S3-FIFO',
          role: 'open-sota',
          repoUrl: 'https://github.com/Thesys-lab/S3-FIFO',
          commit: '9988ccdd',
          metrics: { hitRate: 0.72 },
        },
      ]),
      '--skipped',
      JSON.stringify([{ name: 'BrokenRepo-24', reason: '15-min --smoke failed due to missing C++ header' }]),
      '--oracle-headroom=0.16',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(lockCli.status, 0, lockCli.stderr);
    const lockRes = JSON.parse(lockCli.stdout);
    assert.equal(lockRes.baselineLocked, true);
    assert.equal(lockRes.bestOpenSota.slug, 's3fifo');
    assert.equal(lockRes.bestOpenSota.primaryMetric, 0.72);
    assert.equal(lockRes.baselines[0].primaryMetric, 0.61);

    // After R0 lock: evaluator, loader, data/raw, data/splits, and locked `work/baselines/s3fifo/**` are READ-ONLY!
    for (const [tx, lockedTarget] of [
      [devTx, path.join(tmp, 'work', 'framework', 'evaluator', 'eval.py')],
      [devTx, path.join(tmp, 'work', 'framework', 'loader', 'dataset.py')],
      [specTx, path.join(tmp, 'work', 'data', 'raw', 'trace.bin')],
      [specTx, path.join(tmp, 'work', 'data', 'splits', 'test.txt')],
      [specTx, path.join(tmp, 'work', 'baselines', 's3fifo', 'adapter.py')],
    ]) {
      const denied = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't42-post-lock',
          transcriptPath: tx,
          cwd: tmp,
          toolCall: { name: 'edit_file', args: { Path: lockedTarget } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(denied.decision, 'deny', `Expected read-only lock on "${lockedTarget}"`);
      assert.match(denied.reason, /Baseline.*Lock Guard/);
    }

    // Adding a brand-new unlocked overlap open-source baseline (`OVERLAP_ADDED_BASELINE`) IS permitted!
    const overlapAllowed = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't42-overlap',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: {
          name: 'write_file',
          args: { Path: path.join(tmp, 'work', 'baselines', 'clock-pro-overlap', 'UPSTREAM_LOCK.json') },
        },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(overlapAllowed.decision, 'allow');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T43. [v1.1 10-Round Cadence & Round-Seal] Blocks premature <10 round conclusion, flags 3-round exhausted sites, preserves champion, seals methods/rXX, and fixes summarizeLedger PRUNE/negative bug', () => {
  const tmp = makeTmpDir('eureka-t43-rounds-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', metrics: { hitRate: 0.72 } }],
    });

    // R1: initial skeleton on site "ghost-queue" (0.68) -> becomes champion r01
    const r1 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'ghost-queue',
      modality: 'code-plugin',
      kind: 'explore',
      beatSota: false,
      metrics: { hitRate: 0.68 },
      summary: 'Minimal ghost-queue admission threshold',
    });
    assert.equal(r1.champion.roundId, 'r01');
    assert.equal(r1.champion.methodPath, './methods/r01');

    // R2: degraded attempt on same site (0.63 < 0.68) -> MUST NOT overwrite champion r01!
    const r2 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 2,
      parent: 'r01',
      site: 'ghost-queue',
      modality: 'code-plugin',
      kind: 'explore',
      beatSota: false,
      metrics: { hitRate: 0.63 },
      summary: 'Aggressive decay degraded steady-state hit rate',
    });
    assert.equal(r2.champion.roundId, 'r01');
    assert.equal(r2.siteStatus.status, 'ACTIVE');

    // R3: 3rd attempt without beating SOTA on "ghost-queue" (0.65) -> marks site EXHAUSTED & emits warning!
    const r3Cli = runCli(LEDGER_CLI, [
      'memory',
      'record-round',
      '--topic',
      'T1',
      '--round',
      '3',
      '--parent',
      'r01',
      '--site',
      'ghost-queue',
      '--beat-sota',
      'false',
      '--metrics',
      JSON.stringify({ hitRate: 0.65 }),
      '--summary',
      'Static ghost-queue tuning saturated below SOTA',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(r3Cli.status, 0);
    const r3 = JSON.parse(r3Cli.stdout);
    assert.equal(r3.champion.roundId, 'r01');
    assert.equal(r3.siteStatus.status, 'EXHAUSTED');
    assert.equal(r3.warnings.length > 0, true);
    assert.match(r3.warnings[0], /SITE_EXHAUSTED/);

    // Premature conclude-topic at round 3/10 with early-reason=NONE MUST fail!
    const prematureCli = runCli(LEDGER_CLI, ['memory', 'conclude-topic', '--topic', 'T1', '--cwd', tmp, '--json']);
    assert.equal(prematureCli.status, 2);
    assert.match(prematureCli.stdout, /PREMATURE_TOPIC_CONCLUSION/);

    // Round-Seal hard lock: `work/topics/T1/methods/r01` is sealed against edits, while unsealed `r04` is writable!
    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist');
    const blockedR01 = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't43-seal',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: {
          name: 'write_file',
          args: { Path: path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'plugin.py') },
        },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedR01.decision, 'deny');
    assert.match(blockedR01.reason, /Round-Seal Immutability Guard/);

    const allowedR04 = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't43-unsealed',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: {
          name: 'write_file',
          args: { Path: path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r04', 'plugin.py') },
        },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(allowedR04.decision, 'allow');

    // Verify `summarizeLedger` regression fix: large negative regression (-0.18) + PRUNE step on active route triggers DIMINISHING_RETURNS
    const ledgerDir = makeTmpDir('eureka-t43-ledgerfix-');
    try {
      initResearchWorkspace({ cwd: ledgerDir, minSignificantDelta: 0.01, diminishingReturnsLimit: 3 });
      appendLedgerEntry({ cwd: ledgerDir, entryId: 'L1', round: 1, deltaFromParent: 0, outcomeType: 'POSITIVE', reviewVerdict: 'PASS', evolveDecision: 'KEEP' });
      appendLedgerEntry({ cwd: ledgerDir, entryId: 'L2', round: 2, parentId: 'L1', deltaFromParent: -0.18, outcomeType: 'NEGATIVE', reviewVerdict: 'PASS', evolveDecision: 'PRUNE' });
      appendLedgerEntry({ cwd: ledgerDir, entryId: 'L3', round: 3, parentId: 'L1', deltaFromParent: -0.09, outcomeType: 'NEGATIVE', reviewVerdict: 'PASS', evolveDecision: 'MODIFY' });
      appendLedgerEntry({ cwd: ledgerDir, entryId: 'L4', round: 4, parentId: 'L3', deltaFromParent: 0.002, outcomeType: 'POSITIVE', reviewVerdict: 'PASS', evolveDecision: 'MODIFY' });
      const sum = summarizeLedger({ cwd: ledgerDir });
      assert.equal(sum.shouldConclude, true);
      assert.equal(sum.triggeredCriteria.includes('DIMINISHING_RETURNS'), true);
    } finally {
      fs.rmSync(ledgerDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T44. [v1.1 Track B · Paper Evidence] Round 4 SOTA breakthrough switches to paper-evidence, runs lean-down/ablation/stress/scaling/multiseed, and concludes SUCCEEDED', () => {
  const tmp = makeTmpDir('eureka-t44-succeeded-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', metrics: { hitRate: 0.72 } }],
    });

    // Rounds 1..3: explore-sites track
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 1, parent: 'R0', site: 'admission', beatSota: false, metrics: { hitRate: 0.69 } });
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 2, parent: 'r01', site: 'admission', beatSota: false, metrics: { hitRate: 0.71 } });
    const r3 = memoryRecordRound({ cwd: tmp, topic: 'T1', round: 3, parent: 'r02', site: 'promotion', beatSota: false, metrics: { hitRate: 0.718 } });
    assert.equal(r3.currentTrack, 'explore-sites');

    // Round 4: breaks open-source SOTA -> auto-switches to `paper-evidence`!
    const r4 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 4,
      parent: 'r03',
      site: 'promotion+admission',
      modality: 'code-plugin',
      kind: 'explore',
      beatSota: true,
      metrics: { hitRate: 0.765 },
      summary: 'Dual-bit variance-aware admission beats S3-FIFO across Zipfian traces',
    });
    assert.equal(r4.currentTrack, 'paper-evidence');
    assert.equal(r4.champion.roundId, 'r04');

    // Rounds 5..10: complete paper-grade evidence chain via `config-override`
    const r5 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 5,
      parent: 'r04',
      site: 'promotion+admission',
      modality: 'code-plugin',
      kind: 'lean-down',
      beatSota: true,
      metrics: { hitRate: 0.766, latencyNs: 85 },
    });
    assert.equal(r5.champion.roundId, 'r05');

    // Ablations in R6 & R7 drop metric (0.70, 0.71) -> verify champion stays r05!
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 6, parent: 'r05', site: 'ablate-comp1', modality: 'config-override', kind: 'ablation', beatSota: false, metrics: { hitRate: 0.701 } });
    const r7 = memoryRecordRound({ cwd: tmp, topic: 'T1', round: 7, parent: 'r05', site: 'ablate-comp2', modality: 'config-override', kind: 'ablation', beatSota: false, metrics: { hitRate: 0.712 } });
    assert.equal(r7.champion.roundId, 'r05');
    assert.equal(r7.evidenceChecklist.ablation, true);

    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 8, parent: 'r05', site: 'skew-stress', modality: 'config-override', kind: 'stress', beatSota: true, metrics: { hitRate: 0.742 } });
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 9, parent: 'r05', site: 'cache-scaling', modality: 'config-override', kind: 'scaling', beatSota: true, metrics: { hitRate: 0.764 } });
    const r10 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 10,
      parent: 'r05',
      site: 'final-3seed',
      modality: 'config-override',
      kind: 'multiseed',
      beatSota: true,
      metrics: { hitRate: 0.766, std: 0.002, seeds: 3 },
    });
    assert.equal(r10.evidenceChecklist.multiseed, true);

    // Write valid 5-channel novelty synthesis & pass novelty-check
    const novFile = path.join(tmp, 'work', 'literature', 'novelty-T1.md');
    fs.writeFileSync(
      novFile,
      [
        '# T1 五通道去黑话防撞车核查',
        '- 底层输入统计量：窗口请求重访间隔方差；底层数据结构原语：2-bit 环形计数队列；具体作用位点：准入过滤与晋升边界；极端退化边界：纯均匀随机扫描退化为标准 FIFO。',
        '- 通道 1（领域标准术语）与通道 2（数据结构原语）检索完成；通道 3（操作系统经典教材 CLOCK/2Q）核对无重复；通道 4（近半年 arXiv / OpenReview）无撞车。',
        '- 通道 5（S3-FIFO SOSP 2023 正向施引图谱二次过滤，arXiv:2312.00807）：排查全部施引文献，无相同重访方差准入机制。',
      ].join('\n') + '\n',
      'utf8'
    );
    assert.equal(checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'final', file: 'work/literature/novelty-T1.md', status: 'CLEAR' }).ok, true);

    const concluded = memoryConcludeTopic({ cwd: tmp, topic: 'T1', reproPassed: true });
    assert.equal(concluded.verdict, 'SUCCEEDED');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T45. [v1.1 Topic Pivot] 10 rounds without beating SOTA verdicts PIVOTED_AFTER_10, seals T1, merges blacklist, and zero-cost activates shared-harness T2', () => {
  const tmp = makeTmpDir('eureka-t45-pivot-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });

    // Register candidate topics:
    // - T_diff: different harness (higher cost)
    // - T3: same harness (`default`), unrelated bottleneck (`network- framing`)
    // - T2: same harness (`default`), directly targets exposed bottleneck (`burst-scan-pollution`)!
    memoryAddTopic({ cwd: tmp, topic: 'T_diff', title: 'Different Harness Topic', sharedHarness: 'custom-vm', bottleneckTarget: 'burst-scan-pollution' });
    memoryAddTopic({ cwd: tmp, topic: 'T3', title: 'Same Harness Unrelated', sharedHarness: 'default', bottleneckTarget: 'compression-dictionary' });
    memoryAddTopic({ cwd: tmp, topic: 'T2', title: 'Scan-Resistant Admission', sharedHarness: 'default', bottleneckTarget: 'burst-scan-pollution' });

    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', metrics: { hitRate: 0.75 } }],
    });

    const sites = [
      'eviction-tail',
      'eviction-tail',
      'eviction-tail',
      'burst-scan-pollution',
      'burst-scan-pollution',
      'burst-scan-pollution',
      'prefetch-stride',
      'prefetch-stride',
      'hybrid-gate',
      'final-3seed',
    ];
    for (let r = 1; r <= 10; r++) {
      memoryRecordRound({
        cwd: tmp,
        topic: 'T1',
        round: r,
        parent: r === 1 ? 'R0' : 'r01',
        site: sites[r - 1],
        kind: r === 10 ? 'multiseed' : 'explore',
        beatSota: false,
        metrics: { hitRate: 0.70 + r * 0.002 },
        deadEnd: r === 6 ? 'Static bloom filter overflows under burst-scan-pollution' : '',
      });
    }

    const concludeCli = runCli(LEDGER_CLI, [
      'memory',
      'conclude-topic',
      '--topic',
      'T1',
      '--repro-passed',
      'true',
      '--novelty-clear',
      'true',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(concludeCli.status, 0, concludeCli.stderr);
    const piv = JSON.parse(concludeCli.stdout);
    assert.equal(piv.verdict, 'PIVOTED_AFTER_10');
    assert.equal(piv.nextActiveTopic, 'T2');
    assert.ok(piv.sealedPaths.includes('work/topics/T1'));
    assert.ok(piv.portfolio.globalDeadEndBlacklist.length >= 2);

    // T1 is now completely sealed read-only
    const leadTx = writeWorkerTranscript(tmp, '.lead.jsonl', 'res-lead');
    const denyArchived = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't45-sealed-t1',
        transcriptPath: leadTx,
        cwd: tmp,
        toolCall: { name: 'edit_file', args: { Path: path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(denyArchived.decision, 'deny');
    assert.match(denyArchived.reason, /Round-Seal Immutability Guard/);

    // T2 automatically inherited locked open-source SOTA baselines from shared harness (`0.75`)!
    const t2Brief = memoryQuery({ cwd: tmp, mode: 'brief', topic: 'T2' });
    assert.equal(t2Brief.status, 'ACTIVE');
    assert.equal(t2Brief.baselineLocked, true);
    assert.equal(t2Brief.bestOpenSota.primaryMetric, 0.75);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T46. [v1.1 Fast Memory Query] memory query <brief|best|blacklist|matrix|checklist> executes in <15ms with cross-topic recall', () => {
  const tmp = makeTmpDir('eureka-t46-query-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topics: 'T1,T2', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', metrics: { hitRate: 0.74 } }],
      skipped: [{ name: 'OldCache-21', reason: 'CUDA 10 build failure' }],
    });
    for (let r = 1; r <= 10; r++) {
      memoryRecordRound({
        cwd: tmp,
        topic: 'T1',
        round: r,
        parent: r === 1 ? 'R0' : 'r01',
        site: `site-${Math.ceil(r / 3)}`,
        beatSota: false,
        metrics: { hitRate: 0.69 },
        deadEnd: r === 2 ? 'Hash collision burst under skew' : '',
      });
    }
    memoryConcludeTopic({ cwd: tmp, topic: 'T1', reproPassed: true, noveltyClear: true });

    // Record 4 rounds in newly activated T2 (R03 beats SOTA -> champion r03)
    memoryRecordRound({ cwd: tmp, topic: 'T2', round: 1, parent: 'R0', site: 'ring-index', beatSota: false, metrics: { hitRate: 0.72 } });
    memoryRecordRound({ cwd: tmp, topic: 'T2', round: 2, parent: 'r01', site: 'ring-index', beatSota: false, metrics: { hitRate: 0.73 } });
    memoryRecordRound({ cwd: tmp, topic: 'T2', round: 3, parent: 'r02', site: 'ring-index', beatSota: true, metrics: { hitRate: 0.78 } });
    memoryRecordRound({ cwd: tmp, topic: 'T2', round: 4, parent: 'r03', site: 'ablate-ring', modality: 'config-override', kind: 'ablation', beatSota: false, metrics: { hitRate: 0.71 } });

    // Warm once & time all 5 queries (< 15ms each)
    for (const q of ['brief', 'best', 'blacklist', 'matrix', 'checklist']) {
      const t0 = performance.now();
      const res = memoryQuery({ cwd: tmp, mode: q, allTopics: q === 'blacklist' });
      const elapsedMs = performance.now() - t0;
      assert.equal(res.ok, true);
      assert.ok(elapsedMs < 15, `Expected memory query "${q}" < 15ms, took ${elapsedMs.toFixed(2)}ms`);

      if (q === 'brief') {
        assert.equal(res.topicId, 'T2');
        assert.equal(res.currentTrack, 'paper-evidence');
        assert.equal(res.champion.roundId, 'r03');
      } else if (q === 'best') {
        assert.equal(res.champion.methodPath, './methods/r03');
        assert.equal(res.champion.primaryMetric, 0.78);
      } else if (q === 'blacklist') {
        assert.equal(res.allTopics, true);
        assert.ok(res.deadEndBlacklist.some((d) => d.topicId === 'T1' && /Hash collision/.test(d.reason)));
        assert.ok(res.skippedBaselines.some((s) => s.name === 'OldCache-21'));
      } else if (q === 'matrix') {
        assert.equal(res.baselines.length, 1);
        assert.equal(res.rounds.length, 4);
      } else if (q === 'checklist') {
        assert.equal(res.evidenceChecklist.beatSota, true);
        assert.equal(res.evidenceChecklist.ablation, true);
        assert.ok(res.missingItems.includes('multiseed'));
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T47. [v1.1 Anti-Rubber-Stamp Novelty] novelty-check rejects stubs missing 4 elements, citing-graph filter, or real citations', () => {
  const tmp = makeTmpDir('eureka-t47-novelty-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const relNov = 'work/literature/novelty-T1.md';
    const absNov = path.join(tmp, relNov);

    // 1. Missing file -> rejected
    assert.equal(checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'init', file: relNov, status: 'CLEAR' }).ok, false);

    // 2. Rubber-stamp stub -> rejected
    fs.writeFileSync(absNov, '# Novelty Check\nEverything is completely novel and clear.\n', 'utf8');
    const stubCli = runCli(LEDGER_CLI, [
      'novelty-check',
      '--topic',
      'T1',
      '--stage',
      'method',
      '--file',
      relNov,
      '--status',
      'CLEAR',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(stubCli.status, 2);
    assert.match(stubCli.stdout, /NOVELTY_RUBBER_STAMP_REJECTED/);

    // 3. Has 4 elements, but missing forward citing-papers graph & concrete citation ID -> rejected
    fs.writeFileSync(
      absNov,
      [
        '# 查重底稿',
        '- 输入统计量：梯度范数比值；底层原语：指数滑动平均算子；具体作用位点：注意力输出缩放层；退化边界：小批量极端噪声下退化为恒等映射。',
        '- 通道 1 领域术语与通道 2 数学原语检索完毕，arXiv:XXXX.XXXXX 占位待补。',
      ].join('\n') + '\n',
      'utf8'
    );
    const noCite = checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'method', file: relNov, status: 'CLEAR' });
    assert.equal(noCite.ok, false);

    // 4. Genuine 5-channel de-jargoned synthesis with forward citing-graph & real arXiv/Conference anchor -> PASS!
    fs.writeFileSync(
      absNov,
      [
        '# T1 五通道去黑话防撞车底稿',
        '- 输入统计量：每步激活值二阶矩漂移；底层数学原语：低秩正交投影算子；作用位点：残差分支合并前；退化边界：序列长度小于 64 时开销与收益打平。',
        '- 通道 1（领域术语）、通道 2（低秩投影原语）、通道 3（矩阵论经典教材）、通道 4（近半年 arXiv / OpenReview 预印本）均已完成交叉检索。',
        '- 通道 5（基线 FlashAttention-2 ICLR 2024 / arXiv:2307.08691 正向施引图谱二次过滤）：筛查全部施引论文，确认无同原语同位点方案。',
      ].join('\n') + '\n',
      'utf8'
    );
    const validCli = runCli(LEDGER_CLI, [
      'novelty-check',
      '--topic',
      'T1',
      '--stage',
      'method',
      '--file',
      relNov,
      '--status',
      'CLEAR',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(validCli.status, 0, validCli.stderr);
    const validJson = JSON.parse(validCli.stdout);
    assert.equal(validJson.ok, true);
    assert.equal(validJson.noveltyStatus.method, 'CLEAR');
    assert.equal(validJson.noveltyStatus.latest, 'CLEAR');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T48. [v1.1 Pure Human Reports] doc check & stop-gate reject >100 lines, machine jargon (with term & line), and >8-line code blocks', () => {
  const tmp = makeTmpDir('eureka-t48-doccheck-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topics: 'T1,T2' });

    // 1. Over-length PORTFOLIO.md (85 lines > 80) and TOPIC.md (104 lines > 100)
    fs.writeFileSync(
      path.join(tmp, 'work', 'PORTFOLIO.md'),
      Array.from({ length: 85 }, (_, i) => `Line ${i + 1}: clean summary`).join('\n') + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md'),
      Array.from({ length: 104 }, (_, i) => `Line ${i + 1}: clean topic summary`).join('\n') + '\n',
      'utf8'
    );

    // 2. Machine jargon + 10-line code block inside `work/topics/T1/rounds/round-01.md`
    fs.writeFileSync(
      path.join(tmp, 'work', 'topics', 'T1', 'rounds', 'round-01.md'),
      [
        '# 第 01 轮：初始自适应门控实验',
        '- 本轮状态：passedGuardrails=true 且 configFingerprint 已记录',
        '- 流程节点：STAGE: SCOPED 通过 Gate N2 校验，无 HARD_COLLISION，对比 Tier-2 基线',
        '- 排错记录：mechanismId 在 att1 触发 DIMINISHING_RETURNS',
        '```python',
        'line1 = 1',
        'line2 = 2',
        'line3 = 3',
        'line4 = 4',
        'line5 = 5',
        'line6 = 6',
        'line7 = 7',
        'line8 = 8',
        'line9 = 9',
        '```',
      ].join('\n') + '\n',
      'utf8'
    );

    const badDocCli = runCli(LEDGER_CLI, ['doc', 'check', '--topic', 'T1', '--cwd', tmp, '--json']);
    assert.equal(badDocCli.status, 2);
    const badDoc = JSON.parse(badDocCli.stdout);
    assert.equal(badDoc.ok, false);

    assert.ok(badDoc.violations.some((v) => v.file === 'work/PORTFOLIO.md' && v.rule === 'MAX_LINES_EXCEEDED'));
    assert.ok(badDoc.violations.some((v) => v.file === 'work/topics/T1/TOPIC.md' && v.rule === 'MAX_LINES_EXCEEDED'));
    assert.ok(badDoc.violations.some((v) => v.rule === 'CODE_BLOCK_TOO_LONG' && v.line === 5));

    for (const expectedTerm of [
      'passedGuardrails',
      'configFingerprint',
      'STAGE: SCOPED',
      'Gate N2',
      'HARD_COLLISION',
      'Tier-2',
      'mechanismId',
      'att1',
      'DIMINISHING_RETURNS',
    ]) {
      assert.ok(
        badDoc.violations.some((v) => v.rule === 'MACHINE_JARGON_FORBIDDEN' && v.term === expectedTerm && v.line >= 2),
        `Expected doc check to report forbidden jargon "${expectedTerm}" with line number`
      );
    }

    // 3. Stop Gate blocks `@res-evolver` when human reports contain machine jargon or exceed 100 lines!
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 1, parent: 'R0', site: 'gate', beatSota: false, metrics: { acc: 0.81 } });
    const evoSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-evolver`, 'SKILL.md');
    const evoTx = writeWorkerTranscript(tmp, '.evolver.jsonl', 'res-evolver', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: evoSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'EVOLVE_DECISION: KEEP — recorded round 01.' },
    ]);
    const blockedEvo = runHook(
      STOP_HOOK,
      {
        conversationId: 't48-evo-dirty',
        transcriptPath: evoTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedEvo.decision, 'continue');
    assert.match(blockedEvo.reason, /human report purity check failed/);

    // 4. Clean up human reports to <=100 lines, zero machine jargon, <=8-line code block -> both `doc check` and Stop Gate PASS!
    fs.writeFileSync(path.join(tmp, 'work', 'PORTFOLIO.md'), '# 多课题总览\n\n- T1：进行中（第 1/10 轮）\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md'), '# T1：低开销自适应门控\n\n- 当前状态：进行中（第 1/10 轮）\n', 'utf8');
    fs.writeFileSync(
      path.join(tmp, 'work', 'topics', 'T1', 'rounds', 'round-01.md'),
      [
        '# 第 01 轮：建立最小门控核心骨架',
        '- **出发基准**：基于开源基线底座',
        '- **本轮核心结论**：在开发集将准确率提升至 81.0%，验证门控分支有效。',
        '```python',
        'gate = sigmoid(proj(x))',
        '```',
      ].join('\n') + '\n',
      'utf8'
    );

    const cleanDoc = checkHumanDocs({ cwd: tmp, topic: 'T1' });
    assert.equal(cleanDoc.ok, true, JSON.stringify(cleanDoc.violations));

    const cleanEvoStop = runHook(
      STOP_HOOK,
      {
        conversationId: 't48-evo-clean',
        transcriptPath: evoTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(cleanEvoStop, {});
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T49. [Security · CSO-01] Baseline slug traversal ("..", "../pwn", "__proto__") and placeholder commits ("....") blocked across lock-baselines & project.json', () => {
  const tmp = makeTmpDir('eureka-t49-cso01-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });

    for (const badSlug of ['..', '.', '../escape', 'a..b', '.hidden', 'trailing.', '__proto__', 'constructor']) {
      assert.throws(
        () =>
          memoryLockBaselines({
            cwd: tmp,
            topic: 'T1',
            baselines: [{ slug: badSlug, repoUrl: 'https://github.com/org/repo', commit: '1234abcd', primary: 0.5 }],
          }),
        /INVALID_BASELINE_SLUG/
      );
    }
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'UPSTREAM_LOCK.json')), false);

    for (const [badUrl, badCommit] of [
      ['https://github.com/org/repo', '....'],
      ['https://github.com/org/repo', 'todo'],
      ['https://github.com/org/repo', 'placeholder'],
      ['https://example.com/fake/repo', '1234abcd'],
      ['https://github.com/...', '1234abcd'],
    ]) {
      assert.throws(
        () =>
          memoryLockBaselines({
            cwd: tmp,
            topic: 'T1',
            baselines: [{ slug: 's3fifo', repoUrl: badUrl, commit: badCommit, primary: 0.5 }],
          }),
        /CLOSED_OR_INVALID_BASELINE/
      );
    }

    // Tampered `lockedBaselines: [".."]` in `project.json` fails closed!
    const projPath = path.join(tmp, `.${SLUG}`, 'project.json');
    const tampered = JSON.parse(fs.readFileSync(projPath, 'utf8'));
    tampered.baselineLocked = true;
    tampered.lockedBaselines = ['..'];
    atomicWriteJson(projPath, tampered);

    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist');
    const denied = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't49-bad-lb',
        transcriptPath: specTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'a.py') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(denied.decision, 'deny');
    assert.match(denied.reason, /Corrupt project manifest/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T50. [Security · CSO-02] OVERLAP_ADDED_BASELINE lock-baselines merges losslessly preserving R0 bestOpenSota, corrupt baselines.json fails closed, and concluded topics block record-round', () => {
  const tmp = makeTmpDir('eureka-t50-cso02-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });

    // R0 locks lru-default(0.62) + s3fifo(0.74) with oracleHeadroom=0.18
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [
        { slug: 'lru-default', role: 'anchor', repoUrl: 'https://github.com/cachebench/lru-ref', commit: '1122aabb', primary: 0.62 },
        { slug: 's3fifo', role: 'open-sota', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.74 },
      ],
      skipped: [{ name: 'Broken23', reason: '15m timeout' }],
      oracleHeadroom: 0.18,
    });

    // R04 adds overlap baseline (0.71 < 0.74) without passing oracleHeadroom -> preserves R0 baselines, headroom, and bestOpenSota=0.74!
    const secondLock = memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [
        { slug: 'wtinylfu', role: 'overlap-sota', repoUrl: 'https://github.com/ben-manes/caffeine', commit: 'abcd5678', primary: 0.71 },
      ],
    });
    assert.equal(secondLock.baselines.length, 3);
    assert.equal(secondLock.bestOpenSota.slug, 's3fifo');
    assert.equal(secondLock.bestOpenSota.primaryMetric, 0.74);
    assert.equal(secondLock.skippedBaselines.length, 1);

    const bb = memoryQuery({ cwd: tmp, mode: 'brief', topic: 'T1' });
    assert.equal(bb.bestOpenSota.primaryMetric, 0.74);

    // Corrupt baselines.json fails closed with CORRUPT_BASELINES_JSON
    const baseFile = path.join(tmp, `.${SLUG}`, 'memory', 'topics', 'T1', 'baselines.json');
    const savedBase = fs.readFileSync(baseFile, 'utf8');
    fs.writeFileSync(baseFile, '{ bad json', 'utf8');
    assert.throws(
      () =>
        memoryLockBaselines({
          cwd: tmp,
          topic: 'T1',
          baselines: [{ slug: 'clock-pro', repoUrl: 'https://github.com/org/clock', commit: '11112222', primary: 0.68 }],
        }),
      /CORRUPT_BASELINES_JSON/
    );
    fs.writeFileSync(baseFile, savedBase, 'utf8');

    // Conclude topic early (ORACLE_NO_HEADROOM) -> subsequent `memory record-round` MUST throw TOPIC_ALREADY_CONCLUDED!
    memoryConcludeTopic({ cwd: tmp, topic: 'T1', earlyReason: 'ORACLE_NO_HEADROOM' });
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          parent: 'R0',
          site: 'post-conclude',
          beatSota: false,
          metrics: { primary: 0.7 },
        }),
      /TOPIC_ALREADY_CONCLUDED/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T51. [Security · CSO-03] Symlink & Windows NTFS Junction escapes blocked in layout-check and doc check', () => {
  const tmp = makeTmpDir('eureka-t51-cso03-');
  const outsideDir = makeTmpDir('eureka-t51-outside-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });

    // Create hidden directory without UPSTREAM_LOCK.json and link `work/baselines/sneaky-junction` -> hidden
    const hiddenDir = path.join(outsideDir, 'closed-hidden');
    fs.mkdirSync(hiddenDir, { recursive: true });
    fs.writeFileSync(path.join(hiddenDir, 'snooper.py'), 'open("splits/test/secret.json")\n', 'utf8');
    const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(hiddenDir, path.join(tmp, 'work', 'baselines', 'sneaky-junction'), dirLinkType);

    const layoutRes = checkWorkspaceLayout({ cwd: tmp, strict: true });
    assert.equal(layoutRes.ok, false);
    assert.ok(layoutRes.violations.some((v) => v.rule === 'SYMLINK_FORBIDDEN_IN_WORKSPACE'));

    // Replace `work/topics/T1/rounds` with a junction pointing outside -> `doc check` rejects with SYMLINK_FORBIDDEN_IN_DOCS!
    const roundsDir = path.join(tmp, 'work', 'topics', 'T1', 'rounds');
    fs.rmSync(roundsDir, { recursive: true, force: true });
    const extRounds = path.join(outsideDir, 'ext-rounds');
    fs.mkdirSync(extRounds, { recursive: true });
    fs.writeFileSync(path.join(extRounds, 'round-01.md'), '# Clean looking external file\n', 'utf8');
    fs.symlinkSync(extRounds, roundsDir, dirLinkType);

    const docRes = checkHumanDocs({ cwd: tmp, topic: 'T1' });
    assert.equal(docRes.ok, false);
    assert.ok(docRes.violations.some((v) => v.rule === 'SYMLINK_FORBIDDEN_IN_DOCS'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('T52. [Security · CSO-04] Malformed project.json fields fail closed across pre-tool-write, layout-check, and project-init, and prototype keys are sanitized', () => {
  const tmp = makeTmpDir('eureka-t52-cso04-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'data', 'raw.csv'), 'a,b\n1,2\n', 'utf8');
    initProjectWorkspace({ cwd: tmp, csDomain: 'systems-net' });

    const projPath = path.join(tmp, `.${SLUG}`, 'project.json');
    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist');

    // 1. Malformed `baselineLocked: "true"` or object elements in `mountedReadOnlyPaths` or `"[]"` root -> ALL fail closed!
    for (const badContent of [
      JSON.stringify({ baselineLocked: 'true', mountedReadOnlyPaths: [{ path: 'data' }] }),
      JSON.stringify({ baselineLocked: true, mountedReadOnlyPaths: ['../escape'] }),
      '[]',
    ]) {
      fs.writeFileSync(projPath, badContent, 'utf8');

      const hookRes = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't52-malformed',
          transcriptPath: specTx,
          cwd: tmp,
          toolCall: { name: 'edit_file', args: { Path: path.join(tmp, 'data', 'raw.csv') } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(hookRes.decision, 'deny');
      assert.match(hookRes.reason, /Corrupt project manifest/);

      const layoutRes = checkWorkspaceLayout({ cwd: tmp });
      assert.equal(layoutRes.ok, false);
      assert.ok(layoutRes.violations.some((v) => v.rule === 'CORRUPT_PROJECT_JSON'));

      assert.throws(() => initProjectWorkspace({ cwd: tmp, force: false }), /CORRUPT_PROJECT_MANIFEST/);
    }

    // Restore clean project via `force: true` and verify prototype-key rejection & stripping
    initProjectWorkspace({ cwd: tmp, force: true });
    assert.throws(
      () =>
        memoryLockBaselines({
          cwd: tmp,
          topic: 'T1',
          primaryMetricKey: '__proto__',
          baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.74 }],
        }),
      /INVALID_METRIC_KEY/
    );

    const rec = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'clean-site',
      beatSota: false,
      metrics: JSON.parse('{"hitRate":0.71,"__proto__":{"polluted":true},"constructor":"bad"}'),
    });
    assert.equal(Object.hasOwn(rec.champion.metrics, '__proto__'), false);
    assert.equal(Object.hasOwn(rec.champion.metrics, 'constructor'), false);
    assert.equal(({}).polluted, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T53. [Security · CSO-05] Dynamic ext-* 4-quadrant kernel blacklist, forged SKILL.md 65..85 line compliance, and Lite/fast-track Stop-Gate doc purity', () => {
  const tmp = makeTmpDir('eureka-t53-cso05-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'fast-track', preset: 'lite', topic: 'T1' });

    // 1. Forged `ext-*` role enforces all 4-quadrant denies (topics, baselines, framework) in both kernel and ownership.json while keeping SKILL.md in 65..85 lines
    const forged = forgeAgent({
      name: 'ext-plot-polisher',
      title: 'Vector Plot Polisher',
      goal: 'Polish SVG plots inside extension sandbox',
      cwd: tmp,
    });
    assert.ok(forged.lineCount >= 65 && forged.lineCount <= 85, `got lineCount=${forged.lineCount}`);
    assert.equal(validateForgedAgent({ roleName: 'ext-plot-polisher', cwd: tmp }).ok, true);

    // Even if ownership.json were misconfigured to allow `work/**`, kernel `extForbidden` blocks topics/, baselines/, and framework/!
    atomicWriteJson(path.join(tmp, `.${SLUG}`, 'ownership.json'), {
      'ext-plot-polisher': { allow: ['work/**'] },
    });
    const extTx = writeWorkerTranscript(tmp, '.ext.jsonl', 'ext-plot-polisher');
    for (const forbiddenRel of [
      path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md'),
      path.join(tmp, 'work', 'baselines', 's3fifo', 'adapter.py'),
      path.join(tmp, 'work', 'framework', 'evaluator', 'eval.py'),
    ]) {
      const res = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't53-ext-guard',
          transcriptPath: extTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: forbiddenRel } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(res.decision, 'deny', `Expected kernel deny for ext-* targeting "${forbiddenRel}"`);
      assert.match(res.reason, /Zero-Trust Extension Guard/);
    }

    // 2. Stop-Gate enforces human report purity in `fast-track` & `Lite` mode for BOTH `@res-lead` and `@res-specialist`!
    fs.writeFileSync(path.join(tmp, 'work', 'plan', 'problem-sheet.md'), '# Survey Scope\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'deliverables', 'survey.md'), '# Survey Deliverable\n', 'utf8');
    fs.writeFileSync(
      path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md'),
      '# T1 Survey\n- Internal leak: Gate N2 and passedGuardrails=true\n',
      'utf8'
    );

    const leadSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-lead`, 'SKILL.md');
    const specSkillPath = path.join(PLUGIN_DIR, 'skills', `${SLUG}-specialist`, 'SKILL.md');
    const leadTx = writeWorkerTranscript(tmp, '.lead.jsonl', 'res-lead', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: leadSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'LEAD_STATUS: READY' },
    ]);
    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: specSkillPath } }] },
      { type: 'PLANNER_RESPONSE', content: 'EXPERIMENT_STATUS: READY_FOR_REVIEW' },
    ]);

    for (const [cid, tx] of [
      ['t53-lead-fast', leadTx],
      ['t53-spec-lite', specTx],
    ]) {
      const blocked = runHook(
        STOP_HOOK,
        {
          conversationId: cid,
          transcriptPath: tx,
          cwd: tmp,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true,
          continuationActive: false,
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(blocked.decision, 'continue', `Expected Stop-Gate purity block for ${cid}`);
      assert.match(blocked.reason, /human report purity check failed/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T54. [v1.2 Resource Steward] Real & mocked hardware probe + all 6 scheduling decisions (4-GPU external light load MULTI_GPU_SHARDED, MULTI_GPU_DDP, latency-bench WAIT_CPU_RAM, soft VRAM leases)', () => {
  const tmp = makeTmpDir('eureka-t54-steward-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });

    // 0. Real runtime `probe` succeeds without throwing on any OS/GPU/CPU machine and persists hardwareSummary
    const realProbeCli = runCli(STEWARD_CLI, ['probe', '--sample-ms', '40', '--cwd', tmp, '--json']);
    assert.equal(realProbeCli.status, 0, realProbeCli.stderr);
    const realProbe = JSON.parse(realProbeCli.stdout);
    assert.equal(realProbe.ok, true);
    assert.ok(realProbe.hardwareSummary.logicalCores >= 1);
    assert.ok(realProbe.hardwareSummary.diskTotalGb > 0);
    assert.equal(fs.existsSync(path.join(tmp, `.${SLUG}`, 'resource-state.json')), true);

    // 1. CPU_ONLY_APPROVED when machine has 0 GPUs -> reserves >=2 cores
    const cpuOnly = allocateResources({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      mockHardware: {
        logicalCores: 16,
        effectiveCores: 16,
        cpuBusyPct: 10,
        totalRamGb: 64,
        availableRamGb: 48,
        diskTotalGb: 500,
        diskFreeGb: 120,
        gpus: [],
      },
    });
    assert.equal(cpuOnly.decision, 'CPU_ONLY_APPROVED');
    assert.equal(cpuOnly.scheduleStatus, 'APPROVED');
    assert.equal(cpuOnly.env.CUDA_VISIBLE_DEVICES, '');
    assert.ok(Number(cpuOnly.env.OMP_NUM_THREADS) <= 14 && Number(cpuOnly.env.OMP_NUM_THREADS) >= 1);

    // 2. WAIT_CPU_RAM: `latency-bench` queues at 42% CPU busy (>= 35% noise threshold), whereas `general` approves at 42% and queues at >= 88%!
    const benchWait = allocateResources({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      workloadType: 'latency-bench',
      mockHardware: {
        logicalCores: 32,
        cpuBusyPct: 42,
        totalRamGb: 128,
        availableRamGb: 96,
        diskTotalGb: 500,
        diskFreeGb: 200,
        gpus: [],
      },
    });
    assert.equal(benchWait.decision, 'WAIT_CPU_RAM');
    assert.equal(benchWait.scheduleStatus, 'QUEUED');

    const generalBusyWait = allocateResources({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      workloadType: 'general',
      minRamGb: 16,
      mockHardware: {
        logicalCores: 32,
        cpuBusyPct: 91,
        totalRamGb: 128,
        availableRamGb: 64,
        diskTotalGb: 500,
        diskFreeGb: 200,
        gpus: [],
      },
    });
    assert.equal(generalBusyWait.decision, 'WAIT_CPU_RAM');

    // 3. WAIT_GPU: GPUs exist, but none meet `minVramGb`
    const gpuWait = allocateResources({
      cwd: tmp,
      topic: 'T1',
      round: 2,
      minVramGb: 16,
      mockHardware: {
        logicalCores: 32,
        cpuBusyPct: 20,
        totalRamGb: 128,
        availableRamGb: 80,
        diskTotalGb: 500,
        diskFreeGb: 200,
        gpus: [
          { index: 0, name: 'RTX 4090', totalMb: 24576, freeMb: 6000, utilPct: 92 },
          { index: 1, name: 'RTX 4090', totalMb: 24576, freeMb: 8192, utilPct: 75 },
        ],
      },
    });
    assert.equal(gpuWait.decision, 'WAIT_GPU');
    assert.equal(gpuWait.scheduleStatus, 'QUEUED');

    // 4. MULTI_GPU_SHARDED via CLI `EUREKA_MOCK_HARDWARE_JSON`:
    //    All 4 GPUs have light external occupancy (2~5 GB used, 8~22% util), yet all 4 still have >= 12 GB free!
    //    Requesting `--shards 3 --min-vram-gb 12` allocates 3 cards simultaneously with distinct CUDA_VISIBLE_DEVICES & free ports!
    const fourGpuLightLoadMock = JSON.stringify({
      logicalCores: 64,
      cpuBusyPct: 18,
      totalRamGb: 256,
      availableRamGb: 180,
      diskTotalGb: 1000,
      diskFreeGb: 250,
      gpus: [
        { index: 0, name: 'A100-40GB', totalMb: 40960, freeMb: 35000, utilPct: 18 },
        { index: 1, name: 'A100-40GB', totalMb: 40960, freeMb: 38200, utilPct: 8 },
        { index: 2, name: 'A100-40GB', totalMb: 40960, freeMb: 36500, utilPct: 12 },
        { index: 3, name: 'A100-40GB', totalMb: 40960, freeMb: 33000, utilPct: 22 },
      ],
    });
    const shardCli = runCli(
      STEWARD_CLI,
      ['allocate', '--topic', 'T1', '--round', '10', '--shards', '3', '--min-vram-gb', '12', '--cwd', tmp, '--json'],
      { EUREKA_MOCK_HARDWARE_JSON: fourGpuLightLoadMock }
    );
    assert.equal(shardCli.status, 0, shardCli.stderr);
    const shardRes = JSON.parse(shardCli.stdout);
    assert.equal(shardRes.decision, 'MULTI_GPU_SHARDED');
    assert.equal(shardRes.allocatedShards, 3);
    assert.deepEqual(shardRes.gpuIndices, [1, 2, 0]);
    const uniqueShardCudas = new Set(shardRes.shardPlans.map((s) => s.env.CUDA_VISIBLE_DEVICES));
    const uniqueShardPorts = new Set(shardRes.shardPlans.map((s) => s.masterPort));
    assert.equal(uniqueShardCudas.size, 3);
    assert.equal(uniqueShardPorts.size, 3);
    assert.equal(uniqueShardPorts.has(29500), false);

    // Release the sharded lease so we can test DDP & SINGLE_GPU_PINNED soft-lease stacking cleanly
    releaseResource({ cwd: tmp, leaseId: shardRes.leaseId });

    // 5. MULTI_GPU_DDP: single heavy run with `--ddp-capable true` across 4 eligible GPUs
    const ddpCli = runCli(
      STEWARD_CLI,
      ['allocate', '--topic', 'T1', '--round', '4', '--ddp-capable', 'true', '--min-vram-gb', '16', '--cwd', tmp, '--json'],
      { EUREKA_MOCK_HARDWARE_JSON: fourGpuLightLoadMock }
    );
    assert.equal(ddpCli.status, 0, ddpCli.stderr);
    const ddpRes = JSON.parse(ddpCli.stdout);
    assert.equal(ddpRes.decision, 'MULTI_GPU_DDP');
    assert.equal(ddpRes.nprocPerNode, 4);
    assert.equal(ddpRes.env.CUDA_VISIBLE_DEVICES.split(',').length, 4);
    assert.ok(ddpRes.masterPort > 0 && ddpRes.masterPort !== 29500);
    releaseResource({ cwd: tmp, leaseId: ddpRes.leaseId });

    // 6. SINGLE_GPU_PINNED + 120s Soft Lease Anti-Collision:
    //    2 GPUs with 20 GB free each; two back-to-back 14 GB allocations bind GPU 1 first, then GPU 0 (never double-booking GPU 1!)
    const twoGpuMock = {
      logicalCores: 32,
      cpuBusyPct: 15,
      totalRamGb: 128,
      availableRamGb: 90,
      diskTotalGb: 500,
      diskFreeGb: 120,
      gpus: [
        { index: 0, name: 'RTX 4090', totalMb: 24576, freeMb: 20000, utilPct: 10 },
        { index: 1, name: 'RTX 4090', totalMb: 24576, freeMb: 21500, utilPct: 5 },
      ],
    };
    const pin1 = allocateResources({ cwd: tmp, topic: 'T1', round: 5, minVramGb: 14, mockHardware: twoGpuMock });
    const pin2 = allocateResources({ cwd: tmp, topic: 'T1', round: 6, minVramGb: 14, mockHardware: twoGpuMock });
    assert.equal(pin1.decision, 'SINGLE_GPU_PINNED');
    assert.equal(pin2.decision, 'SINGLE_GPU_PINNED');
    assert.equal(pin1.gpuIndex, 1);
    assert.equal(pin2.gpuIndex, 0);
    assert.notEqual(pin1.masterPort, pin2.masterPort);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T55. [v1.2 Progressive 3-Tier GC] Low-disk auto-GC reclaims Tier 1->2->3 while pinning champion weights, champion.dataParent processed-data, and active runs', () => {
  const tmp = makeTmpDir('eureka-t55-gc-');
  const wsTmp = workspaceTmpDirPath(tmp);
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.72 }],
    });

    // R01: dead-end round (`deadEndBlacklist`)
    memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'bad-branch',
      beatSota: false,
      metrics: { primary: 0.61 },
      deadEnd: 'Gradient explosion on outlier bucket',
    });
    // R02: data-pipeline innovation round (will become `dataParent` of R04 champion!)
    memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 2,
      parent: 'R0',
      site: 'data-cleaning',
      modality: 'data-pipeline',
      beatSota: true,
      metrics: { primary: 0.75 },
      summary: 'OOF noise pruning on train split',
    });
    // R03: non-champion historical round
    memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 3,
      parent: 'r02',
      dataParent: 'R0',
      site: 'alt-head',
      beatSota: false,
      metrics: { primary: 0.70 },
    });
    // R04: current `champion` inheriting R02's data pipeline (`dataParent: "r02"`)!
    const r4 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 4,
      parent: 'r02',
      dataParent: 'r02',
      site: 'core-kernel',
      modality: 'code-plugin',
      beatSota: true,
      metrics: { primary: 0.81 },
      summary: 'Champion model on top of R02 cleaned train data',
    });
    assert.equal(r4.champion.roundId, 'r04');
    assert.equal(r4.champion.dataParent, 'r02');

    // Mark R05 as an active in-flight run in budget.json
    const smokeR5 = 'work/experiments/T1/r05/raw/smoke.json';
    fs.mkdirSync(path.join(tmp, 'work', 'experiments', 'T1', 'r05', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(tmp, smokeR5), '{"ok":true}\n', 'utf8');
    recordSmokeGate({ cwd: tmp, round: 5, route: 'main', passed: true, artifact: smokeR5 });
    approveSchedule({ cwd: tmp, round: 5, route: 'main' });

    // Populate Tier 1 / Tier 2 / Tier 3 artifacts + protected assets
    fs.mkdirSync(wsTmp, { recursive: true });
    fs.writeFileSync(path.join(wsTmp, 'unpack.tmp'), Buffer.alloc(4096, 1));

    const writeDummy = (rel, sizeBytes = 4096) => {
      const abs = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, Buffer.alloc(sizeBytes, 7));
      return abs;
    };

    // Tier 1 targets
    const r01Sandbox = writeDummy('work/experiments/T1/r01/artifacts/sandbox/build.o', 1024 * 512);
    const r04StepCkpt = writeDummy('work/experiments/T1/r04/artifacts/checkpoint-step-200.pt', 1024 * 512);
    // Tier 2 targets (dead-end r01 weight + non-champion r02/r03 weights)
    const r01DeadWeight = writeDummy('work/experiments/T1/r01/artifacts/weights/dead.safetensors');
    const r02OldWeight = writeDummy('work/experiments/T1/r02/artifacts/model.pt');
    const r03OldWeight = writeDummy('work/experiments/T1/r03/artifacts/model.pt');
    // Tier 3 targets (r01 & r03 processed-data, while r02 processed-data is PINNED via champion.dataParent!)
    const r01Proc = writeDummy('work/experiments/T1/r01/artifacts/processed-data/shard.arrow');
    const r03Proc = writeDummy('work/experiments/T1/r03/artifacts/processed-data/shard.arrow');
    // Protected targets (MUST NOT BE DELETED!)
    const r04ChampWeight = writeDummy('work/experiments/T1/r04/artifacts/model_best.safetensors');
    const r02PinnedProc = writeDummy('work/experiments/T1/r02/artifacts/processed-data/clean_train.parquet');
    const r05InFlightWeight = writeDummy('work/experiments/T1/r05/artifacts/in_flight.pt');
    const r04RawMetrics = writeDummy('work/experiments/T1/r04/raw/metrics.json', 128);

    // Register R03 in cache-index.json to verify `artifactsEvictedAt` sync
    recordCacheSuccess({
      cwd: tmp,
      fingerprint: 'sha256:r03cachefp',
      artifactDir: 'work/experiments/T1/r03/artifacts',
      metrics: { primary: 0.70 },
      round: 3,
    });

    // 1. Progressive stop test: Tier 1 alone (~1 MB) crosses `targetFreeGb` (from 0.0005 GB to > 0.001 GB) -> Tier 2 & 3 untouched!
    const tier1Only = runGarbageCollection({
      cwd: tmp,
      targetFreeGb: 0.001,
      maxTier: 3,
      mockHardware: { diskTotalGb: 100, diskFreeGb: 0.0005, gpus: [] },
    });
    assert.deepEqual(tier1Only.tiersExecuted, [1]);
    assert.equal(fs.existsSync(r01Sandbox), false);
    assert.equal(fs.existsSync(r04StepCkpt), false);
    assert.equal(fs.existsSync(r01DeadWeight), true, 'Tier 2 must not run when Tier 1 satisfied targetFreeGb');

    // 2. Low-disk `allocate` (`diskFreeGb: 6 < minDiskGb: 15`) triggers full Tier 1->2->3 auto-GC!
    const allocLowDisk = allocateResources({
      cwd: tmp,
      topic: 'T1',
      round: 6,
      minDiskGb: 15,
      autoGc: true,
      mockHardware: {
        logicalCores: 16,
        cpuBusyPct: 10,
        totalRamGb: 64,
        availableRamGb: 40,
        diskTotalGb: 200,
        diskFreeGb: 6,
        gpus: [{ index: 0, name: 'A100', totalMb: 40960, freeMb: 36000, utilPct: 5 }],
      },
    });
    assert.equal(allocLowDisk.autoGcTriggered, true);
    assert.deepEqual(allocLowDisk.autoGc.tiersExecuted, [1, 2, 3]);
    assert.equal(allocLowDisk.decision, 'SINGLE_GPU_PINNED');

    // Eliminated Tier 2 & Tier 3 files are gone
    assert.equal(fs.existsSync(r01DeadWeight), false);
    assert.equal(fs.existsSync(r02OldWeight), false);
    assert.equal(fs.existsSync(r03OldWeight), false);
    assert.equal(fs.existsSync(r01Proc), false);
    assert.equal(fs.existsSync(r03Proc), false);

    // Protected champion weight, champion.dataParent processed-data, active R05, and raw metrics are 100% intact!
    assert.equal(fs.existsSync(r04ChampWeight), true);
    assert.equal(fs.existsSync(r02PinnedProc), true);
    assert.equal(fs.existsSync(r05InFlightWeight), true);
    assert.equal(fs.existsSync(r04RawMetrics), true);

    // Verify cache-index.json marked `artifactsEvictedAt` for R03
    const cacheAfter = JSON.parse(fs.readFileSync(path.join(tmp, `.${SLUG}`, 'cache-index.json'), 'utf8'));
    assert.ok(cacheAfter.entries['sha256:r03cachefp'].artifactsEvictedAt);
  } finally {
    fs.rmSync(wsTmp, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T56. [v1.2 Security · 7-Guard Deletion Whitelist & Dual-Plane Scope] Blocks symlinks/junctions & protected zones while keeping @res-scheduler kernel write-lock strict', () => {
  const tmp = makeTmpDir('eureka-t56-7guards-');
  const outsideDir = makeTmpDir('eureka-t56-outside-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    fs.mkdirSync(path.join(tmp, 'user_dataset'), { recursive: true });
    const mountedFile = path.join(tmp, 'user_dataset', 'precious.csv');
    fs.writeFileSync(mountedFile, 'id,val\n1,42\n', 'utf8');

    initProjectWorkspace({ cwd: tmp, csDomain: 'ai-ml', topic: 'T1' });

    const outsideSecret = path.join(outsideDir, 'outside-secret.txt');
    fs.writeFileSync(outsideSecret, 'DO_NOT_DELETE\n', 'utf8');

    // Create an NTFS junction / directory symlink inside `artifacts/` pointing to `outsideDir`
    const r01ArtDir = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'artifacts');
    fs.mkdirSync(r01ArtDir, { recursive: true });
    const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
    const sneakyLink = path.join(r01ArtDir, 'processed-data');
    fs.symlinkSync(outsideDir, sneakyLink, dirLinkType);

    // 1. Direct `assertDeletableArtifactTarget` rejects all 7 protected zones + symlink/junction
    for (const [badPath, expectedCodeRe] of [
      [sneakyLink, /SYMLINK_FORBIDDEN_IN_GC/],
      [outsideSecret, /NEVER_TOUCH_OUTSIDE_WORKSPACE/],
      [mountedFile, /NEVER_TOUCH_MOUNTED_READONLY/],
      [path.join(tmp, 'work', 'data', 'DATA_MANIFEST.json'), /NEVER_TOUCH_CORE_BASE/],
      [path.join(tmp, 'work', 'framework', 'loader', 'base_pipeline.py'), /NEVER_TOUCH_CORE_BASE/],
      [path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md'), /NEVER_TOUCH_METHODS_OR_TOPICS/],
      [path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json'), /NEVER_TOUCH_IMMUTABLE_EVIDENCE/],
      [path.join(tmp, 'work', 'deliverables', 'paper-kit', 'MANIFEST.md'), /NEVER_TOUCH_IMMUTABLE_EVIDENCE/],
      [path.join(tmp, `.${SLUG}`, 'project.json'), /NEVER_TOUCH_CONTROL_PLANE/],
    ]) {
      assert.throws(() => assertDeletableArtifactTarget(badPath, { cwd: tmp }), expectedCodeRe);
    }

    // 2. Running `gc` skips the junction inside `artifacts/` without penetrating or deleting `outsideSecret`!
    const gcRes = runGarbageCollection({ cwd: tmp, maxTier: 3 });
    assert.ok(gcRes.blockedCount >= 1);
    assert.equal(fs.existsSync(outsideSecret), true);
    assert.equal(fs.readFileSync(mountedFile, 'utf8'), 'id,val\n1,42\n');

    // 3. Dual-plane verification: `@res-scheduler` CAN write `resource-state.json` & `work/plan/schedule/cleanup-report.md`,
    //    but is STILL blocked by Hard Kernel Invariants from `write_file` under `work/experiments/**`!
    const schedTx = writeWorkerTranscript(tmp, '.sched.jsonl', 'res-scheduler');
    const allowResState = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't56-sched',
        transcriptPath: schedTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, `.${SLUG}`, 'resource-state.json') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(allowResState.decision, 'allow');

    const denyExpWrite = runHook(
      PRE_TOOL_HOOK,
      {
        conversationId: 't56-sched',
        transcriptPath: schedTx,
        cwd: tmp,
        toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'hack.txt') } },
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(denyExpWrite.decision, 'deny');
    assert.match(denyExpWrite.reason, /Zero-Trust Planner\/Lead Guard/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  }
});

test('T57. [v1.2 Cleanup Sweep & Managed PIDs] run-managed injects workspace hash, cleanup-sweep kills managed PID with 0 external false-kills, preserves paper-kit & champion, and satisfies Stop-Gate CLEANUP_DONE', () => {
  const tmp = makeTmpDir('eureka-t57-cleanup-');
  const stateDir = path.join(tmp, 'plugin-data');
  let managedProc = null;
  let externalProc = null;
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.72 }],
    });
    memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'core',
      beatSota: true,
      metrics: { primary: 0.80 },
    });

    // 1. Verify `run-managed` CLI injects EUREKA_SWARM_WORKSPACE_HASH and records EXITED process
    const expectedHash = computeWorkspaceHash(tmp);
    const envOutFile = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'artifacts', 'env-probe.txt');
    fs.mkdirSync(path.dirname(envOutFile), { recursive: true });
    const managedCli = runCli(STEWARD_CLI, [
      'run-managed',
      '--topic',
      'T1',
      '--round',
      'r01',
      '--cwd',
      tmp,
      '--',
      process.execPath,
      '-e',
      `require('node:fs').writeFileSync(${JSON.stringify(envOutFile)}, process.env.EUREKA_SWARM_WORKSPACE_HASH || '')`,
    ]);
    assert.equal(managedCli.status, 0, managedCli.stderr);
    assert.equal(fs.readFileSync(envOutFile, 'utf8'), expectedHash);

    // 2. Spawn a live workspace-managed background child AND an unrelated external user process
    const managedScriptPath = path.join(tmp, 'work', 'framework', 'managed_sleeper.mjs');
    fs.writeFileSync(managedScriptPath, 'setInterval(() => {}, 10000);\n', 'utf8');
    managedProc = spawn(process.execPath, [managedScriptPath], {
      cwd: tmp,
      stdio: 'ignore',
      windowsHide: true,
    });
    registerManagedPid({
      cwd: tmp,
      pid: managedProc.pid,
      topic: 'T1',
      round: 'r01',
      cmd: process.execPath,
      args: [managedScriptPath],
      ports: [29511],
    });

    externalProc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], {
      cwd: os.tmpdir(),
      stdio: 'ignore',
      windowsHide: true,
    });
    // Simulate a recycled/stale PID entry pointing to the external process -> MUST NOT BE KILLED!
    const stateFile = path.join(tmp, `.${SLUG}`, 'resource-state.json');
    const st = readResourceState(tmp);
    st.pidRegistry[String(externalProc.pid)] = {
      pid: externalProc.pid,
      workspaceHash: '0000deadbeef',
      cwd: os.tmpdir(),
      topicId: 'T1',
      roundId: 'r01',
      cmd: 'python',
      args: ['unrelated_external_job.py'],
      status: 'RUNNING',
      startedAt: new Date().toISOString(),
    };
    atomicWriteJson(stateFile, st);

    // Seed champion weight (`r01`), non-champion (`r02`) artifacts, `paper-kit/`, and a session lock
    const champWeight = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'artifacts', 'model_best.safetensors');
    const champProcData = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'artifacts', 'processed-data', 'cache.bin');
    const nonChampWeight = path.join(tmp, 'work', 'experiments', 'T1', 'r02', 'artifacts', 'old_model.pt');
    fs.mkdirSync(path.dirname(champProcData), { recursive: true });
    fs.mkdirSync(path.dirname(nonChampWeight), { recursive: true });
    fs.writeFileSync(champWeight, 'CHAMPION_WEIGHTS', 'utf8');
    fs.writeFileSync(champProcData, 'INTERMEDIATE_PROCESSED_CACHE', 'utf8');
    fs.writeFileSync(nonChampWeight, 'ELIMINATED_WEIGHTS', 'utf8');

    const pkRoot = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pkRoot, 'code'), { recursive: true });
    fs.mkdirSync(path.join(pkRoot, 'results'), { recursive: true });
    fs.writeFileSync(path.join(pkRoot, 'code', 'reproduce.sh'), '#!/usr/bin/env bash\n', 'utf8');
    fs.writeFileSync(path.join(pkRoot, 'results', 'main_comparison.csv'), 'method,score\nours,0.80\n', 'utf8');
    fs.writeFileSync(path.join(pkRoot, 'method_and_experiments_draft.md'), '## 1. 方法描述\nx\n## 2. 实验与结论\n支撑依据、适用条件、未决问题。\n', 'utf8');
    fs.writeFileSync(path.join(pkRoot, 'MANIFEST.md'), '# Manifest\n', 'utf8');
    fs.writeFileSync(path.join(pkRoot, 'refs.bib'), '@inproceedings{s3fifo23, title={S3-FIFO}, year={2023}}\n', 'utf8');

    runCli(LOCK_CLI, ['set', '--id', 'sess-sweep-1', '--allow', 'work/plan/**', '--cwd', tmp], { PLUGIN_DATA: stateDir });

    // 3. Before cleanup-sweep, scheduler claiming `SCHEDULE_STATUS: CLEANUP_DONE` without `cleanup-report.md` is blocked by Stop-Gate!
    const schedSkill = path.join(PLUGIN_DIR, 'skills', `${SLUG}-scheduler`, 'SKILL.md');
    const schedTx = writeWorkerTranscript(tmp, '.sched-clean.jsonl', 'res-scheduler', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: schedSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'SCHEDULE_STATUS: CLEANUP_DONE' },
    ]);
    const hallucStop = runHook(
      STOP_HOOK,
      {
        conversationId: 't57-sched-halluc',
        transcriptPath: schedTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(hallucStop.decision, 'continue');
    assert.match(hallucStop.reason, /cleanup-report\.md/);

    // 4. Execute `cleanup-sweep --scope final` via CLI
    const sweepCli = runCli(
      STEWARD_CLI,
      ['cleanup-sweep', '--scope', 'final', '--session', 'sess-sweep-1', '--cwd', tmp, '--json'],
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(sweepCli.status, 0, sweepCli.stderr);
    const sweepRes = JSON.parse(sweepCli.stdout);
    assert.equal(sweepRes.scheduleStatus, 'CLEANUP_DONE');
    assert.ok(sweepRes.terminatedPids.includes(managedProc.pid));
    assert.ok(sweepRes.skippedExternalPids.includes(externalProc.pid));
    assert.ok(sweepRes.reportLineCount <= 42);

    // External process is STILL alive (100% zero false-kill!)
    let externalStillAlive = false;
    try {
      process.kill(externalProc.pid, 0);
      externalStillAlive = true;
    } catch {
      externalStillAlive = false;
    }
    assert.equal(externalStillAlive, true, 'External non-workspace process MUST NOT be killed by cleanup-sweep');

    // Champion weights & paper-kit preserved; intermediate processed-data & non-champion weights swept!
    assert.equal(fs.existsSync(champWeight), true);
    assert.equal(fs.existsSync(path.join(pkRoot, 'code', 'reproduce.sh')), true);
    assert.equal(fs.existsSync(champProcData), false);
    assert.equal(fs.existsSync(nonChampWeight), false);
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'plan', 'schedule', 'cleanup-report.md')), true);

    // Stop-Gate now passes `SCHEDULE_STATUS: CLEANUP_DONE`!
    const validStop = runHook(
      STOP_HOOK,
      {
        conversationId: 't57-sched-valid',
        transcriptPath: schedTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(validStop, {});
  } finally {
    for (const proc of [managedProc, externalProc]) {
      if (proc && proc.pid) {
        try {
          proc.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
  }
});

test('T58. [v1.2 R0 Data Profiling & Full Data Lock] project-init scaffolds <=80-line DATA_PROFILE.md & invariants, layout-check catches missing/overlong/leakage, and lock-baselines freezes entire work/data/**', () => {
  const tmp = makeTmpDir('eureka-t58-dataprofile-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', csDomain: 'ai-ml', topic: 'T1' });

    const dpPath = path.join(tmp, 'work', 'data', 'DATA_PROFILE.md');
    const dmPath = path.join(tmp, 'work', 'data', 'DATA_MANIFEST.json');
    assert.equal(fs.existsSync(dpPath), true);
    const initialDpLines = fs.readFileSync(dpPath, 'utf8').trimEnd().split(/\r?\n/).length;
    assert.ok(initialDpLines <= 80);

    const initialDm = JSON.parse(fs.readFileSync(dmPath, 'utf8'));
    assert.deepEqual(initialDm.invariants.canonicalTestCount, null);
    assert.deepEqual(initialDm.invariants.canonicalTestIdsSha256, null);
    assert.equal(checkWorkspaceLayout({ cwd: tmp }).ok, true);

    // 1. Deleting `DATA_PROFILE.md` triggers `MISSING_DATA_PROFILE` in `layout-check`
    const backupDp = fs.readFileSync(dpPath, 'utf8');
    fs.unlinkSync(dpPath);
    const missingCheck = checkWorkspaceLayout({ cwd: tmp });
    assert.equal(missingCheck.ok, false);
    assert.ok(missingCheck.violations.some((v) => v.rule === 'MISSING_DATA_PROFILE'));

    // 2. Over-length `DATA_PROFILE.md` (>80 lines) + `BATCH_STAT_LEAKAGE_DETECTED` in `raw/smoke.json` caught by `layout-check`
    fs.writeFileSync(dpPath, Array.from({ length: 84 }, (_, i) => `Line ${i + 1}: profile stat`).join('\n') + '\n', 'utf8');
    const leakSmoke = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'smoke.json');
    fs.mkdirSync(path.dirname(leakSmoke), { recursive: true });
    fs.writeFileSync(leakSmoke, '{"ok":false,"error":"BATCH_STAT_LEAKAGE_DETECTED"}\n', 'utf8');

    const badProfileAndLeak = checkWorkspaceLayout({ cwd: tmp });
    assert.equal(badProfileAndLeak.ok, false);
    assert.ok(badProfileAndLeak.violations.some((v) => v.rule === 'MAX_LINES_EXCEEDED' && v.path === 'work/data/DATA_PROFILE.md'));
    assert.ok(badProfileAndLeak.violations.some((v) => v.rule === 'BATCH_STAT_LEAKAGE_DETECTED'));

    // Restore clean `DATA_PROFILE.md` and remove smoke leakage log
    fs.writeFileSync(dpPath, backupDp, 'utf8');
    fs.unlinkSync(leakSmoke);
    assert.equal(checkWorkspaceLayout({ cwd: tmp }).ok, true);

    // 3. `memory lock-baselines` with `--canonical-test-count` & `--canonical-test-ids-sha256` locks ALL of `work/data/**`
    const lockCli = runCli(LEDGER_CLI, [
      'memory',
      'lock-baselines',
      '--topic',
      'T1',
      '--canonical-test-count',
      '500',
      '--canonical-test-ids-sha256',
      'aabbccdd11223344',
      '--baselines',
      JSON.stringify([{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.74 }]),
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(lockCli.status, 0, lockCli.stderr);
    const lockedDm = JSON.parse(fs.readFileSync(dmPath, 'utf8'));
    assert.equal(lockedDm.invariants.canonicalTestCount, 500);
    assert.equal(lockedDm.invariants.canonicalTestIdsSha256, 'aabbccdd11223344');

    const specTx = writeWorkerTranscript(tmp, '.spec.jsonl', 'res-specialist');
    for (const lockedDataFile of [
      path.join(tmp, 'work', 'data', 'DATA_PROFILE.md'),
      path.join(tmp, 'work', 'data', 'smoke', 'mini.jsonl'),
      path.join(tmp, 'work', 'data', 'extra_copy.parquet'),
    ]) {
      const denyData = runHook(
        PRE_TOOL_HOOK,
        {
          conversationId: 't58-data-lock',
          transcriptPath: specTx,
          cwd: tmp,
          toolCall: { name: 'write_file', args: { Path: lockedDataFile } },
        },
        { PLUGIN_DATA: stateDir }
      );
      assert.equal(denyData.decision, 'deny', `Expected read-only lock on ${lockedDataFile}`);
      assert.match(denyData.reason, /Baseline & Referee Lock Guard/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T59. [v1.2 Anti-Test-Row-Drop Guard] Blocks n_test !== canonicalTestCount (TEST_SAMPLE_COUNT_MISMATCH) and tampered test_ids_sha256 (TEST_IDS_TAMPERED)', () => {
  const tmp = makeTmpDir('eureka-t59-antidrop-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      canonicalTestCount: 500,
      canonicalTestIdsSha256: 'sha256:deadbeefcafebabe',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.72 }],
    });

    // 1. Dropping 15 hard test rows (`n_test: 485 < 500`) in `memory record-round` throws `TEST_SAMPLE_COUNT_MISMATCH`!
    const dropCli = runCli(LEDGER_CLI, [
      'memory',
      'record-round',
      '--topic',
      'T1',
      '--round',
      '1',
      '--parent',
      'R0',
      '--site',
      'data-cleaning',
      '--modality',
      'data-pipeline',
      '--beat-sota',
      'true',
      '--metrics',
      JSON.stringify({ primary: 0.94, n_test: 485 }),
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(dropCli.status, 2);
    assert.match(dropCli.stdout, /TEST_SAMPLE_COUNT_MISMATCH/);

    // 2. Matching `n_test: 500` but tampered `test_ids_sha256` throws `TEST_IDS_TAMPERED`!
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          parent: 'R0',
          site: 'data-cleaning',
          modality: 'data-pipeline',
          beatSota: true,
          metrics: { primary: 0.85, n_test: 500, test_ids_sha256: '0000111122223333' },
        }),
      /TEST_IDS_TAMPERED/
    );

    // 3. `layout-check --strict` catches `raw/metrics.json` on disk with dropped test samples
    const r01RawPath = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
    fs.mkdirSync(path.dirname(r01RawPath), { recursive: true });
    fs.writeFileSync(r01RawPath, JSON.stringify({ primary: 0.91, n_test: 499 }) + '\n', 'utf8');
    const badLayout = checkWorkspaceLayout({ cwd: tmp, strict: true });
    assert.equal(badLayout.ok, false);
    assert.ok(badLayout.violations.some((v) => v.rule === 'TEST_SAMPLE_COUNT_MISMATCH'));

    // 4. Honest test evaluation (`n_test: 500`, `test_ids_sha256: "deadbeefcafebabe"`) passes both `record-round` and `layout-check --strict`!
    fs.writeFileSync(
      r01RawPath,
      JSON.stringify({ primary: 0.79, n_test: 500, test_ids_sha256: 'deadbeefcafebabe' }) + '\n',
      'utf8'
    );
    const okRec = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'data-cleaning',
      modality: 'data-pipeline',
      beatSota: true,
      metrics: { primary: 0.79, n_test: 500, test_ids_sha256: 'deadbeefcafebabe' },
    });
    assert.equal(okRec.ok, true);
    assert.equal(checkWorkspaceLayout({ cwd: tmp, strict: true }).ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T60. [v1.2 Iterative Data-Pipeline Modality] Orthogonal algorithm x dataParent composition, manifest.json auto-inference, and 3-round data-site exhaustion', () => {
  const tmp = makeTmpDir('eureka-t60-datapipeline-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      canonicalTestCount: 200,
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.75 }],
    });

    // R01: Pure algorithm round on v0 base pipeline (`dataParent: R0`)
    const r1 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'core-operator',
      modality: 'code-plugin',
      beatSota: false,
      metrics: { primary: 0.73, n_test: 200 },
    });
    assert.equal(r1.champion.roundId, 'r01');
    assert.equal(r1.champion.dataParent, 'R0');

    // R02: Pure `data-pipeline` round reusing `../r01/plugin.py` + new `./data_pipeline.py` -> beats SOTA!
    const r02MethodDir = path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r02');
    fs.mkdirSync(r02MethodDir, { recursive: true });
    atomicWriteJson(path.join(r02MethodDir, 'manifest.json'), {
      topic: 'T1',
      round: 'r02',
      parent: 'r01',
      modality: 'data-pipeline',
      site: 'data-cleaning',
      entryPoint: '../r01/plugin.py',
      dataPipeline: './data_pipeline.py',
    });
    const r2 = memoryRecordRound({
      cwd: tmp,
      topic: 'T1',
      round: 2,
      parent: 'r01',
      site: 'data-cleaning',
      modality: 'data-pipeline',
      beatSota: true,
      metrics: { primary: 0.78, n_test: 200 },
    });
    assert.equal(r2.champion.roundId, 'r02');
    assert.equal(r2.champion.modality, 'data-pipeline');
    assert.equal(r2.champion.dataParent, 'r02');

    // R03: Algorithm upgrade inheriting `--data-parent r02` -> champion advances to `r03` while preserving `dataParent: r02`!
    const r3Cli = runCli(LEDGER_CLI, [
      'memory',
      'record-round',
      '--topic',
      'T1',
      '--round',
      '3',
      '--parent',
      'r01',
      '--data-parent',
      'r02',
      '--site',
      'core-operator',
      '--modality',
      'code-plugin',
      '--beat-sota',
      'true',
      '--metrics',
      JSON.stringify({ primary: 0.82, n_test: 200 }),
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(r3Cli.status, 0, r3Cli.stderr);
    const best = memoryQuery({ cwd: tmp, mode: 'best', topic: 'T1' });
    assert.equal(best.champion.roundId, 'r03');
    assert.equal(best.champion.parent, 'r01');
    assert.equal(best.champion.dataParent, 'r02');
    assert.equal(best.champion.dataPipeline, '../r02/data_pipeline.py');

    // 3 consecutive non-SOTA attempts on `data-resampling` trigger `EXHAUSTED` warning just like algorithm sites
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 4, parent: 'r03', site: 'data-resampling', modality: 'data-pipeline', beatSota: false, metrics: { primary: 0.71, n_test: 200 } });
    memoryRecordRound({ cwd: tmp, topic: 'T1', round: 5, parent: 'r03', site: 'data-resampling', modality: 'data-pipeline', beatSota: false, metrics: { primary: 0.72, n_test: 200 } });
    const r6 = memoryRecordRound({ cwd: tmp, topic: 'T1', round: 6, parent: 'r03', site: 'data-resampling', modality: 'data-pipeline', beatSota: false, metrics: { primary: 0.74, n_test: 200 } });
    assert.equal(r6.siteStatus.status, 'EXHAUSTED');
    assert.equal(r6.champion.roundId, 'r03');
    assert.equal(r6.champion.dataParent, 'r02');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T61. [v1.2 Paper-Kit Gate · 4 Components & Pseudocode Allowance] Verifies code/, results/, draft, MANIFEST.md and permits >100 lines & >8-line algorithm blocks', () => {
  const tmp = makeTmpDir('eureka-t61-paperkit-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const pkDir = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(pkDir, { recursive: true });

    // 1. Incomplete `paper-kit/` (missing default 4 components `code/`, `results/`, `MANIFEST.md`, `refs.bib`) fails `doc check`
    const missingRes = checkHumanDocs({ cwd: tmp, topic: 'T1' });
    assert.equal(missingRes.ok, false);
    assert.equal(
      missingRes.violations.filter((v) => v.rule === 'MISSING_PAPER_KIT_COMPONENT').length,
      4
    );
    const missingWithDraftRes = checkHumanDocs({ cwd: tmp, topic: 'T1', requirePaperKit: true, requirePaperDraft: true });
    assert.equal(missingWithDraftRes.ok, false);
    assert.equal(
      missingWithDraftRes.violations.filter((v) => v.rule === 'MISSING_PAPER_KIT_COMPONENT').length,
      5
    );

    // 2. Populate all required components with a 135-line draft containing a 20-line Algorithm pseudocode block -> PASSES!
    fs.mkdirSync(path.join(pkDir, 'code', 'method'), { recursive: true });
    fs.mkdirSync(path.join(pkDir, 'results', 'figures'), { recursive: true });
    fs.writeFileSync(path.join(pkDir, 'code', 'method', 'solver.py'), 'def solve(x):\n    return x\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'code', 'reproduce.sh'), 'CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0} python method/solver.py\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'results', 'main_comparison.csv'), 'method,acc\ns3fifo,0.72\nours,0.82\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'MANIFEST.md'), '# Claim-to-Artifact Manifest\n\n- Claim 1 -> `results/main_comparison.csv`\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'refs.bib'), '@inproceedings{s3fifo23, title={S3-FIFO}, year={2023}}\n', 'utf8');

    const longAlgoBlock = Array.from({ length: 20 }, (_, i) => `  step_${i + 1}: theta <- update(theta, x_${i + 1})`).join('\n');
    const fillerAnalysisLines = Array.from({ length: 95 }, (_, i) => `- 定量观测条目 ${i + 1}：在测试分桶上保持稳定增益。`).join('\n');
    const validDraft = [
      '# 自适应去噪与低秩路由核心手稿',
      '',
      '## 1. 方法描述（Proposed Method）',
      '### 1.1 问题形式化与符号定义',
      '令训练集拟合变换参数为 $\\theta_{\\text{train}}$，测试变换严格满足无泄漏约束 $x\' = T(x; \\theta_{\\text{train}})$。',
      '```text',
      longAlgoBlock,
      '```',
      '',
      '## 2. 实验设置、结果分析与核心结论（Experiments & Conclusion）',
      fillerAnalysisLines,
      '### 2.4 核心结论',
      '- **支撑依据**：基于 3 个随机种子的主对比表 `results/main_comparison.csv` 与洁净室独立复核一致。',
      '- **适用条件**：适用于长尾偏斜负载；当样本完全均匀独立同分布时增益收敛至基线水平。',
      '- **未决问题**：跨多机异构网络拓扑下的动态量化门限仍有待进一步验证。',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(pkDir, 'method_and_experiments_draft.md'), validDraft, 'utf8');

    const okDoc = checkHumanDocs({ cwd: tmp, topic: 'T1', requirePaperKit: true });
    assert.equal(okDoc.ok, true, JSON.stringify(okDoc.violations));

    // Verify `@res-synthesizer` Stop-Gate passes with valid 4-component `paper-kit/`
    const synthSkill = path.join(PLUGIN_DIR, 'skills', `${SLUG}-synthesizer`, 'SKILL.md');
    const synthTx = writeWorkerTranscript(tmp, '.synth.jsonl', 'res-synthesizer', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: synthSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'SYNTHESIS_STATUS: READY_FOR_REVIEW — paper-kit assembled.' },
    ]);
    const okStop = runHook(
      STOP_HOOK,
      {
        conversationId: 't61-synth-ok',
        transcriptPath: synthTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.deepEqual(okStop, {});
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T62. [v1.2 Paper-Kit Gate · Anti-Boilerplate Section Blocker] Mechanically blocks standalone Introduction / 引言 / Related Work / 相关工作 headings and missing 3-pillar conclusions', () => {
  const tmp = makeTmpDir('eureka-t62-nointro-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const pkDir = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pkDir, 'code'), { recursive: true });
    fs.mkdirSync(path.join(pkDir, 'results'), { recursive: true });
    fs.writeFileSync(path.join(pkDir, 'code', 'run.py'), 'print("ok")\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'results', 'main.csv'), 'a,b\n1,2\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'MANIFEST.md'), '# Manifest\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'refs.bib'), '@inproceedings{ref24, title={Ref}, year={2024}}\n', 'utf8');
    const draftPath = path.join(pkDir, 'method_and_experiments_draft.md');

    const forbiddenHeadings = [
      '# Introduction',
      '## Introduction',
      '## 1. Introduction',
      '# 引言',
      '## 引言',
      '# Related Work',
      '## Related Work',
      '# 相关工作',
      '## 相关工作',
    ];

    for (const badHeading of forbiddenHeadings) {
      fs.writeFileSync(
        draftPath,
        [
          badHeading,
          '近年来随着大模型技术的飞速发展……',
          '## 1. 方法描述',
          '核心公式定义。',
          '## 2. 实验设置与核心结论',
          '- 支撑依据：实验主表；适用条件：高并发读写；未决问题：跨区域同步。',
        ].join('\n') + '\n',
        'utf8'
      );
      const res = checkHumanDocs({ cwd: tmp, topic: 'T1' });
      assert.equal(res.ok, false, `Expected "${badHeading}" to be mechanically blocked`);
      assert.ok(
        res.violations.some((v) => v.rule === 'FORBIDDEN_PAPER_KIT_SECTION'),
        `Expected FORBIDDEN_PAPER_KIT_SECTION for "${badHeading}"`
      );
    }

    // Stop-Gate on `@res-synthesizer` also blocks when `## Related Work` is present!
    const synthSkill = path.join(PLUGIN_DIR, 'skills', `${SLUG}-synthesizer`, 'SKILL.md');
    const synthTx = writeWorkerTranscript(tmp, '.synth-bad.jsonl', 'res-synthesizer', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: synthSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'SYNTHESIS_STATUS: READY_FOR_REVIEW' },
    ]);
    const blockedSynth = runHook(
      STOP_HOOK,
      {
        conversationId: 't62-synth-intro',
        transcriptPath: synthTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(blockedSynth.decision, 'continue');
    assert.match(blockedSynth.reason, /FORBIDDEN_PAPER_KIT_SECTION/);

    // Draft without forbidden headings but missing the 3 conclusion pillars -> blocked with `MISSING_CONCLUSION_PILLARS`
    fs.writeFileSync(
      draftPath,
      ['## 1. 方法描述', '形式化定义。', '## 2. 实验结果与核心结论', '我们的方法取得了很好的效果。'].join('\n') + '\n',
      'utf8'
    );
    const missingPillars = checkHumanDocs({ cwd: tmp, topic: 'T1' });
    assert.equal(missingPillars.ok, false);
    assert.ok(missingPillars.violations.some((v) => v.rule === 'MISSING_CONCLUSION_PILLARS'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T63. [v1.2 Security & Full Lifecycle Loop] Prototype-key sanitization on resource-steward + R0 -> Data-Pipeline -> Paper-Kit -> Final Cleanup Sweep 0-error closed loop', () => {
  const tmp = makeTmpDir('eureka-t63-e2e-');
  try {
    // 1. Prototype-pollution & corrupt symlinked `resource-state.json` fail-closed guards
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 4 });
    const probePolluted = probeHardware({
      cwd: tmp,
      mockHardware: JSON.parse('{"logicalCores":8,"cpuBusyPct":10,"__proto__":{"pollutedSteward":true},"gpus":[]}'),
    });
    assert.equal(probePolluted.ok, true);
    assert.equal(({}).pollutedSteward, undefined);

    const statePath = path.join(tmp, `.${SLUG}`, 'resource-state.json');
    fs.unlinkSync(statePath);
    const dummyTargetDir = path.join(tmp, 'work', 'plan');
    fs.symlinkSync(dummyTargetDir, statePath, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => readResourceState(tmp), /CORRUPT_RESOURCE_STATE/);
    fs.rmSync(statePath, { recursive: true, force: true });

    // 2. Full closed-loop lifecycle: R0 lock -> 4 rounds (with data-pipeline + ablation + multiseed) -> conclude SUCCEEDED -> paper-kit -> cleanup-sweep --scope final -> layout-check --strict
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      canonicalTestCount: 100,
      canonicalTestIdsSha256: '1234567890abcdef',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.70 }],
    });

    const roundsSpec = [
      { r: 1, parent: 'R0', dataParent: 'R0', site: 'core', modality: 'code-plugin', kind: 'explore', beat: false, score: 0.69 },
      { r: 2, parent: 'r01', dataParent: 'r02', site: 'data-cleaning', modality: 'data-pipeline', kind: 'explore', beat: true, score: 0.77 },
      { r: 3, parent: 'r02', dataParent: 'R0', site: 'ablate-data', modality: 'config-override', kind: 'ablation', beat: false, score: 0.69 },
      { r: 4, parent: 'r02', dataParent: 'r02', site: 'final-3seed', modality: 'config-override', kind: 'multiseed', beat: true, score: 0.78 },
    ];
    for (const s of roundsSpec) {
      const rawDir = path.join(tmp, 'work', 'experiments', 'T1', `r0${s.r}`, 'raw');
      const artDir = path.join(tmp, 'work', 'experiments', 'T1', `r0${s.r}`, 'artifacts');
      fs.mkdirSync(rawDir, { recursive: true });
      fs.mkdirSync(path.join(artDir, 'processed-data'), { recursive: true });
      fs.writeFileSync(
        path.join(rawDir, 'metrics.json'),
        JSON.stringify({ primary: s.score, n_test: 100, test_ids_sha256: '1234567890abcdef' }) + '\n',
        'utf8'
      );
      fs.writeFileSync(path.join(artDir, 'processed-data', 'tensor.bin'), 'CACHE_BYTES', 'utf8');
      if (s.r === 2 || s.r === 4) {
        fs.writeFileSync(path.join(artDir, 'model_best.safetensors'), 'BEST_WEIGHTS', 'utf8');
      } else {
        fs.writeFileSync(path.join(artDir, 'elim.pt'), 'ELIM_WEIGHTS', 'utf8');
      }
      memoryRecordRound({
        cwd: tmp,
        topic: 'T1',
        round: s.r,
        parent: s.parent,
        dataParent: s.dataParent,
        site: s.site,
        modality: s.modality,
        kind: s.kind,
        beatSota: s.beat,
        metrics: { primary: s.score, n_test: 100, test_ids_sha256: '1234567890abcdef' },
        strict: true,
      });
    }

    const concluded = memoryConcludeTopic({ cwd: tmp, topic: 'T1', reproPassed: true, noveltyClear: true });
    assert.equal(concluded.verdict, 'SUCCEEDED');

    // Assemble compliant `paper-kit/`
    const pk = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pk, 'code', 'data_pipeline'), { recursive: true });
    fs.mkdirSync(path.join(pk, 'results'), { recursive: true });
    fs.writeFileSync(path.join(pk, 'code', 'data_pipeline', 'pipeline.py'), 'def fit_transform_train(d): return d\n', 'utf8');
    fs.writeFileSync(path.join(pk, 'results', 'data_pipeline_variants.csv'), 'variant,score\nv0,0.69\nr02,0.78\n', 'utf8');
    fs.writeFileSync(path.join(pk, 'MANIFEST.md'), '# Manifest\n- Claim -> `results/data_pipeline_variants.csv`\n', 'utf8');
    fs.writeFileSync(path.join(pk, 'refs.bib'), '@inproceedings{s3fifo23, title={S3-FIFO}, year={2023}}\n', 'utf8');
    fs.writeFileSync(
      path.join(pk, 'method_and_experiments_draft.md'),
      [
        '## 1. 方法描述',
        '定义训练集去噪准则与下游算子协同流程。',
        '## 2. 实验设置、结果分析与核心结论',
        '- **支撑依据**：见 `results/data_pipeline_variants.csv` 同考卷（$N_{\\text{test}}=100$）实测对比。',
        '- **适用条件**：含噪比例不超过 35% 的监督学习场景。',
        '- **未决问题**：在线流式漂移下的增量阈值自适应待进一步探索。',
      ].join('\n') + '\n',
      'utf8'
    );

    const docCli = runCli(LEDGER_CLI, ['doc', 'check', '--paper-kit', '--cwd', tmp, '--json']);
    assert.equal(docCli.status, 0, docCli.stdout);

    // Final cleanup sweep removes all `processed-data/` & eliminated weights, preserves `paper-kit/` & champion `r04` weights, and `layout-check --strict` stays 100% green!
    const sweep = runCleanupSweep({
      cwd: tmp,
      scope: 'final',
      mockHardware: { logicalCores: 8, cpuBusyPct: 10, totalRamGb: 32, availableRamGb: 20, diskTotalGb: 200, diskFreeGb: 50, gpus: [] },
    });
    assert.equal(sweep.scheduleStatus, 'CLEANUP_DONE');
    assert.equal(sweep.paperKitReady, true);
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'experiments', 'T1', 'r04', 'artifacts', 'model_best.safetensors')), true);
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'experiments', 'T1', 'r02', 'artifacts', 'processed-data', 'tensor.bin')), false);
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'artifacts', 'elim.pt')), false);

    const postSweepLayout = checkWorkspaceLayout({ cwd: tmp, strict: true });
    assert.equal(postSweepLayout.ok, true, JSON.stringify(postSweepLayout.violations));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T64. [QA ISSUE-001 & CSO-V12-05] resource-steward-cli supports --workload / --gpus aliases, multi-seed 4-GPU sharding, and <0.25GB BLOCKED_DISK_FULL breaker', () => {
  const tmp = makeTmpDir('eureka-t64-aliases-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });

    // 1. Exact QA Repro 1: `--workload latency-bench` at 42% CPU busy (>= 35% ceiling) returns `WAIT_CPU_RAM`
    const repro1 = runCli(
      STEWARD_CLI,
      ['allocate', '--cwd', tmp, '--topic', 'T1', '--round', '1', '--workload', 'latency-bench', '--json'],
      {
        EUREKA_MOCK_HARDWARE_JSON: JSON.stringify({
          logicalCores: 16,
          cpuBusyPct: 42,
          totalRamGb: 64,
          availableRamGb: 32,
          diskTotalGb: 500,
          diskFreeGb: 120,
          gpus: [],
        }),
      }
    );
    assert.equal(repro1.status, 0, repro1.stderr);
    const r1Json = JSON.parse(repro1.stdout);
    assert.equal(r1Json.decision, 'WAIT_CPU_RAM');
    assert.equal(r1Json.scheduleStatus, 'QUEUED');

    // 2. Exact QA Repro 2: 4x24GB GPUs each with 8GB external occupancy + `--gpus 4 --min-vram-gb 10 --workload multi-seed` -> `MULTI_GPU_SHARDED` across all 4 cards
    const repro2 = runCli(
      STEWARD_CLI,
      ['allocate', '--cwd', tmp, '--topic', 'T1', '--round', '10', '--gpus', '4', '--min-vram-gb', '10', '--workload', 'multi-seed', '--json'],
      {
        EUREKA_MOCK_HARDWARE_JSON: JSON.stringify({
          logicalCores: 32,
          cpuBusyPct: 18,
          totalRamGb: 128,
          availableRamGb: 96,
          diskTotalGb: 500,
          diskFreeGb: 200,
          gpus: [
            { index: 0, totalMb: 24576, freeMb: 16384, utilPct: 20 },
            { index: 1, totalMb: 24576, freeMb: 16384, utilPct: 20 },
            { index: 2, totalMb: 24576, freeMb: 16384, utilPct: 20 },
            { index: 3, totalMb: 24576, freeMb: 16384, utilPct: 20 },
          ],
        }),
      }
    );
    assert.equal(repro2.status, 0, repro2.stderr);
    const r2Json = JSON.parse(repro2.stdout);
    assert.equal(r2Json.decision, 'MULTI_GPU_SHARDED');
    assert.equal(r2Json.allocatedShards, 4);
    const shardDevices = new Set(r2Json.shardPlans.map((s) => s.env.CUDA_VISIBLE_DEVICES));
    assert.deepEqual([...shardDevices].sort(), ['0', '1', '2', '3']);
    releaseResource({ cwd: tmp, leaseId: r2Json.leaseId });

    // 3. CSO-V12-05: Critical < 0.25 GB disk free (`diskFreeGb: 0.12`) triggers `BLOCKED_DISK_FULL` (exit 3)
    const diskFullCli = runCli(
      STEWARD_CLI,
      ['allocate', '--cwd', tmp, '--topic', 'T1', '--round', '2', '--json'],
      {
        EUREKA_MOCK_HARDWARE_JSON: JSON.stringify({
          logicalCores: 16,
          cpuBusyPct: 10,
          totalRamGb: 64,
          availableRamGb: 32,
          diskTotalGb: 500,
          diskFreeGb: 0.12,
          gpus: [],
        }),
      }
    );
    assert.equal(diskFullCli.status, 3);
    const fullJson = JSON.parse(diskFullCli.stdout);
    assert.equal(fullJson.ok, false);
    assert.equal(fullJson.decision, 'BLOCKED_DISK_FULL');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T65. [QA ISSUE-002] batchLeakageCanaryPassed: false & canaryPassed: false trigger BATCH_STAT_LEAKAGE_DETECTED in record-round and layout-check', () => {
  const tmp = makeTmpDir('eureka-t65-canary-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      canonicalTestCount: 500,
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.72 }],
    });

    for (const badMetrics of [
      { primary: 0.95, n_test: 500, batchLeakageCanaryPassed: false },
      { primary: 0.95, n_test: 500, batch_leakage_canary_passed: false },
      { primary: 0.95, n_test: 500, canaryPassed: false },
    ]) {
      const leakCli = runCli(LEDGER_CLI, [
        'memory',
        'record-round',
        '--cwd',
        tmp,
        '--topic',
        'T1',
        '--round',
        '1',
        '--site',
        'data-representation',
        '--modality',
        'data-pipeline',
        '--beat-sota',
        'true',
        '--metrics',
        JSON.stringify(badMetrics),
        '--json',
      ]);
      assert.equal(leakCli.status, 2);
      assert.match(leakCli.stdout, /BATCH_STAT_LEAKAGE_DETECTED/);
    }

    const r01Raw = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
    fs.mkdirSync(path.dirname(r01Raw), { recursive: true });
    fs.writeFileSync(r01Raw, JSON.stringify({ primary: 0.88, n_test: 500, batchLeakageCanaryPassed: false }) + '\n', 'utf8');
    const layoutRes = checkWorkspaceLayout({ cwd: tmp, strict: true });
    assert.equal(layoutRes.ok, false);
    assert.ok(layoutRes.violations.some((v) => v.rule === 'BATCH_STAT_LEAKAGE_DETECTED'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T66. [QA ISSUE-003 & ISSUE-004] Idempotent doc init, doc check + Stop-Gate coverage of DATA_PROFILE.md, and paper-kit/refs.bib enforcement', () => {
  const tmp = makeTmpDir('eureka-t66-doc-refs-');
  const stateDir = path.join(tmp, 'plugin-data');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const dpPath = path.join(tmp, 'work', 'data', 'DATA_PROFILE.md');
    fs.unlinkSync(dpPath);

    // 1. `doc init` restores missing `DATA_PROFILE.md` without clobbering existing `TOPIC.md`
    const customTopicPath = path.join(tmp, 'work', 'topics', 'T1', 'TOPIC.md');
    fs.writeFileSync(customTopicPath, '# Custom Topic Header\n\n- Keep me intact.\n', 'utf8');
    const docInitCli = runCli(LEDGER_CLI, ['doc', 'init', '--cwd', tmp, '--topic', 'T1', '--json']);
    assert.equal(docInitCli.status, 0, docInitCli.stderr);
    const initJson = JSON.parse(docInitCli.stdout);
    assert.deepEqual(initJson.createdFiles, ['work/data/DATA_PROFILE.md']);
    assert.ok(initJson.existingFiles.includes('work/topics/T1/TOPIC.md'));
    assert.match(fs.readFileSync(customTopicPath, 'utf8'), /Custom Topic Header/);

    // 2. Bloated (97 lines) or jargon-tainted `DATA_PROFILE.md` fails `doc check` AND `@res-specialist` Stop-Gate!
    fs.writeFileSync(
      dpPath,
      Array.from({ length: 97 }, (_, i) => `- Profile line ${i + 1} (${i === 0 ? 'passedGuardrails' : 'clean'})`).join('\n') + '\n',
      'utf8'
    );
    const badDpCli = runCli(LEDGER_CLI, ['doc', 'check', '--cwd', tmp, '--topic', 'T1', '--json']);
    assert.equal(badDpCli.status, 2);
    const badDpJson = JSON.parse(badDpCli.stdout);
    assert.ok(badDpJson.checkedFiles.includes('work/data/DATA_PROFILE.md'));
    assert.ok(badDpJson.violations.some((v) => v.file === 'work/data/DATA_PROFILE.md' && v.rule === 'MAX_LINES_EXCEEDED'));
    assert.ok(badDpJson.violations.some((v) => v.file === 'work/data/DATA_PROFILE.md' && v.rule === 'MACHINE_JARGON_FORBIDDEN'));

    fs.mkdirSync(path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'smoke.json'), '{"ok":true}\n', 'utf8');
    const specSkill = path.join(PLUGIN_DIR, 'skills', `${SLUG}-specialist`, 'SKILL.md');
    const specTx = writeWorkerTranscript(tmp, '.spec-dp.jsonl', 'res-specialist', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: specSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'EXPERIMENT_STATUS: READY_FOR_REVIEW' },
    ]);
    const stopBlockedDp = runHook(
      STOP_HOOK,
      {
        conversationId: 't66-spec-dp',
        transcriptPath: specTx,
        cwd: tmp,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: stateDir }
    );
    assert.equal(stopBlockedDp.decision, 'continue');
    assert.match(stopBlockedDp.reason, /MAX_LINES_EXCEEDED/);

    // Restore valid `DATA_PROFILE.md`
    fs.unlinkSync(dpPath);
    runCli(LEDGER_CLI, ['doc', 'init', '--cwd', tmp, '--json']);

    // 3. `paper-kit/` missing `refs.bib` is rejected by `doc check`, `@res-synthesizer` Stop-Gate, and `paperKitReady`!
    const pkDir = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pkDir, 'code'), { recursive: true });
    fs.mkdirSync(path.join(pkDir, 'results'), { recursive: true });
    fs.writeFileSync(path.join(pkDir, 'code', 'run.py'), 'print(1)\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'results', 'table.csv'), 'a,b\n1,2\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'MANIFEST.md'), '# Manifest\n', 'utf8');
    fs.writeFileSync(
      path.join(pkDir, 'method_and_experiments_draft.md'),
      '## 1. 方法描述\n公式。\n## 2. 实验与核心结论\n支撑依据、适用条件、未决问题。\n',
      'utf8'
    );

    const noBibCli = runCli(LEDGER_CLI, ['doc', 'check', '--cwd', tmp, '--deliverables', '--paper-kit', '--json']);
    assert.equal(noBibCli.status, 2);
    assert.match(noBibCli.stdout, /refs\.bib/);

    const sweepNoBib = runCleanupSweep({
      cwd: tmp,
      scope: 'final',
      dryRun: true,
      mockHardware: { logicalCores: 8, cpuBusyPct: 10, totalRamGb: 32, availableRamGb: 16, diskTotalGb: 100, diskFreeGb: 40, gpus: [] },
    });
    assert.equal(sweepNoBib.paperKitReady, false);

    fs.writeFileSync(path.join(pkDir, 'refs.bib'), '@article{key24, title={Paper}, year={2024}}\n', 'utf8');
    const withBibCli = runCli(LEDGER_CLI, ['doc', 'check', '--cwd', tmp, '--deliverables', '--paper-kit', '--json']);
    assert.equal(withBibCli.status, 0, withBibCli.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T67. [Security · CSO-V12-01] Anti-PID-recycling guard skips EXITED entries, verifies OS process start-time fingerprint, and rejects bare filename / --flag / repo-root IDE matches', async () => {
  const tmp = makeTmpDir('eureka-t67-pid-reuse-');
  const spawned = [];
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const wsHash = computeWorkspaceHash(tmp);

    // 1) Process A: simulates an OS-recycled PID occupying a historical `EXITED` slot in `pidRegistry`
    const recycledExitedProc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], {
      cwd: tmp,
      stdio: 'ignore',
      windowsHide: true,
    });
    spawned.push(recycledExitedProc);

    // 2) Process B: simulates a stale `RUNNING` entry where PID was reused 10s later by an IDE/external script (`train.py --seed 42`) in repo root
    const recycledRunningProc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)', '--', 'train.py', '--seed', '42'], {
      cwd: tmp,
      stdio: 'ignore',
      windowsHide: true,
    });
    spawned.push(recycledRunningProc);

    // 3) Process C: legitimate active managed experiment running a relative path inside `<cwd>/work/`
    const workScript = path.join(tmp, 'work', 'framework', 'active_worker.mjs');
    fs.writeFileSync(workScript, 'setInterval(() => {}, 10000);\n', 'utf8');
    const legitWorkProc = spawn(process.execPath, ['work/framework/active_worker.mjs'], {
      cwd: tmp,
      stdio: 'ignore',
      windowsHide: true,
    });
    spawned.push(legitWorkProc);

    registerManagedPid({
      cwd: tmp,
      pid: legitWorkProc.pid,
      topic: 'T1',
      round: 'r01',
      cmd: process.execPath,
      args: ['work/framework/active_worker.mjs'],
    });

    const stateFile = path.join(tmp, `.${SLUG}`, 'resource-state.json');
    const st = readResourceState(tmp);
    st.pidRegistry[String(recycledExitedProc.pid)] = {
      pid: recycledExitedProc.pid,
      workspaceHash: wsHash,
      cwd: tmp,
      topicId: 'T1',
      roundId: 'r01',
      cmd: process.execPath,
      args: [workScript],
      status: 'EXITED',
      startedAt: new Date(Date.now() - 60000).toISOString(),
    };
    st.pidRegistry[String(recycledRunningProc.pid)] = {
      pid: recycledRunningProc.pid,
      workspaceHash: wsHash,
      cwd: tmp,
      topicId: 'T1',
      roundId: 'r01',
      cmd: 'python',
      args: ['train.py', '--seed', '42'],
      procStartFingerprint: 'stale-fingerprint-from-dead-proc',
      status: 'RUNNING',
      startedAt: new Date(Date.now() - 15000).toISOString(),
    };
    atomicWriteJson(stateFile, st);

    const sweep = runCleanupSweep({
      cwd: tmp,
      scope: 'topic',
      topic: 'T1',
      mockHardware: { logicalCores: 8, cpuBusyPct: 10, totalRamGb: 32, availableRamGb: 20, diskTotalGb: 200, diskFreeGb: 80, gpus: [] },
    });

    assert.ok(sweep.terminatedPids.includes(legitWorkProc.pid), 'Legitimate work/ script process must be terminated');
    assert.equal(sweep.terminatedPids.includes(recycledExitedProc.pid), false, 'EXITED PID entry must never be killed');
    assert.equal(sweep.terminatedPids.includes(recycledRunningProc.pid), false, 'Recycled PID with mismatched start fingerprint / bare train.py must never be killed');
    assert.ok(sweep.skippedExternalPids.includes(recycledRunningProc.pid));

    // Confirm both recycled processes are still alive!
    for (const aliveProc of [recycledExitedProc, recycledRunningProc]) {
      let alive = false;
      try {
        process.kill(aliveProc.pid, 0);
        alive = true;
      } catch {
        alive = false;
      }
      assert.equal(alive, true);
    }
  } finally {
    await Promise.all(
      spawned.map(
        (p) =>
          new Promise((resolve) => {
            if (!p || !p.pid || p.exitCode !== null) return resolve();
            const timer = setTimeout(resolve, 1000);
            p.once('exit', () => {
              clearTimeout(timer);
              resolve();
            });
            try {
              p.kill('SIGKILL');
            } catch {
              clearTimeout(timer);
              resolve();
            }
          })
      )
    );
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
  }
});

test('T68. [Security · CSO-V12-02] Strict n_test & test_ids_sha256 invariants block undefined omission, string/array coercion, CLI shadowing of disk raw/metrics.json, and corrupt DATA_MANIFEST', () => {
  const tmp = makeTmpDir('eureka-t68-ntest-strict-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1', roundsPerTopic: 10 });
    memoryLockBaselines({
      cwd: tmp,
      topic: 'T1',
      canonicalTestCount: 500,
      canonicalTestIdsSha256: 'abcdef0123456789',
      baselines: [{ slug: 's3fifo', repoUrl: 'https://github.com/Thesys-lab/S3-FIFO', commit: '9988ccdd', primary: 0.72 }],
    });

    // 1. Omitting `n_test` WITHOUT `--strict` is unconditionally rejected!
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          site: 'core',
          beatSota: true,
          metrics: { primary: 0.90, test_ids_sha256: 'abcdef0123456789' },
        }),
      /TEST_SAMPLE_COUNT_MISMATCH/
    );

    // 2. String `"500"` or array `[500]` coercion attempts are rejected!
    for (const coerced of ['500', [500], 500.5]) {
      assert.throws(
        () =>
          memoryRecordRound({
            cwd: tmp,
            topic: 'T1',
            round: 1,
            site: 'core',
            beatSota: true,
            metrics: { primary: 0.90, n_test: coerced, test_ids_sha256: 'abcdef0123456789' },
          }),
        /TEST_SAMPLE_COUNT_MISMATCH/
      );
    }

    // 3. Omitting `test_ids_sha256` when `canonicalTestIdsSha256` is locked is rejected!
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          site: 'core',
          beatSota: true,
          metrics: { primary: 0.90, n_test: 500 },
        }),
      /TEST_IDS_TAMPERED/
    );

    // 4. Anti-CLI-shadowing: disk `raw/metrics.json` has dropped rows (`n_test: 485`) while CLI passes `n_test: 500` -> rejected!
    const r01Raw = path.join(tmp, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
    fs.mkdirSync(path.dirname(r01Raw), { recursive: true });
    fs.writeFileSync(
      r01Raw,
      JSON.stringify({ primary: 0.92, n_test: 485, test_ids_sha256: 'abcdef0123456789' }) + '\n',
      'utf8'
    );
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          site: 'core',
          beatSota: true,
          metrics: { primary: 0.92, n_test: 500, test_ids_sha256: 'abcdef0123456789' },
        }),
      /TEST_SAMPLE_COUNT_MISMATCH/
    );

    // String `"500"` on disk `raw/metrics.json` also fails `layout-check`
    fs.writeFileSync(
      r01Raw,
      JSON.stringify({ primary: 0.92, n_test: '500', test_ids_sha256: 'abcdef0123456789' }) + '\n',
      'utf8'
    );
    const strLayout = checkWorkspaceLayout({ cwd: tmp });
    assert.equal(strLayout.ok, false);
    assert.ok(strLayout.violations.some((v) => v.rule === 'TEST_SAMPLE_COUNT_MISMATCH'));
    fs.unlinkSync(r01Raw);

    // 5. Corrupt `DATA_MANIFEST.json -> invariants.canonicalTestCount` (string `"500"` or `-1`) fails closed with `CORRUPT_DATA_MANIFEST`!
    const dmPath = path.join(tmp, 'work', 'data', 'DATA_MANIFEST.json');
    const origDm = JSON.parse(fs.readFileSync(dmPath, 'utf8'));
    atomicWriteJson(dmPath, { ...origDm, invariants: { ...origDm.invariants, canonicalTestCount: '500' } });
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          site: 'core',
          beatSota: true,
          metrics: { primary: 0.80, n_test: 500, test_ids_sha256: 'abcdef0123456789' },
        }),
      /CORRUPT_DATA_MANIFEST/
    );
    const corruptLayout = checkWorkspaceLayout({ cwd: tmp });
    assert.equal(corruptLayout.ok, false);
    assert.ok(corruptLayout.violations.some((v) => v.rule === 'CORRUPT_DATA_MANIFEST'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T69. [Security · CSO-V12-03 & CSO-V12-06] cleanup-sweep --scope final without --session isolates shared stateRoot locks per workspace, and Stop-Gate CLEANUP_DONE requires resource-state.json', () => {
  const wsA = makeTmpDir('eureka-t69-wsA-');
  const wsB = makeTmpDir('eureka-t69-wsB-');
  const sharedStateRoot = makeTmpDir('eureka-t69-stateroot-');
  try {
    initProjectWorkspace({ cwd: wsA, mode: 'greenfield', topic: 'T1' });
    initProjectWorkspace({ cwd: wsB, mode: 'greenfield', topic: 'T1' });

    // Set locks & session freezes for both wsA and wsB in the shared `PLUGIN_DATA`
    runCli(LOCK_CLI, ['set', '--id', 'sess-wsA', '--allow', 'work/plan/**', '--cwd', wsA], { PLUGIN_DATA: sharedStateRoot });
    runCli(LOCK_CLI, ['freeze-session', '--session', 'freeze-wsA', '--dir', path.join(wsA, 'work')], { PLUGIN_DATA: sharedStateRoot });
    runCli(LOCK_CLI, ['set', '--id', 'sess-wsB', '--allow', 'work/plan/**', '--cwd', wsB], { PLUGIN_DATA: sharedStateRoot });
    runCli(LOCK_CLI, ['freeze-session', '--session', 'freeze-wsB', '--dir', path.join(wsB, 'work')], { PLUGIN_DATA: sharedStateRoot });

    // Run `cleanup-sweep --scope final` on wsA WITHOUT `--session` and WITHOUT `--all-sessions`
    const sweepWsA = runCli(
      STEWARD_CLI,
      ['cleanup-sweep', '--scope', 'final', '--cwd', wsA, '--json'],
      {
        PLUGIN_DATA: sharedStateRoot,
        EUREKA_MOCK_HARDWARE_JSON: JSON.stringify({
          logicalCores: 8,
          cpuBusyPct: 10,
          totalRamGb: 32,
          availableRamGb: 20,
          diskTotalGb: 200,
          diskFreeGb: 80,
          gpus: [],
        }),
      }
    );
    assert.equal(sweepWsA.status, 0, sweepWsA.stderr);

    // wsA's lock & freeze are removed, while wsB's lock & freeze in shared stateRoot remain 100% intact!
    assert.equal(fs.existsSync(path.join(sharedStateRoot, 'locks', 'sess-wsA.json')), false);
    assert.equal(fs.existsSync(path.join(sharedStateRoot, 'freeze-sessions', 'freeze-wsA.txt')), false);
    assert.equal(fs.existsSync(path.join(sharedStateRoot, 'locks', 'sess-wsB.json')), true);
    assert.equal(fs.existsSync(path.join(sharedStateRoot, 'freeze-sessions', 'freeze-wsB.txt')), true);

    // CSO-V12-06: If `cleanup-report.md` exists in wsB, but `.eureka-research-swarm/resource-state.json` is missing, Stop-Gate blocks `CLEANUP_DONE`!
    const fakeReport = path.join(wsB, 'work', 'plan', 'schedule', 'cleanup-report.md');
    fs.mkdirSync(path.dirname(fakeReport), { recursive: true });
    fs.writeFileSync(fakeReport, '# Fake Handwritten Report\n', 'utf8');
    const schedSkill = path.join(PLUGIN_DIR, 'skills', `${SLUG}-scheduler`, 'SKILL.md');
    const schedTxB = writeWorkerTranscript(wsB, '.sched-b.jsonl', 'res-scheduler', [
      { type: 'TOOL_CALL', tool_calls: [{ name: 'read_file', args: { Path: schedSkill } }] },
      { type: 'PLANNER_RESPONSE', content: 'SCHEDULE_STATUS: CLEANUP_DONE' },
    ]);
    const blockedNoState = runHook(
      STOP_HOOK,
      {
        conversationId: 't69-sched-nostate',
        transcriptPath: schedTxB,
        cwd: wsB,
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
        continuationActive: false,
      },
      { PLUGIN_DATA: sharedStateRoot }
    );
    assert.equal(blockedNoState.decision, 'continue');
    assert.match(blockedNoState.reason, /resource-state\.json/);
  } finally {
    fs.rmSync(wsA, { recursive: true, force: true });
    fs.rmSync(wsB, { recursive: true, force: true });
    fs.rmSync(sharedStateRoot, { recursive: true, force: true });
  }
});

test('T70. [Security · CSO-V12-04] paper-kit anti-boilerplate gate blocks bold/h4/Setext/compound Intro & Related Work headings and 4-backtick / inline-backtick fence escapes', () => {
  const tmp = makeTmpDir('eureka-t70-paperkit-hardened-');
  try {
    initProjectWorkspace({ cwd: tmp, mode: 'greenfield', topic: 'T1' });
    const pkDir = path.join(tmp, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pkDir, 'code'), { recursive: true });
    fs.mkdirSync(path.join(pkDir, 'results'), { recursive: true });
    fs.writeFileSync(path.join(pkDir, 'code', 'run.py'), 'print(1)\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'results', 'main.csv'), 'a,b\n1,2\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'MANIFEST.md'), '# Manifest\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'refs.bib'), '@article{k24, title={T}, year={2024}}\n', 'utf8');
    const draftPath = path.join(pkDir, 'method_and_experiments_draft.md');

    const baseBody = [
      '## 1. 方法描述',
      '核心形式化定义。',
      '## 2. 实验设置与核心结论',
      '- 支撑依据：主表；适用条件：偏斜负载；未决问题：多机扩展。',
    ].join('\n');

    // 1. Bold/italic/h4/compound/Setext boilerplate section titles MUST all be caught!
    const adversarialHeadings = [
      '## **1. Introduction**',
      '#### 1. Introduction and Motivation',
      '### __Related Work & Background__',
      '## 引言与研究动机',
      '## 相关工作综述',
      'Introduction\n============',
      'Related Work\n------------',
      'Use inline ```code``` span first\n## Related Work',
    ];
    for (const snippet of adversarialHeadings) {
      fs.writeFileSync(draftPath, `${snippet}\n\n${baseBody}\n`, 'utf8');
      const res = checkHumanDocs({ cwd: tmp, topic: 'T1', requirePaperKit: true });
      assert.equal(res.ok, false, `Expected adversarial boilerplate snippet to be blocked:\n${snippet}`);
      assert.ok(res.violations.some((v) => v.rule === 'FORBIDDEN_PAPER_KIT_SECTION'));
    }

    // 2. A 4-backtick outer fence containing an inner 3-backtick fence and `# Introduction` inside code MUST NOT prematurely close or false-positive,
    //    while a `## Related Work` AFTER the 4-backtick outer fence closes IS caught!
    fs.writeFileSync(
      draftPath,
      [
        '````markdown',
        '```text',
        '# Introduction inside nested code example',
        '```',
        'still inside 4-backtick block: ## Related Work',
        '````',
        '',
        baseBody,
      ].join('\n') + '\n',
      'utf8'
    );
    const validNestedFence = checkHumanDocs({ cwd: tmp, topic: 'T1', requirePaperKit: true });
    assert.equal(validNestedFence.ok, true, JSON.stringify(validNestedFence.violations));

    // Unclosed 4-backtick fence (only inner 3-backtick present) is caught as `UNCLOSED_CODE_BLOCK`!
    fs.writeFileSync(
      draftPath,
      ['````markdown', 'inner line', '```', baseBody].join('\n') + '\n',
      'utf8'
    );
    const unclosedFourTick = checkHumanDocs({ cwd: tmp, topic: 'T1', requirePaperKit: true });
    assert.equal(unclosedFourTick.ok, false);
    assert.ok(unclosedFourTick.violations.some((v) => v.rule === 'UNCLOSED_CODE_BLOCK'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
