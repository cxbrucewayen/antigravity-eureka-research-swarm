import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  extractPreBashCommand,
  normalizeAgentTypeToRole,
  normalizeExplicitRoleEnv,
} from '../plugin/hooks/lib-hook-adapter.mjs';
import {
  checkSwarmOwnership,
  inspectSwarmBoardLeaseState,
  isControllerRole,
  isSwarmClusterLeaseActive,
} from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  assertCoordinatorGovernanceAuthority,
  markDecisionTurnYielded,
  registerActiveCliWorkerLease,
  unregisterActiveCliWorkerLease,
} from '../plugin/hooks/lib-decision-gate.mjs';
import { markRetroTurnYielded } from '../plugin/hooks/lib-retro-curator.mjs';
import { capturePreTurnSnapshot, verifyAndRollbackPostTurn } from '../plugin/hooks/lib-worktree-guard.mjs';
import { initProjectWorkspace } from '../plugin/hooks/research-ledger-cli.mjs';
import {
  classifyForegroundBashCommand,
  evaluatePreBashGuard,
  splitShellSegments,
} from '../plugin/hooks/pre-tool-bash.mjs';
import { evaluateStopContract, isInterimDialogueTurn } from '../plugin/hooks/stop-gate.mjs';
import {
  buildCliInvocationArgs,
  drainReactorPendingTurns,
  handlePostMessage,
  handleSwarmAction,
  handleSwarmWait,
  isLiaisonMilestoneMessage,
  parseRunnerStdout,
  sanitizeStderrTail,
} from '../plugin/hooks/swarm-mcp-server.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8')).name;
const PRE_WRITE_HOOK = path.join(PLUGIN_DIR, 'hooks', 'pre-tool-write.mjs');
const PRE_BASH_HOOK = path.join(PLUGIN_DIR, 'hooks', 'pre-tool-bash.mjs');
const SWARM_MCP = path.join(PLUGIN_DIR, 'hooks', 'swarm-mcp-server.mjs');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const STEWARD_CLI = path.join(PLUGIN_DIR, 'hooks', 'resource-steward-cli.mjs');
const FORGE_CLI = path.join(PLUGIN_DIR, 'hooks', 'forge-agent-cli.mjs');
const IS_WIN = process.platform === 'win32';

const ENV_KEYS = [
  'SWARM_STATE_ROOT',
  'EUREKA_MOCK_RUNNERS_JSON',
  'PATH',
  'EUREKA_DISABLE_DETACHED_REACTOR',
  'EUREKA_SWARM_ROLE',
  'EUREKA_SWARM_WORKER_MODE',
  'EUREKA_SWARM_CWD',
  'EUREKA_SWARM_MAIN_ROOT',
  'EUREKA_SWARM_ACTIVE',
  'EUREKA_SWARM_MAX_WAVES',
  'T_TRACE_DIR',
];
const WORKER_ENV_KEYS = [
  'EUREKA_SWARM_ROLE',
  'EUREKA_SWARM_WORKER_MODE',
  'EUREKA_SWARM_CWD',
  'EUREKA_SWARM_MAIN_ROOT',
  'EUREKA_SWARM_ACTIVE',
  'EUREKA_SWARM_TURN_TOKEN',
  'EUREKA_SWARM_SESSION_ID',
  'EUREKA_SWARM_BOARD_DIR',
  'EUREKA_SWARM_RUNNER',
];

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}

async function withEnv(overrides, fn) {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of WORKER_ENV_KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined || v === null) delete process.env[k];
    else process.env[k] = String(v);
  }
  try {
    return await fn();
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function cleanHookEnv(stateDir, extra = {}) {
  const env = { ...process.env, PLUGIN_ROOT: PLUGIN_DIR, SWARM_STATE_ROOT: stateDir, ...extra };
  for (const k of WORKER_ENV_KEYS) if (!(k in extra)) delete env[k];
  return env;
}

function runNode(script, args, { input = '', env = process.env, cwd = undefined } = {}) {
  return spawnSync(process.execPath, [script, ...args], { input, env, cwd, encoding: 'utf8', windowsHide: true });
}

function readBoardMessages(ws) {
  const p = path.join(ws, `.${SLUG}`, 'board', 'messages.jsonl');
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function readRoster(ws) {
  return JSON.parse(fs.readFileSync(path.join(ws, `.${SLUG}`, 'board', 'roster.json'), 'utf8')).members;
}

function readTrace(traceDir, name) {
  const p = path.join(traceDir, name);
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

/** Installs a fake real-CLI binary (`codex` / `claude`) on PATH backed by a Node script. */
function installFakeCli(binDir, name, scriptBody) {
  fs.mkdirSync(binDir, { recursive: true });
  const script = path.join(binDir, `fake-${name}.mjs`);
  fs.writeFileSync(script, scriptBody, 'utf8');
  if (IS_WIN) {
    fs.writeFileSync(path.join(binDir, `${name}.cmd`), `@ECHO off\r\n"%~dp0\\fake-${name}.mjs" %*\r\n`, 'utf8');
  } else {
    fs.writeFileSync(path.join(binDir, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
  }
  return script;
}

const MOCK_PRELUDE = [
  "import * as fs from 'node:fs';",
  "import * as path from 'node:path';",
  "import { execFileSync } from 'node:child_process';",
  'const argv = process.argv.slice(2);',
  'const role = process.env.EUREKA_SWARM_ROLE;',
  'const cwd = process.env.EUREKA_SWARM_CWD || process.cwd();',
  'const resumeIdx = argv.indexOf("--resume");',
  'const resume = resumeIdx >= 0 ? argv[resumeIdx + 1] : null;',
  'const prompt = fs.readFileSync(0, "utf8");',
  'const traceDir = process.env.T_TRACE_DIR;',
  'const trace = (obj) => { if (traceDir) fs.appendFileSync(path.join(traceDir, `${role}.jsonl`), JSON.stringify(obj) + "\\n", "utf8"); };',
  'void execFileSync;',
].join('\n');

const FAKE_CODEX = [
  "import * as fs from 'node:fs';",
  "import * as path from 'node:path';",
  'const argv = process.argv.slice(2);',
  'fs.readFileSync(0, "utf8");',
  'fs.appendFileSync(path.join(process.env.T_TRACE_DIR, "codex-argv.jsonl"), JSON.stringify({ argv }) + "\\n", "utf8");',
  'if (argv.includes("-s") || argv.includes("--sandbox")) {',
  '  process.stderr.write("error: unexpected argument \'-s\' found\\n");',
  '  process.exit(2);',
  '}',
  'const isResume = argv[0] === "exec" && argv[1] === "resume";',
  'const thread = "thread-codex-777";',
  'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
  'out({ type: "thread.started", thread_id: thread });',
  'out({ type: "item.completed", item: { id: "i0", type: "reasoning", text: "NOISE-REASONING @res-reviewer" } });',
  'out({ type: "item.completed", item: { id: "i1", type: "command_execution", command: "ls", text: "NOISE-COMMAND" } });',
  'out({ type: "item.completed", item: { id: "i2", type: "agent_message", text: "stdout-agent-message-fallback" } });',
  'const finalText = isResume ? "@coordinator [done] LIT_STATUS: BLOCKED resumed-turn" : "@coordinator [done] LIT_STATUS: BLOCKED first-turn";',
  'const oIdx = argv.indexOf("-o");',
  'if (oIdx >= 0) fs.writeFileSync(argv[oIdx + 1], finalText + "\\n", "utf8");',
  'out({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });',
].join('\n');

const FAKE_CLAUDE = [
  "import * as fs from 'node:fs';",
  "import * as path from 'node:path';",
  'const argv = process.argv.slice(2);',
  'fs.readFileSync(0, "utf8");',
  'fs.appendFileSync(path.join(process.env.T_TRACE_DIR, "claude-argv.jsonl"), JSON.stringify({ argv, role: process.env.EUREKA_SWARM_ROLE }) + "\\n", "utf8");',
  'const resumed = argv.includes("--resume");',
  'process.stdout.write(JSON.stringify({ type: "result", session_id: "claude-sess-42", result: resumed ? "@coordinator [done] LIT_STATUS: BLOCKED resumed" : "@coordinator [done] LIT_STATUS: BLOCKED first" }));',
].join('\n');

// ============================================================================
// 1. Codex & Claude CLI Invocation Fix
// ============================================================================

test('T180. buildCliInvocationArgs: codex exec / exec resume drop -s sandbox, add --skip-git-repo-check + bypass + -o, claude adds --add-dir mainRoot/stateRoot, and codex JSONL parsing keeps only the final agent_message', () => {
  const last = path.join(os.tmpdir(), 'w-last.txt');
  const t1 = buildCliInvocationArgs('codex', 'gpt-5.4', '/proj', null, false, 'res-specialist', '/t.md', {
    lastMessageFilePath: last,
  });
  assert.deepEqual(t1, [
    'exec',
    '-C',
    '/proj',
    '--skip-git-repo-check',
    '--dangerously-bypass-approvals-and-sandbox',
    '--json',
    '-o',
    last,
    '-m',
    'gpt-5.4',
    '-',
  ]);
  const t2 = buildCliInvocationArgs('codex', 'gpt-5.4', '/proj', 'thread-abc', false, 'res-specialist', '/t.md', {
    lastMessageFilePath: last,
  });
  assert.deepEqual(t2, [
    'exec',
    'resume',
    '--skip-git-repo-check',
    '--dangerously-bypass-approvals-and-sandbox',
    '--json',
    '-o',
    last,
    '-m',
    'gpt-5.4',
    '--',
    'thread-abc',
    '-',
  ]);
  for (const forbidden of ['-s', '--sandbox', 'workspace-write', '-C']) {
    assert.equal(t2.includes(forbidden), false, `codex exec resume must not contain "${forbidden}"`);
  }
  assert.equal(t1.includes('-s') || t1.includes('workspace-write'), false);

  const mainRoot = path.join(os.tmpdir(), 'main-root');
  const stateDir = path.join(os.tmpdir(), 'state-root');
  const claudeArgs = buildCliInvocationArgs('claude', 'claude-sonnet-4-6', '/wt', 'sess-1', false, 'res-reviewer', '/t.md', {
    mainRoot,
    stateRootDir: stateDir,
  });
  assert.deepEqual(claudeArgs.slice(0, 5), ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'json']);
  const addDirs = claudeArgs.flatMap((a, i) => (a === '--add-dir' ? [claudeArgs[i + 1]] : []));
  assert.deepEqual(addDirs, [path.resolve(mainRoot), path.resolve(stateDir)]);
  assert.equal(claudeArgs[claudeArgs.indexOf('--resume') + 1], 'sess-1');
  assert.equal(claudeArgs[claudeArgs.indexOf('--model') + 1], 'claude-sonnet-4-6');

  // Mock runner argv contract stays 100% unchanged (no -o / --add-dir leakage)
  assert.deepEqual(buildCliInvocationArgs('codex', '', '/w', 'sess-9', true, 'res-lead', '/t.md', { lastMessageFilePath: last }), [
    '--role',
    'res-lead',
    '--cwd',
    '/w',
    '--task-file',
    '/t.md',
    '--resume',
    'sess-9',
  ]);
  assert.throws(() => buildCliInvocationArgs('codex', '--evil', '/w', null, false, 'x', '/t'), /INVALID_MODEL_ID/);
  assert.throws(() => buildCliInvocationArgs('codex', '', '/w', '--evil', false, 'x', '/t'), /INVALID_SESSION_ID/);

  const jsonl = [
    JSON.stringify({ type: 'thread.started', thread_id: 'th-1' }),
    JSON.stringify({ type: 'item.completed', item: { type: 'reasoning', text: 'thinking about @res-reviewer' } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', text: 'ls -la output' } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'interim draft' } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '@coordinator [done] final answer' } }),
    JSON.stringify({ type: 'turn.completed', usage: {} }),
  ].join('\n');
  assert.deepEqual(parseRunnerStdout('codex', jsonl), { sessionId: 'th-1', assistantText: '@coordinator [done] final answer' });
  assert.deepEqual(parseRunnerStdout('codex', JSON.stringify({ thread_id: 'codex-t1', text: 'legacy single text' })), {
    sessionId: 'codex-t1',
    assistantText: 'legacy single text',
  });
  assert.equal(parseRunnerStdout('codex', 'plain line 1\nplain line 2').assistantText, 'plain line 1\nplain line 2');
  assert.equal(parseRunnerStdout('codex', JSON.stringify({ thread_id: '--evil-flag' })).sessionId, null);
});

test('T181. Black-box fake `codex` binary: Turn 1 `exec` (no -s, --skip-git-repo-check, bypass, -o) and Turn 2 `exec resume -- <thread> -` relay the clean -o last message without JSONL noise', async () => {
  const tmp = makeTmpDir('eureka-t181-');
  const ws = path.join(tmp, 'ws-no-git');
  const binDir = path.join(tmp, 'bin dir');
  const traceDir = path.join(tmp, 'trace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  installFakeCli(binDir, 'codex', FAKE_CODEX);
  try {
    await withEnv(
      {
        SWARM_STATE_ROOT: path.join(tmp, 'state'),
        EUREKA_MOCK_RUNNERS_JSON: null,
        PATH: `${binDir}${path.delimiter}${path.dirname(process.execPath)}`,
        T_TRACE_DIR: traceDir,
      },
      async () => {
        const add = handleSwarmAction({
          cwd: ws,
          action: 'add',
          name: 'res-librarian',
          runner: 'codex',
          brief: 'Survey KV-cache compression',
          spawnReactorInProcess: true,
        });
        assert.equal(add.added[0].runner, 'codex');
        await drainReactorPendingTurns({ cwd: ws });

        const argvTrace1 = readTrace(traceDir, 'codex-argv.jsonl');
        assert.equal(argvTrace1.length, 1, 'Turn 1 must succeed on the first attempt (no -s crash)');
        const a1 = argvTrace1[0].argv;
        assert.deepEqual(a1.slice(0, 3), ['exec', '-C', path.resolve(ws)]);
        for (const flag of ['--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '--json', '-o']) {
          assert.ok(a1.includes(flag), `Turn 1 must include ${flag}`);
        }
        assert.equal(a1.at(-1), '-');
        const lastFile1 = a1[a1.indexOf('-o') + 1];
        assert.match(path.basename(lastFile1), /^res-librarian-w1-a0-\d+-\d+-last\.txt$/);
        assert.equal(fs.existsSync(lastFile1), false, '-o last-message file must be cleaned up after reading');

        let msgs = readBoardMessages(ws);
        assert.equal(msgs.length, 2);
        assert.equal(msgs[1].agent, 'res-librarian');
        assert.equal(msgs[1].text, '@coordinator [done] LIT_STATUS: BLOCKED first-turn');
        assert.doesNotMatch(msgs[1].text, /NOISE|stdout-agent-message/);
        assert.equal(readRoster(ws)['res-librarian'].cliSessionId, 'thread-codex-777');

        handlePostMessage({ cwd: ws, text: '@res-librarian also check 2025 preprints', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });
        const argvTrace2 = readTrace(traceDir, 'codex-argv.jsonl');
        assert.equal(argvTrace2.length, 2);
        const a2 = argvTrace2[1].argv;
        assert.deepEqual(a2.slice(0, 2), ['exec', 'resume']);
        assert.deepEqual(a2.slice(-3), ['--', 'thread-codex-777', '-']);
        for (const forbidden of ['-s', '--sandbox', 'workspace-write', '-C']) {
          assert.equal(a2.includes(forbidden), false, `Turn 2 must not include ${forbidden}`);
        }
        assert.ok(a2.includes('--skip-git-repo-check') && a2.includes('--dangerously-bypass-approvals-and-sandbox'));
        msgs = readBoardMessages(ws);
        assert.equal(msgs.at(-1).text, '@coordinator [done] LIT_STATUS: BLOCKED resumed-turn');
        const leftovers = fs
          .readdirSync(path.join(ws, `.${SLUG}`, 'board', 'tasks'))
          .filter((f) => f.endsWith('-last.txt'));
        assert.deepEqual(leftovers, []);
      }
    );
  } finally {
    rmrf(tmp);
  }
});

test('T182. Black-box fake `claude` binary: `claude -p` always passes --add-dir <mainRoot> --add-dir <stateRoot> (inherit + share worktree) and resumes via --resume', async () => {
  const tmp = makeTmpDir('eureka-t182-');
  const ws = path.join(tmp, 'ws');
  const binDir = path.join(tmp, 'bin');
  const traceDir = path.join(tmp, 'trace');
  const stateDir = path.join(tmp, 'state');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  installFakeCli(binDir, 'claude', FAKE_CLAUDE);
  try {
    await withEnv(
      {
        SWARM_STATE_ROOT: stateDir,
        EUREKA_MOCK_RUNNERS_JSON: null,
        PATH: `${binDir}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ''}`,
        T_TRACE_DIR: traceDir,
      },
      async () => {
        handleSwarmAction({ cwd: ws, action: 'add', name: 'res-librarian', runner: 'claude', brief: 'Survey', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });
        handlePostMessage({ cwd: ws, text: '@res-librarian follow-up wave', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });

        const shareAdd = handleSwarmAction({
          cwd: ws,
          action: 'add',
          name: 'res-librarian-2',
          runner: 'claude',
          workspace: 'share',
          brief: 'Survey in an isolated worktree',
          spawnReactorInProcess: true,
        });
        await drainReactorPendingTurns({ cwd: ws });
        assert.notEqual(path.resolve(shareAdd.added[0].cwd), path.resolve(ws));

        const calls = readTrace(traceDir, 'claude-argv.jsonl');
        assert.equal(calls.length, 3);
        for (const call of calls) {
          const addDirs = call.argv.flatMap((a, i) => (a === '--add-dir' ? [call.argv[i + 1]] : []));
          assert.deepEqual(addDirs, [path.resolve(ws), path.resolve(stateDir)], `${call.role} must get --add-dir main + state`);
          assert.equal(call.argv[0], '-p');
        }
        assert.equal(calls[0].argv.includes('--resume'), false);
        assert.equal(calls[1].argv[calls[1].argv.indexOf('--resume') + 1], 'claude-sess-42');
        assert.equal(calls[2].role, 'res-librarian-2');
        assert.equal(readBoardMessages(ws).some((m) => m.text === '@coordinator [done] LIT_STATUS: BLOCKED resumed'), true);
      }
    );
  } finally {
    rmrf(tmp);
  }
});

test('T183. Explicit subprocess error surfacing: non-zero CLI exit without a board post appends sanitized [WORKER_TURN_ERROR] to @coordinator, or to @res-controller once the cluster controller exists', async () => {
  const tmp = makeTmpDir('eureka-t183-');
  const ws = path.join(tmp, 'ws');
  const traceDir = path.join(tmp, 'trace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  const crashScript = path.join(tmp, 'crash.mjs');
  fs.writeFileSync(
    crashScript,
    [
      "import * as fs from 'node:fs';",
      'fs.readFileSync(0, "utf8");',
      'process.stderr.write("fatal: upstream overloaded @res-reviewer token=abcdef0123456789 sk-ABCDEFGHIJKLMNOPQR\\n");',
      'process.exit(3);',
    ].join('\n'),
    'utf8'
  );
  const ctrlScript = path.join(tmp, 'ctrl.mjs');
  fs.writeFileSync(
    ctrlScript,
    [
      MOCK_PRELUDE,
      'trace({ resume, sawError: prompt.includes("[WORKER_TURN_ERROR]") });',
      'const text = prompt.includes("[WORKER_TURN_ERROR]")',
      '  ? "@user-liaison [escalate] CONTROLLER_STATUS: ESCALATED librarian runner keeps crashing"',
      '  : "@user-liaison CONTROLLER_STATUS: DISPATCHED standing by";',
      'console.log(JSON.stringify({ session_id: "sess-ctrl-183", result: text }));',
    ].join('\n'),
    'utf8'
  );
  try {
    await withEnv(
      {
        SWARM_STATE_ROOT: path.join(tmp, 'state'),
        EUREKA_MOCK_RUNNERS_JSON: JSON.stringify({ gemini: crashScript, claude: ctrlScript }),
        T_TRACE_DIR: traceDir,
      },
      async () => {
        handleSwarmAction({ cwd: ws, action: 'add', name: 'res-librarian', runner: 'gemini', brief: 'Survey', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });
        let msgs = readBoardMessages(ws);
        const err1 = msgs.at(-1);
        assert.equal(err1.agent, 'res-librarian');
        assert.match(err1.text, /^@coordinator \[WORKER_TURN_ERROR\]/);
        assert.match(err1.text, /exited with code 3/);
        assert.doesNotMatch(err1.text, /@res-reviewer|sk-ABCDEF|abcdef0123456789/);
        assert.deepEqual(err1.mentions, ['coordinator'], 'Sanitized stderr must never smuggle @mention wakeups');
        assert.equal(isLiaisonMilestoneMessage(err1), true);

        const disp = handleSwarmAction({ cwd: ws, action: 'dispatch', message: 'Start the survey', runner: 'claude', spawnReactorInProcess: true });
        assert.equal(disp.controllerSpawned, true);
        await drainReactorPendingTurns({ cwd: ws });
        handlePostMessage({ cwd: ws, text: '@res-librarian retry the survey', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });

        msgs = readBoardMessages(ws);
        const err2 = [...msgs].reverse().find((m) => /\[WORKER_TURN_ERROR\]/.test(m.text));
        assert.match(err2.text, /^@res-controller \[WORKER_TURN_ERROR\]/);
        assert.ok(err2.seq > err1.seq);
        const escal = msgs.find((m) => m.agent === 'res-controller' && /\[escalate\]/.test(m.text));
        assert.ok(escal && escal.seq > err2.seq, '@res-controller must wake on the surfaced error and escalate');
        assert.ok(readTrace(traceDir, 'res-controller.jsonl').some((t) => t.sawError && t.resume === 'sess-ctrl-183'));
      }
    );
    assert.equal(sanitizeStderrTail('x'.repeat(500)).length, 200);
    assert.equal(sanitizeStderrTail('ping @all now'), 'ping (at)all now');
  } finally {
    rmrf(tmp);
  }
});

// ============================================================================
// 2. Smart Triage & Dynamic Swarm-Lease Guard
// ============================================================================

function preWriteHook(host, payload, stateDir) {
  const r = runNode(PRE_WRITE_HOOK, ['--host', host], { input: JSON.stringify(payload), env: cleanHookEnv(stateDir) });
  const out = r.stdout.trim();
  return { status: r.status, out, denied: /"permissionDecision":"deny"|"decision":"deny"/.test(out) };
}

test('T184. Dynamic Swarm-Lease write guard: foreground writes work/** freely before dispatch, are blocked (SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER) across claude & codex payloads once dispatch activates the lease, and handover restores direct edits', async () => {
  const tmp = makeTmpDir('eureka-t184-');
  const bare = makeTmpDir('eureka-t184-bare-');
  const stateDir = path.join(tmp, 'state');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', autoApproveKickoff: true });
      const fg = (rel) => checkSwarmOwnership({ filePath: rel, cwd: tmp, toolName: 'write_file' });
      const claudeWrite = (rel) => ({
        hook_event_name: 'PreToolUse',
        tool_name: 'Write',
        tool_input: { file_path: path.join(tmp, rel), content: 'x' },
        cwd: tmp,
        session_id: 'fg-claude-1',
      });
      const codexPatch = (rel) => ({
        hook_event_name: 'PreToolUse',
        tool_name: 'apply_patch',
        turn_id: 'turn-1',
        tool_input: { command: `*** Begin Patch\n*** Add File: ${rel}\n+hello\n*** End Patch\n` },
        cwd: tmp,
        session_id: 'fg-codex-1',
      });

      // (a) Before dispatch: zero-friction small tasks
      assert.equal(isSwarmClusterLeaseActive(tmp), false);
      assert.equal(fg('work/topics/T1/TOPIC.md').allowed, true);
      assert.equal(fg('work/experiments/T1/quick.py').allowed, true);
      assert.equal(preWriteHook('claude', claudeWrite('work/plan/notes.md'), stateDir).denied, false);
      assert.equal(preWriteHook('codex', codexPatch('work/plan/notes2.md'), stateDir).denied, false);

      // (b) dispatch activates the lease (Mode B: no CLI installed -> subagent controller dispatch)
      const disp = handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'Study KV-cache compression', title: 'KV cache' });
      assert.equal(disp.ok, true);
      assert.equal(disp.clusterLeaseActive, true);
      assert.equal(disp.controller, 'res-controller');
      assert.equal(disp.executionMode, 'subagent');
      assert.equal(disp.subagentDispatch[0].worker, 'res-controller');
      assert.equal(isSwarmClusterLeaseActive(tmp), true);
      const meta = JSON.parse(fs.readFileSync(path.join(tmp, `.${SLUG}`, 'board', 'meta.json'), 'utf8'));
      assert.equal(meta.clusterLeaseActive, true);
      assert.equal(meta.clusterController, 'res-controller');
      assert.equal(meta.title, 'KV cache');
      assert.ok(meta.leaseUpdatedAt);
      const dispMsg = readBoardMessages(tmp).at(-1);
      assert.equal(dispMsg.agent, 'user-liaison');
      assert.match(dispMsg.text, /^@res-controller \[liaison-dispatch\] Study KV-cache compression/);

      for (const rel of ['work/PORTFOLIO.md', 'work/plan/x.md', 'work/experiments/T1/r01/run.py', 'work/literature/a.md']) {
        const res = fg(rel);
        assert.equal(res.allowed, false, `foreground write to ${rel} must be leased`);
        assert.equal(res.code, 'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER');
        assert.match(res.reason, /swarm\(\{ action: "talk" \| "dispatch" \}\)/);
      }
      assert.equal(fg('README.md').allowed, true, 'files outside work/** stay editable');
      assert.equal(fg('notes/todo.md').allowed, true);
      const hookClaude = preWriteHook('claude', claudeWrite('work/plan/notes.md'), stateDir);
      assert.equal(hookClaude.denied, true);
      assert.match(hookClaude.out, /SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER/);
      const hookCodex = preWriteHook('codex', codexPatch('work/plan/notes3.md'), stateDir);
      assert.equal(hookCodex.denied, true);
      assert.match(hookCodex.out, /SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER/);
      assert.equal(preWriteHook('claude', claudeWrite('README.md'), stateDir).denied, false);

      // Authenticated workers are governed by their own ownership rules, never by the foreground lease
      assert.equal(
        checkSwarmOwnership({ filePath: 'work/experiments/T1/r01/run.py', cwd: tmp, explicitRole: 'res-specialist' }).allowed,
        true
      );
      assert.equal(checkSwarmOwnership({ filePath: 'work/PORTFOLIO.md', cwd: tmp, explicitRole: 'res-controller' }).allowed, true);

      // (c) handover -> direct edits restored; handover active:true -> leased again
      const ho = handleSwarmAction({ cwd: tmp, action: 'handover', note: 'user asked for a direct one-line fix' });
      assert.deepEqual([ho.clusterLeaseActive, ho.directEditAllowed], [false, true]);
      assert.equal(fg('work/PORTFOLIO.md').allowed, true);
      assert.equal(preWriteHook('claude', claudeWrite('work/plan/notes.md'), stateDir).denied, false);
      assert.equal(handleSwarmAction({ cwd: tmp, action: 'handover', active: true }).clusterLeaseActive, true);
      assert.equal(fg('work/PORTFOLIO.md').code, 'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER');

      // (d) Lease also guards pre-project-init folders (fast-path branch), subdirectory cwd, and empty-patch fail-closed
      handleSwarmAction({ cwd: bare, action: 'dispatch', message: 'Brainstorm topics' });
      assert.equal(
        checkSwarmOwnership({ filePath: 'work/ideas.md', cwd: bare }).code,
        'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER'
      );
      fs.mkdirSync(path.join(bare, 'work'), { recursive: true });
      assert.equal(
        checkSwarmOwnership({ filePath: 'ideas.md', cwd: path.join(bare, 'work') }).code,
        'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER'
      );
      assert.equal(
        preWriteHook('codex', { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: {}, cwd: bare }, stateDir).denied,
        true,
        'pre-tool-write.mjs must fail closed on empty patch payload while clusterLeaseActive is true'
      );
      assert.equal(checkSwarmOwnership({ filePath: 'scratch.md', cwd: bare }).allowed, true);
    });
  } finally {
    rmrf(tmp);
    rmrf(bare);
  }
});

test('T185. NEW pre-tool-bash.mjs: foreground bash runs freely without a lease; with an active lease experiments / work redirects / worker-only CLIs are blocked (claude, codex, antigravity) while read-only & governance commands, workers and handover stay allowed', async () => {
  const tmp = makeTmpDir('eureka-t185-');
  const stateDir = path.join(tmp, 'state');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', autoApproveKickoff: true });
      const claudeBash = (command, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: tmp, ...extra });
      const codexBash = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', turn_id: 't-1', tool_input: { command }, cwd: tmp });
      const guard = (payload, env = {}) => evaluatePreBashGuard(payload, { env });

      const blocked = [
        'python work/experiments/train.py --epochs 1',
        'python3 -u ./work/framework/run.py',
        'echo hi > work/PORTFOLIO.md',
        'cat a.txt >>work/plan/log.md',
        'cd work/experiments && python run.py',
        'rm -rf work/baselines',
        'Set-Content -Path work/plan/x.md -Value hi',
        `python "${path.join(tmp, 'work', 'x.py')}"`,
        `node "${LEDGER_CLI}" evolution propose --cwd .`,
        `node "${LEDGER_CLI}" memory record-round --cwd . --topic T1`,
        `node "${STEWARD_CLI}" run-managed --cwd . -- python x.py`,
        `node "${FORGE_CLI}" forge --name ext-viz`,
        'pytest work/tests -q',
      ];
      const allowed = [
        'cat work/PORTFOLIO.md',
        'ls work',
        'git status',
        'git diff -- work/',
        'nvidia-smi',
        'echo done > notes/log.txt',
        `node "${LEDGER_CLI}" kickoff status --cwd "${tmp}" --json`,
        `node "${LEDGER_CLI}" kickoff approve --cwd "${tmp}" --json`,
        `node "${LEDGER_CLI}" decision approve --cwd . --choice A`,
        `node "${LEDGER_CLI}" retro apply --cwd .`,
        `node "${LEDGER_CLI}" doc check --cwd .`,
        `node "${LEDGER_CLI}" layout-check --cwd .`,
        `node "${STEWARD_CLI}" probe --json`,
        `node "${SWARM_MCP}" talk --cwd . --message "please revise work/PORTFOLIO.md > keep it short; rm work/old"`,
      ];

      // (a) No lease: everything allowed for small foreground tasks
      for (const cmd of blocked) assert.equal(guard(claudeBash(cmd)).allowed, true, `pre-lease must allow: ${cmd}`);

      handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'Run the KV-cache study' });
      for (const cmd of blocked) {
        for (const payload of [claudeBash(cmd), codexBash(cmd)]) {
          const res = guard(payload);
          assert.equal(res.allowed, false, `lease must block: ${cmd}`);
          assert.equal(res.code, 'SWARM_CLUSTER_ACTIVE_BASH_DELEGATE_REQUIRED');
        }
      }
      for (const cmd of allowed) {
        assert.equal(guard(claudeBash(cmd)).allowed, true, `lease must still allow: ${cmd}`);
        assert.equal(guard(codexBash(cmd)).allowed, true, `lease must still allow (codex): ${cmd}`);
      }
      // Codex array-form command + Antigravity run_command payload
      assert.equal(guard(codexBash(['bash', '-lc', 'python work/x.py'])).allowed, false);
      assert.equal(
        guard({ toolCall: { name: 'run_command', args: { CommandLine: 'python work/experiments/a.py', Cwd: tmp } }, conversationId: 'c-1', cwd: tmp }).allowed,
        false
      );
      // Write tools (e.g. codex apply_patch, whose tool_input.command is a patch body) are not shell commands
      assert.equal(extractPreBashCommand({ tool_name: 'apply_patch', tool_input: { command: '*** Add File: work/x' } }), '');
      assert.equal(guard({ tool_name: 'apply_patch', tool_input: { command: 'echo > work/x' }, cwd: tmp }).skipped, true);

      // Background workers are never subject to the foreground lease
      assert.equal(guard(claudeBash('python work/x.py'), { EUREKA_SWARM_WORKER_MODE: 'cli' }).allowed, true);
      assert.equal(guard(claudeBash('python work/x.py'), { EUREKA_SWARM_ROLE: 'res-specialist' }).allowed, true);
      assert.equal(guard(claudeBash('python work/x.py', { agent_type: `${SLUG}-specialist` })).allowed, true);
      assert.equal(guard(claudeBash('python work/x.py'), { EUREKA_SWARM_ROLE: 'coordinator' }).allowed, false);

      // CLI stdin entrypoint across host dialects
      const hookEnv = cleanHookEnv(stateDir);
      const denyClaude = runNode(PRE_BASH_HOOK, ['--host', 'claude'], { input: JSON.stringify(claudeBash('python work/train.py')), env: hookEnv });
      assert.equal(denyClaude.status, 0);
      const parsed = JSON.parse(denyClaude.stdout);
      assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
      assert.match(parsed.hookSpecificOutput.permissionDecisionReason, /SWARM_CLUSTER_ACTIVE_BASH_DELEGATE_REQUIRED/);
      const denyCodex = runNode(PRE_BASH_HOOK, ['--host', 'codex'], { input: JSON.stringify(codexBash('echo x > work/a.md')), env: hookEnv });
      assert.match(denyCodex.stdout, /"permissionDecision":"deny"/);
      const allowClaude = runNode(PRE_BASH_HOOK, ['--host', 'claude'], { input: JSON.stringify(claudeBash('git status')), env: hookEnv });
      assert.equal(allowClaude.status, 0);
      assert.equal(allowClaude.stdout.trim(), '');
      const denyAgy = runNode(PRE_BASH_HOOK, ['--host', 'antigravity'], {
        input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'python work/a.py' } }, conversationId: 'c', cwd: tmp }),
        env: hookEnv,
      });
      assert.match(denyAgy.stdout, /"decision":"deny"/);

      // handover restores foreground experiments
      handleSwarmAction({ cwd: tmp, action: 'handover' });
      assert.equal(guard(claudeBash('python work/experiments/train.py')).allowed, true);

      // Classifier unit checks (absolute plugin paths containing a "work" segment are not misclassified)
      const fakeRoot = path.join(tmp, 'proj');
      assert.equal(
        classifyForegroundBashCommand(`node "${path.join(tmp, 'work', 'plugins', 'x.mjs')}" status`, { cwd: fakeRoot, workRoot: path.join(fakeRoot, 'work') }),
        null
      );
      assert.deepEqual(splitShellSegments('a && b; c | d 2>&1'), ['a', 'b', 'c', 'd 2>&1']);
    });
  } finally {
    rmrf(tmp);
  }
});

test('T186. @res-controller identity & sovereignty: registered across hook adapters, may edit only PORTFOLIO / plan / TOPIC / control plane, and is denied methods, experiments, baselines, framework, deliverables, reviews, repro-reports, literature and project.json', async () => {
  const tmp = makeTmpDir('eureka-t186-');
  try {
    await withEnv({ SWARM_STATE_ROOT: path.join(tmp, 'state'), EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      assert.equal(normalizeAgentTypeToRole(`${SLUG}-controller`).role, 'res-controller');
      assert.equal(normalizeAgentTypeToRole('res-controller').role, 'res-controller');
      assert.equal(normalizeAgentTypeToRole('controller').role, null, 'bare alias without plugin namespace stays foreign');
      assert.equal(normalizeExplicitRoleEnv('controller').role, 'res-controller');
      assert.equal(isControllerRole('res-controller'), true);
      assert.equal(isControllerRole('res-lead'), false);

      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', autoApproveKickoff: true });
      const asCtrl = (rel) => checkSwarmOwnership({ filePath: rel, cwd: tmp, explicitRole: 'res-controller', toolName: 'write_file' });
      for (const rel of ['work/PORTFOLIO.md', 'work/plan/roadmap.md', 'work/topics/T1/TOPIC.md', `.${SLUG}/memory/controller-notes.json`]) {
        assert.equal(asCtrl(rel).allowed, true, `@res-controller may write ${rel}`);
      }
      for (const rel of [
        'work/topics/T1/methods/r01/b1/model.py',
        'work/experiments/T1/r01/raw/b1/metrics.json',
        'work/baselines/llama/run.sh',
        'work/framework/evaluator/eval.py',
        'work/deliverables/paper.md',
        'work/drafts/intro.md',
        'work/reviews/r01-review.md',
        'work/repro-reports/r01.md',
        'work/literature/survey.md',
        `.${SLUG}/project.json`,
        `.${SLUG}/board/messages.jsonl`,
        `.${SLUG}/memory/retro-history.jsonl`,
      ]) {
        assert.equal(asCtrl(rel).allowed, false, `@res-controller must be denied ${rel}`);
      }
      assert.match(asCtrl('work/experiments/T1/r01/x.py').reason, /Zero-Trust Controller Guard/);
    });
  } finally {
    rmrf(tmp);
  }
});

// ============================================================================
// 3. Outer-Loop Multi-Turn Dialogue (@user-liaison <-> @res-controller)
// ============================================================================

test('T187. Outer loop: 3-turn swarm talk (dispatch topic -> [clarify] -> refined constraints via --resume -> PORTFOLIO + KICKOFF_READY), while @res-controller stays blocked from kickoff/decision/retro self-approval', async () => {
  const tmp = makeTmpDir('eureka-t187-');
  const ws = path.join(tmp, 'ws');
  const traceDir = path.join(tmp, 'trace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  const mock = path.join(tmp, 'mock-ctrl.mjs');
  fs.writeFileSync(
    mock,
    [
      MOCK_PRELUDE,
      'trace({ resume, turn3: prompt.includes("TURN3-GO"), turn2: prompt.includes("TURN2-REFINE") });',
      'let text;',
      'if (prompt.includes("TURN3-GO")) {',
      '  const p = path.join(cwd, "work", "PORTFOLIO.md");',
      '  fs.mkdirSync(path.dirname(p), { recursive: true });',
      '  fs.writeFileSync(p, "# 开题调研简报（PORTFOLIO）\\n## 1. 候选课题\\n- T1：单卡 48 小时内的 KV 缓存压缩。\\n", "utf8");',
      '  text = "@user-liaison CONTROLLER_STATUS: AWAITING_USER KICKOFF_READY work/PORTFOLIO.md is ready for your approval.";',
      '} else if (prompt.includes("TURN2-REFINE")) {',
      '  text = "@user-liaison [discuss] Noted: single GPU and 48h budget; I will narrow T1 accordingly. Say go to draft the kickoff brief.";',
      '} else {',
      '  text = "@user-liaison [clarify] Which GPU budget and target venue should constrain the topic portfolio?";',
      '}',
      'console.log(JSON.stringify({ session_id: "sess-ctrl-187", result: text }));',
    ].join('\n'),
    'utf8'
  );
  try {
    await withEnv(
      { SWARM_STATE_ROOT: path.join(tmp, 'state'), EUREKA_MOCK_RUNNERS_JSON: JSON.stringify({ claude: mock }), T_TRACE_DIR: traceDir },
      async () => {
        initProjectWorkspace({ cwd: ws, mode: 'greenfield', requireKickoff: true });

        const r1 = await handleSwarmAction({ cwd: ws, action: 'talk', message: 'TURN1 Topic: KV-cache compression for long-context LLMs', timeout_sec: 10 });
        assert.equal(r1.ok, true);
        assert.equal(r1.action, 'talk');
        assert.equal(r1.woke, true);
        assert.equal(r1.controllerSpawned, true);
        assert.equal(r1.clusterLeaseActive, true);
        assert.equal(r1.messages.length, 1);
        assert.equal(r1.messages[0].agent, 'res-controller');
        assert.match(r1.messages[0].text, /\[clarify\]/);
        assert.equal(r1.kickoffReady, undefined);
        assert.equal(isSwarmClusterLeaseActive(ws), true);

        const r2 = await handleSwarmAction({ cwd: ws, action: 'talk', message: 'TURN2-REFINE Constraint: one A100, 48h total, target NeurIPS.', timeout_sec: 10 });
        assert.equal(r2.messages.length, 1);
        assert.match(r2.messages[0].text, /\[discuss\] Noted: single GPU/);
        assert.equal(r2.controllerSpawned, false);

        const r3 = await handleSwarmAction({ cwd: ws, action: 'talk', message: 'TURN3-GO go ahead and draft the kickoff brief', timeout_sec: 10 });
        assert.equal(r3.kickoffReady, true);
        assert.equal(r3.portfolioPath, 'work/PORTFOLIO.md');
        assert.match(r3.portfolio, /KV 缓存压缩/);
        assert.match(r3.messages.at(-1).text, /KICKOFF_READY/);

        const trace = readTrace(traceDir, 'res-controller.jsonl');
        assert.equal(trace.length, 3);
        assert.equal(trace[0].resume, null);
        assert.equal(trace[1].resume, 'sess-ctrl-187', 'Turn 2 must --resume the controller session');
        assert.equal(trace[2].resume, 'sess-ctrl-187', 'Turn 3 must --resume the controller session');
        const roster = readRoster(ws);
        assert.equal(roster['res-controller'].workspace, 'inherit');
        assert.equal(roster['res-controller'].addedBy, 'user-liaison');
        assert.equal(roster['res-controller'].cliSessionId, 'sess-ctrl-187');
        const liaisonPosts = readBoardMessages(ws).filter((m) => m.agent === 'user-liaison');
        assert.equal(liaisonPosts.filter((m) => /\[liaison-talk\]/.test(m.text)).length, 3);

        // Sovereignty: @res-controller can never self-approve user governance gates
        const ctrlEnv = { ...process.env, EUREKA_SWARM_ROLE: 'res-controller' };
        for (const args of [
          ['kickoff', 'approve', '--cwd', ws, '--json'],
          ['decision', 'approve', '--cwd', ws, '--choice', 'A', '--json'],
          ['retro', 'apply', '--cwd', ws, '--json'],
        ]) {
          const r = runNode(LEDGER_CLI, args, { env: ctrlEnv });
          assert.equal(r.status, 2, `${args.slice(0, 2).join(' ')} must fail for @res-controller`);
          assert.equal(JSON.parse(r.stdout).code, 'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL');
        }
        const cliWorkerEnv = { ...process.env, EUREKA_SWARM_WORKER_MODE: 'cli', EUREKA_SWARM_ROLE: 'res-controller' };
        const rk = runNode(LEDGER_CLI, ['kickoff', 'approve', '--cwd', ws, '--json'], { env: cliWorkerEnv });
        assert.equal(JSON.parse(rk.stdout).code, 'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL');
        assert.throws(
          () => withEnvSync({ EUREKA_SWARM_WORKER_MODE: 'cli', EUREKA_SWARM_ROLE: 'res-controller' }, () => handleSwarmAction({ cwd: ws, action: 'handover' })),
          /FORBIDDEN_SWARM_ACTION/
        );
      }
    );
  } finally {
    rmrf(tmp);
  }
});

function withEnvSync(overrides, fn) {
  const saved = {};
  for (const k of Object.keys(overrides)) saved[k] = process.env[k];
  Object.assign(process.env, overrides);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

// ============================================================================
// 4. Inner-Loop Multi-Turn Dialogue & Anti-Chatter Breaker
// ============================================================================

test('T188. Inner loop: @res-librarian [ask] passes stop-gate without artifacts, @res-controller [discuss] via --resume, librarian delivers file + [done] LIT_STATUS, and milestone-only swarm_wait surfaces only the controller milestone to @user-liaison', async () => {
  const tmp = makeTmpDir('eureka-t188-');
  const ws = path.join(tmp, 'ws');
  const traceDir = path.join(tmp, 'trace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  const mock = path.join(tmp, 'mock-inner.mjs');
  fs.writeFileSync(
    mock,
    [
      MOCK_PRELUDE,
      `const SWARM_MCP = ${JSON.stringify(SWARM_MCP)};`,
      'trace({ resume, prompt: prompt.slice(-600) });',
      'if (role === "res-controller") {',
      '  let text;',
      '  if (prompt.includes("LIT_STATUS: READY")) {',
      '    text = "@user-liaison [done] CONTROLLER_STATUS: COMPLETED literature milestone ready at work/literature/survey.md";',
      '  } else if (prompt.includes("SCOPE-QUESTION")) {',
      '    text = "@res-librarian [discuss] Yes, include 2025 arXiv preprints; deliver the survey now.";',
      '  } else {',
      '    execFileSync(process.execPath, [SWARM_MCP, "add", "--cwd", cwd, "--name", "res-librarian", "--runner", "gemini", "--brief", "Survey training-free diffusion caching; coordinate scope with @res-controller."], { env: process.env, stdio: "ignore" });',
      '    text = "@res-librarian [discuss] Focus on training-free caching for DiT models.";',
      '  }',
      '  console.log(JSON.stringify({ session_id: "sess-ctrl-188", result: text }));',
      '} else if (role === "res-librarian") {',
      '  if (prompt.includes("deliver the survey now")) {',
      '    const p = path.join(cwd, "work", "literature", "survey.md");',
      '    fs.mkdirSync(path.dirname(p), { recursive: true });',
      '    fs.writeFileSync(p, "# Survey\\n- DeepCache (2024)\\n- FORA (2025 preprint)\\n", "utf8");',
      '    console.log(JSON.stringify({ session_id: "sess-lib-188", response: "@res-controller [done] LIT_STATUS: READY survey at work/literature/survey.md" }));',
      '  } else {',
      '    console.log(JSON.stringify({ session_id: "sess-lib-188", response: "@res-controller [ask] SCOPE-QUESTION: include 2025 arXiv preprints before I write the survey." }));',
      '  }',
      '}',
    ].join('\n'),
    'utf8'
  );
  try {
    await withEnv(
      {
        SWARM_STATE_ROOT: path.join(tmp, 'state'),
        EUREKA_MOCK_RUNNERS_JSON: JSON.stringify({ claude: mock, gemini: mock }),
        T_TRACE_DIR: traceDir,
      },
      async () => {
        const r = await handleSwarmAction({
          cwd: ws,
          action: 'talk',
          message: 'DISPATCH-SURVEY survey training-free diffusion caching',
          runner: 'claude',
          timeout_sec: 15,
        });
        await drainReactorPendingTurns({ cwd: ws });
        assert.equal(r.woke, true);
        assert.equal(r.milestoneOnly, true);
        assert.equal(r.messages.length, 1, 'liaison sees only the controller milestone');
        assert.equal(r.messages[0].agent, 'res-controller');
        assert.match(r.messages[0].text, /^@user-liaison \[done\] CONTROLLER_STATUS: COMPLETED/);
        assert.ok(r.internalMessageCount >= 4, `inner chatter filtered (${r.internalMessageCount})`);

        const msgs = readBoardMessages(ws);
        const ask = msgs.find((m) => m.agent === 'res-librarian' && /\[ask\] SCOPE-QUESTION/.test(m.text));
        assert.ok(ask, 'interim [ask] turn must be accepted by stop-gate and relayed');
        const discuss = msgs.find((m) => m.agent === 'res-controller' && /\[discuss\] Yes, include 2025/.test(m.text));
        const done = msgs.find((m) => m.agent === 'res-librarian' && /\[done\] LIT_STATUS: READY/.test(m.text));
        const milestone = msgs.find((m) => m.agent === 'res-controller' && /CONTROLLER_STATUS: COMPLETED/.test(m.text));
        assert.ok(ask.seq < discuss.seq && discuss.seq < done.seq && done.seq < milestone.seq);
        assert.equal(fs.existsSync(path.join(ws, 'work', 'literature', 'survey.md')), true);
        assert.equal(msgs.some((m) => /WORKER_TURN_ERROR|DELIVERY_CONTRACT_UNMET/.test(m.text)), false);

        const ctrlTrace = readTrace(traceDir, 'res-controller.jsonl');
        const libTrace = readTrace(traceDir, 'res-librarian.jsonl');
        assert.equal(ctrlTrace.length, 3);
        assert.deepEqual(ctrlTrace.map((t) => t.resume), [null, 'sess-ctrl-188', 'sess-ctrl-188']);
        assert.equal(libTrace.length, 2, 'librarian [ask] turn must not be retried by the stop gate');
        assert.deepEqual(libTrace.map((t) => t.resume), [null, 'sess-lib-188']);
        assert.equal(readRoster(ws)['res-librarian'].addedBy, 'res-controller');

        const replay = await handleSwarmWait({ cwd: ws, since: r.sentSeq, as: 'user-liaison', timeout_sec: 1 });
        assert.equal(replay.messages.length, 1);
        const full = await handleSwarmWait({ cwd: ws, since: r.sentSeq, mentions_only: false, timeout_sec: 1 });
        assert.ok(full.messages.length >= 5);
      }
    );
  } finally {
    rmrf(tmp);
  }
});

test('T189. Anti-chatter circuit breaker: 5 pure-dialogue waves inject [CONVERGENCE_NUDGE] into @res-controller, 8 waves post @user-liaison [CONVERGENCE_REQUIRED] and pause the reactor until liaison input', async () => {
  const tmp = makeTmpDir('eureka-t189-');
  const ws = path.join(tmp, 'ws');
  const traceDir = path.join(tmp, 'trace');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(traceDir, { recursive: true });
  const mock = path.join(tmp, 'mock-chatter.mjs');
  fs.writeFileSync(
    mock,
    [
      MOCK_PRELUDE,
      'trace({ resume, nudged: prompt.includes("[CONVERGENCE_NUDGE]") });',
      'if (role === "res-controller") {',
      '  console.log(JSON.stringify({ session_id: "sess-chat-c", result: "@res-librarian [discuss] PINGPONG keep refining the scope" }));',
      '} else {',
      '  console.log(JSON.stringify({ session_id: "sess-chat-l", response: "@res-controller [discuss] PINGPONG more scope thoughts" }));',
      '}',
    ].join('\n'),
    'utf8'
  );
  try {
    await withEnv(
      {
        SWARM_STATE_ROOT: path.join(tmp, 'state'),
        EUREKA_MOCK_RUNNERS_JSON: JSON.stringify({ claude: mock, gemini: mock }),
        T_TRACE_DIR: traceDir,
      },
      async () => {
        withEnvSync({ EUREKA_SWARM_WORKER_MODE: 'cli' }, () =>
          handleSwarmAction({
            cwd: ws,
            action: 'add',
            name: 'res-librarian',
            runner: 'gemini',
            callerRole: 'res-controller',
            brief: 'Discuss the survey scope with @res-controller',
          })
        );
        handleSwarmAction({ cwd: ws, action: 'dispatch', message: 'CHATTER-START', runner: 'claude', spawnReactorInProcess: true });
        await drainReactorPendingTurns({ cwd: ws });

        const msgs = readBoardMessages(ws);
        const breaker = msgs.filter((m) => /\[CONVERGENCE_REQUIRED\]/.test(m.text));
        assert.equal(breaker.length, 1);
        assert.equal(breaker[0].agent, 'swarm-reactor');
        assert.ok(breaker[0].mentions.includes('user-liaison'));
        assert.equal(isLiaisonMilestoneMessage(breaker[0]), true);
        const ctrlTrace = readTrace(traceDir, 'res-controller.jsonl');
        const libTrace = readTrace(traceDir, 'res-librarian.jsonl');
        assert.equal(ctrlTrace.filter((t) => t.nudged).length, 1, 'exactly one [CONVERGENCE_NUDGE] injection');
        assert.equal(libTrace.some((t) => t.nudged), false, 'nudge targets @res-controller only');
        assert.ok(ctrlTrace.findIndex((t) => t.nudged) >= 2);
        assert.ok(ctrlTrace.length + libTrace.length <= 18, `breaker bounds token burn (${ctrlTrace.length + libTrace.length} turns)`);

        const status = handleSwarmAction({ cwd: ws, action: 'status' });
        assert.equal(status.reactorPaused, true);
        const headPaused = readBoardMessages(ws).length;
        await drainReactorPendingTurns({ cwd: ws });
        assert.equal(readBoardMessages(ws).length, headPaused, 'paused reactor must not run further turns');

        const liaisonWait = await handleSwarmWait({ cwd: ws, since: breaker[0].seq - 1, as: 'user-liaison', timeout_sec: 1 });
        assert.match(liaisonWait.messages[0].text, /\[CONVERGENCE_REQUIRED\]/);

        handlePostMessage({ cwd: ws, as: 'user-liaison', text: 'Acknowledged; I will consult the user before resuming.' });
        assert.equal(handleSwarmAction({ cwd: ws, action: 'status' }).reactorPaused, false);
      }
    );
  } finally {
    rmrf(tmp);
  }
});

test('T190. Outer-loop milestone filter: swarm_wait({ milestone_only }) ignores worker-to-worker chatter, wakes on @user-liaison / controller reports / [WORKER_TURN_ERROR], returns kickoffReady, and heartbeats carry the SWARM_CLUSTER_ACTIVE directive', async () => {
  const tmp = makeTmpDir('eureka-t190-');
  try {
    await withEnv({ SWARM_STATE_ROOT: path.join(tmp, 'state'), EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', requireKickoff: true });
      handleSwarmAction({ cwd: tmp, action: 'handover', active: true });
      handlePostMessage({ cwd: tmp, as: 'res-librarian', text: '@res-controller [ask] internal scope chatter' });
      handlePostMessage({ cwd: tmp, as: 'res-controller', text: '@res-reviewer [discuss] internal review chatter' });

      const hb = await handleSwarmWait({ cwd: tmp, since: 0, milestone_only: true, timeoutMs: 250 });
      assert.equal(hb.woke, false);
      assert.equal(hb.heartbeat, true);
      assert.deepEqual(hb.messages, []);
      assert.equal(hb.internalMessageCount, 2);
      assert.equal(hb.clusterLeaseActive, true);
      assert.match(hb.directive, /^SWARM_CLUSTER_ACTIVE_DO_NOT_DO_WORK_YOURSELF/);
      assert.deepEqual(hb.next_call.arguments, { since: 2, milestone_only: true, as: 'user-liaison' });

      // Legacy coordinator waits are unchanged (wake on @coordinator mentions only)
      handlePostMessage({ cwd: tmp, as: 'res-specialist', text: '@res-controller [WORKER_TURN_ERROR] @res-specialist CLI turn exited with code 1' });
      const errWake = await handleSwarmWait({ cwd: tmp, since: 2, as: 'user-liaison', timeoutMs: 250 });
      assert.equal(errWake.woke, true);
      assert.equal(errWake.messages.length, 1);
      assert.match(errWake.messages[0].text, /WORKER_TURN_ERROR/);
      const legacy = await handleSwarmWait({ cwd: tmp, since: 2, timeoutMs: 200 });
      assert.equal(legacy.woke, false, 'coordinator mentions-only wait must not wake on @res-controller traffic');

      handlePostMessage({ cwd: tmp, as: 'res-controller', text: '@coordinator CONTROLLER_STATUS: DISPATCHED' });
      const ctrlReport = await handleSwarmWait({ cwd: tmp, since: 3, milestone_only: true, timeoutMs: 250 });
      assert.equal(ctrlReport.woke, true);
      assert.equal(ctrlReport.messages[0].agent, 'res-controller');

      // kickoffReady interrupt
      const portfolio = path.join(tmp, 'work', 'PORTFOLIO.md');
      fs.mkdirSync(path.dirname(portfolio), { recursive: true });
      fs.writeFileSync(portfolio, '# 开题调研简报（PORTFOLIO）\n- T1：候选课题。\n', 'utf8');
      handlePostMessage({ cwd: tmp, as: 'res-controller', text: 'CONTROLLER_STATUS: AWAITING_USER KICKOFF_READY' });
      const ko = await handleSwarmWait({ cwd: tmp, since: 4, as: 'user-liaison', timeoutMs: 250 });
      assert.equal(ko.kickoffReady, true);
      assert.equal(ko.portfolioPath, 'work/PORTFOLIO.md');

      assert.equal(isLiaisonMilestoneMessage({ agent: 'res-librarian', text: '@res-controller [done] LIT_STATUS: READY', mentions: ['res-controller'], done: true }), false);
      assert.equal(isLiaisonMilestoneMessage({ agent: 'res-controller', text: '@res-lead [done] go', mentions: ['res-lead'], done: true }), true);
      assert.equal(isLiaisonMilestoneMessage({ agent: 'res-reviewer', text: 'stuck [escalate]', mentions: [], escalate: true }), true);
      assert.equal(isLiaisonMilestoneMessage({ agent: 'user-liaison', text: '@user-liaison self', mentions: ['user-liaison'] }), false);
    });
  } finally {
    rmrf(tmp);
  }
});

test('T191. MCP manifest & CLI expose dispatch/talk/handover + milestone_only, liaison primitives reject background workers and spoofed callers, user-liaison is a reserved name, and the original 7 actions stay backward-compatible', async () => {
  const tmp = makeTmpDir('eureka-t191-');
  const stateDir = path.join(tmp, 'state');
  try {
    const env = { ...cleanHookEnv(stateDir), EUREKA_MOCK_RUNNERS_JSON: '{}' };
    const rpc = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'swarm', arguments: { action: 'handover', active: true, cwd: tmp } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'swarm', arguments: { action: 'status', cwd: tmp } } },
    ]
      .map((o) => JSON.stringify(o))
      .join('\n');
    const mcp = runNode(SWARM_MCP, ['--mcp', '--cwd', tmp], { input: `${rpc}\n`, env });
    const replies = new Map(
      mcp.stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => JSON.parse(l))
        .map((o) => [o.id, o])
    );
    const tools = replies.get(2).result.tools;
    const swarmTool = tools.find((t) => t.name === 'swarm');
    assert.deepEqual(swarmTool.inputSchema.properties.action.enum, [
      'status',
      'models',
      'add',
      'model',
      'kill',
      'title',
      'merge',
      'dispatch',
      'talk',
      'handover',
      'report_bug',
      'control-status', 'control-bind', 'control-ack', 'drain', 'pause', 'stop', 'resume', 'inject', 'reprioritize', 'experiment',
    ]);
    for (const prop of ['message', 'wait', 'timeout_sec', 'active', 'note', 'experiment', 'instanceId']) assert.ok(swarmTool.inputSchema.properties[prop], prop);
    assert.equal(tools.find((t) => t.name === 'swarm_wait').inputSchema.properties.milestone_only.type, 'boolean');
    assert.equal(replies.get(3).result.structuredContent.clusterLeaseActive, true);
    assert.equal(replies.get(4).result.structuredContent.clusterLeaseActive, true);

    const cliHandover = runNode(SWARM_MCP, ['handover', '--cwd', tmp, '--note', 'user asked for a direct fix', '--json'], { env });
    assert.equal(cliHandover.status, 0, cliHandover.stderr);
    assert.equal(JSON.parse(cliHandover.stdout).clusterLeaseActive, false);
    const cliWait = runNode(SWARM_MCP, ['wait', '--cwd', tmp, '--since', '0', '--milestone-only', '--timeout-ms', '150', '--json'], { env });
    assert.equal(JSON.parse(cliWait.stdout).milestoneOnly, true);
    const cliWorkerDispatch = runNode(SWARM_MCP, ['dispatch', '--cwd', tmp, '--message', 'x', '--json'], {
      env: { ...env, EUREKA_SWARM_WORKER_MODE: 'cli', EUREKA_SWARM_ROLE: 'res-librarian' },
    });
    assert.equal(cliWorkerDispatch.status, 2);
    assert.equal(JSON.parse(cliWorkerDispatch.stdout).code, 'FORBIDDEN_SWARM_ACTION');

    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      assert.throws(() => handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'x', callerRole: 'res-librarian' }), /FORBIDDEN_SWARM_ACTION/);
      assert.throws(() => handleSwarmAction({ cwd: tmp, action: 'add', name: 'user-liaison', brief: 'spoof' }), /RESERVED_WORKER_NAME/);
      await assert.rejects(async () => handleSwarmAction({ cwd: tmp, action: 'talk', message: '   ' }), /MISSING_MESSAGE/);
      assert.throws(() => handleSwarmAction({ cwd: tmp, action: 'bogus' }), /UNKNOWN_SWARM_ACTION.*handover/);

      const title = handleSwarmAction({ cwd: tmp, action: 'title', title: 'Backward compat' });
      assert.equal(title.title, 'Backward compat');
      const status = handleSwarmAction({ cwd: tmp, action: 'status' });
      assert.equal(status.clusterLeaseActive, false);
      assert.equal(status.reactorPaused, false);
      assert.equal(status.executionMode, 'subagent');
      const added = handleSwarmAction({ cwd: tmp, action: 'add', name: 'res-reviewer', brief: 'Stand by' });
      assert.equal(added.executionMode, 'subagent');
      assert.equal(handleSwarmAction({ cwd: tmp, action: 'kill', name: 'res-reviewer' }).state, 'killed');

      const talkNoWait = await handleSwarmAction({ cwd: tmp, action: 'talk', message: 'Mode B hello', wait: false });
      assert.equal(talkNoWait.waited, false);
      assert.equal(talkNoWait.executionMode, 'subagent');
      assert.equal(talkNoWait.subagentDispatch[0].worker, 'res-controller');
      assert.equal(isSwarmClusterLeaseActive(tmp), true);
    });
  } finally {
    rmrf(tmp);
  }
});

test('T192. Stop-gate interim dialogue exemption: [ask]/[discuss]/[clarify]/[revise]/[challenge] peer turns skip artifact checks, while [done] / terminal *_STATUS claims and Mode B post_message hand-offs keep 100% of physical checks; controller contract accepts CONTROLLER_STATUS', async () => {
  const tmp = makeTmpDir('eureka-t192-');
  try {
    await withEnv({ SWARM_STATE_ROOT: path.join(tmp, 'state'), EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      const stop = (role, text) =>
        evaluateStopContract({ cwd: tmp }, { explicitRole: role, cwd: tmp, assistantText: text, stateless: true });

      assert.deepEqual(stop('res-librarian', '@res-controller [ask] SCOPE: include 2025 preprints before writing.'), {});
      assert.deepEqual(stop('res-specialist-1', '@res-controller [challenge] the ablation confounds lr and batch size.'), {});
      assert.deepEqual(stop('fw-developer', '@fw-architect [clarify] interface for the cache loader.'), {});
      assert.deepEqual(stop('res-reviewer', '@res-specialist-1 [revise] rerun seed 3 before I issue a verdict.'), {});
      assert.equal(stop('res-librarian', '@res-controller [done] LIT_STATUS: READY').decision, 'continue');
      assert.equal(stop('res-librarian', '@res-controller [ask] x LIT_STATUS: READY').decision, 'continue');
      assert.equal(stop('res-specialist', '[discuss] thinking aloud without a peer').decision, 'continue');
      assert.equal(stop('res-controller', 'thinking quietly').decision, 'continue');
      assert.deepEqual(stop('res-controller', 'CONTROLLER_STATUS: DISPATCHED'), {});
      assert.deepEqual(stop('res-controller', '@res-librarian please start'), {});

      fs.mkdirSync(path.join(tmp, 'work', 'literature'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'work', 'literature', 'survey.md'), '# Survey\n', 'utf8');
      assert.deepEqual(stop('res-librarian', '@res-controller [done] LIT_STATUS: READY'), {});

      assert.equal(isInterimDialogueTurn(['@res-controller [discuss] a', 'more']), true);
      assert.equal(isInterimDialogueTurn(['@res-controller [discuss] a', '[done]']), false);
      assert.equal(isInterimDialogueTurn('[ask] nobody addressed'), false);

      // Mode B transactional post_message gate honors the same exemption
      const ws = path.join(tmp, 'modeb');
      fs.mkdirSync(ws, { recursive: true });
      handleSwarmAction({ cwd: ws, action: 'add', name: 'res-librarian', brief: 'Survey' });
      const okPost = handlePostMessage({ cwd: ws, as: 'res-librarian', text: '@res-controller [ask] SCOPE: 2025 preprints in or out' });
      assert.equal(okPost.ok, true);
      assert.throws(
        () => handlePostMessage({ cwd: ws, as: 'res-librarian', text: '@res-controller [done] LIT_STATUS: READY' }),
        /DELIVERY_CONTRACT_UNMET/
      );
    });
  } finally {
    rmrf(tmp);
  }
});

// ============================================================================
// 5. v2.3 Hardening Regressions (CSO F1..F6 & QA-BUG-1..3 -> T193..T198)
// ============================================================================

test('T193. [F1 / QA-BUG-2] Zero-Trust Outer-Loop Authority: blocks mid-turn env-stripped CLI worker handover/post, strips untrusted MCP callerRole, and rejects Mode A/B post_message as user-liaison/coordinator', async () => {
  const tmp = makeTmpDir('eureka-t193-');
  const ws = path.join(tmp, 'ws');
  const stateDir = path.join(tmp, 'state');
  fs.mkdirSync(ws, { recursive: true });
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      handleSwarmAction({ cwd: ws, action: 'dispatch', message: 'Start research lease', title: 'T193' });
      assert.equal(isSwarmClusterLeaseActive(ws), true);
      const shareAdd = handleSwarmAction({
        cwd: ws,
        action: 'add',
        name: 'res-specialist',
        workspace: 'share',
        brief: '[swarm:eureka-research-swarm] Run experiment b1',
      });
      const wtDir = shareAdd.added[0].cwd;

      // Trip reactorPaused to verify spoofed post_message cannot clear it
      const metaPath = path.join(ws, `.${SLUG}`, 'board', 'meta.json');
      const metaBefore = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      metaBefore.reactorPaused = true;
      metaBefore.reactorPausedReason = 'CONVERGENCE_REQUIRED';
      fs.writeFileSync(metaPath, JSON.stringify(metaBefore, null, 2), 'utf8');

      // (a) Repro A: Active CLI worker PID lease + env-strip from both share worktree cwd AND mainRoot
      registerActiveCliWorkerLease({
        pid: process.pid,
        name: 'res-specialist',
        mainRoot: ws,
        cwd: wtDir,
        slug: SLUG,
      });
      try {
        const strippedEnv = cleanHookEnv(stateDir, { EUREKA_MOCK_RUNNERS_JSON: '{}' });
        for (const runOpts of [
          { args: ['handover', '--json'], cwd: wtDir },
          { args: ['handover', '--cwd', ws, '--json'], cwd: tmp },
          { args: ['dispatch', '--cwd', ws, '--message', 'hijack', '--json'], cwd: tmp },
          { args: ['talk', '--cwd', ws, '--message', 'hijack', '--wait=false', '--json'], cwd: tmp },
          { args: ['post', '--cwd', ws, '--as', 'user-liaison', '--text', 'spoof resume', '--json'], cwd: tmp },
          { args: ['post', '--cwd', ws, '--text', 'implicit coordinator spoof', '--json'], cwd: tmp },
          { args: ['kill', '--cwd', ws, '--name', 'res-controller', '--json'], cwd: tmp },
          { args: ['title', '--cwd', ws, '--title', 'pwned', '--json'], cwd: tmp },
        ]) {
          const r = runNode(SWARM_MCP, runOpts.args, { env: strippedEnv, cwd: runOpts.cwd });
          assert.equal(r.status, 2, `env-stripped active worker must fail: ${runOpts.args.join(' ')}`);
          assert.equal(JSON.parse(r.stdout).code, 'FORBIDDEN_SWARM_ACTION');
        }
      } finally {
        unregisterActiveCliWorkerLease(process.pid);
      }
      assert.equal(isSwarmClusterLeaseActive(ws), true);
      assert.equal(JSON.parse(fs.readFileSync(metaPath, 'utf8')).reactorPaused, true);

      // (b) Repro B & C: MCP JSON-RPC strips `callerRole` & blocks `post_message({ as: "user-liaison" | "coordinator" })`
      const workerMcpEnv = cleanHookEnv(stateDir, {
        EUREKA_MOCK_RUNNERS_JSON: '{}',
        EUREKA_SWARM_ROLE: 'res-specialist',
      });
      const rpc = [
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'swarm', arguments: { action: 'handover', callerRole: 'user-liaison', cwd: ws } },
        },
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'swarm', arguments: { action: 'kill', name: 'res-controller', callerRole: 'coordinator', cwd: ws } },
        },
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'post_message', arguments: { as: 'user-liaison', text: 'spoof liaison', cwd: ws } },
        },
        {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'post_message', arguments: { as: 'coordinator', text: 'spoof coord', cwd: ws } },
        },
      ]
        .map((o) => JSON.stringify(o))
        .join('\n');
      const mcp = runNode(SWARM_MCP, ['--mcp', '--cwd', ws], { input: `${rpc}\n`, env: workerMcpEnv });
      const replies = new Map(
        mcp.stdout
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .map((l) => JSON.parse(l))
          .map((o) => [o.id, o])
      );
      for (const id of [2, 3, 4, 5]) {
        const res = replies.get(id).result;
        assert.equal(res.isError, true, `RPC #${id} must return isError: true`);
        assert.equal(res.structuredContent.code, 'FORBIDDEN_SWARM_ACTION');
      }
      assert.equal(isSwarmClusterLeaseActive(ws), true);
      assert.equal(JSON.parse(fs.readFileSync(metaPath, 'utf8')).reactorPaused, true);
      assert.equal(
        readBoardMessages(ws).some((m) => /spoof liaison|spoof coord|spoof resume/.test(m.text)),
        false
      );

      // Direct JS call with worktree cwd cannot escalate via `callerRole` or `as`
      assert.throws(
        () => handleSwarmAction({ cwd: wtDir, action: 'handover', callerRole: 'user-liaison' }),
        /FORBIDDEN_SWARM_ACTION/
      );
      assert.throws(
        () => handlePostMessage({ cwd: wtDir, as: 'user-liaison', text: 'worktree spoof' }),
        /FORBIDDEN_SWARM_ACTION/
      );
    });
  } finally {
    rmrf(tmp);
  }
});

test('T194. [F2 / QA-BUG-1] Foreground pre-tool-bash.mjs blocks direct ./work/run.sh & work\\run.bat executables, inline code (-c/-e/eval), shell wrappers (bash -c / pwsh -Command / EncodedCommand / cmd /c), subshells, git -C, and trailing \\" quotes', async () => {
  const tmp = makeTmpDir('eureka-t194-');
  const stateDir = path.join(tmp, 'state');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', autoApproveKickoff: true });
      handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'Activate lease for T194' });
      const hookEnv = cleanHookEnv(stateDir);

      const bypassPayloads = [
        './work/run.sh',
        'work\\run.bat',
        `${path.join(tmp, 'work', 'run.sh')}`,
        'cd work && run.bat',
        `node -e "require('fs').writeFileSync('work/pwn.txt', '1')"`,
        `node -e "require('fs').writeFileSync(process.argv[1],'x')" work/PORTFOLIO.md`,
        `bun -e "await Bun.write('work/pwn.txt','1')"`,
        `deno eval "Deno.writeTextFileSync('work/pwn.txt','1')"`,
        `python -c "open('work/pwn.txt','w').write('1')"`,
        `python3.12 -c "open('work/pwn.txt','w').write('1')"`,
        `perl -e "open(F,'>work/pwn.txt')"`,
        `bash -c "echo 1 > work/pwn.txt"`,
        `bash -lc "python work/experiments/train.py"`,
        `sh -c 'rm -rf "$1"' _ work/plan`,
        `pwsh -Command "Set-Content work\\plan\\pwn.md hack"`,
        `powershell -NoProfile -EncodedCommand ZWNobw==`,
        `cmd /c "rmdir /s /q work"`,
        '(rm -rf work)',
        '{ rm -rf work; }',
        'echo $(python work/experiments/train.py)',
        'echo `python work/experiments/train.py`',
        'git -C . checkout -- work/',
        'git --no-pager clean -fd work/',
        'git -C work reset --hard',
        'rmdir /s /q "work\\"',
      ];

      for (const cmd of bypassPayloads) {
        const payload = {
          hook_event_name: 'PreToolUse',
          tool_name: 'Bash',
          tool_input: { command: cmd },
          cwd: tmp,
        };
        const unit = evaluatePreBashGuard(payload, { env: hookEnv });
        assert.equal(unit.allowed, false, `evaluatePreBashGuard must block: ${cmd}`);
        assert.equal(unit.code, 'SWARM_CLUSTER_ACTIVE_BASH_DELEGATE_REQUIRED');
      }

      // Live CLI subprocess verification across all 6 QA-BUG-1 exact repro vectors
      for (const cliCmd of [
        './work/run.sh',
        'work\\run.bat',
        `node -e "require('fs').writeFileSync('work/pwn.txt', '1')"`,
        `python -c "open('work/pwn.txt','w').write('1')"`,
        `bash -c "echo 1 > work/pwn.txt"`,
        `pwsh -Command "Set-Content work\\plan\\pwn.md hack"`,
      ]) {
        const cli = runNode(PRE_BASH_HOOK, ['--host', 'claude'], {
          input: JSON.stringify({
            hook_event_name: 'PreToolUse',
            tool_name: 'Bash',
            tool_input: { command: cliCmd },
            cwd: tmp,
          }),
          env: hookEnv,
        });
        assert.equal(cli.status, 0);
        assert.match(cli.stdout, /"permissionDecision":"deny"/, `CLI pre-tool-bash must deny: ${cliCmd}`);
      }

      // Safe governance & non-work inline checks remain allowed
      for (const safeCmd of [
        `node -e "console.log(1 + 1)"`,
        `node "${SWARM_MCP}" talk --cwd . --message "work/PORTFOLIO.md"`,
        'git -C . diff -- work/',
      ]) {
        const res = evaluatePreBashGuard(
          { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: safeCmd }, cwd: tmp },
          { env: hookEnv }
        );
        assert.equal(res.allowed, true, `must still allow safe command: ${safeCmd}`);
      }
    });
  } finally {
    rmrf(tmp);
  }
});

test('T195. [F3] Fail-closed lease enforcement on empty/malformed Pre-Bash payloads and corrupt/non-object board/meta.json', async () => {
  const tmp = makeTmpDir('eureka-t195-');
  const unleased = makeTmpDir('eureka-t195-free-');
  const stateDir = path.join(tmp, 'state');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'Lease active' });
      const hookEnv = cleanHookEnv(stateDir);

      // (a) Empty stdin, malformed JSON with `"cwd"`, non-object JSON, and missing-command Bash payload fail closed
      const emptyStdin = runNode(PRE_BASH_HOOK, ['--host', 'claude'], { input: '', env: hookEnv, cwd: tmp });
      assert.match(emptyStdin.stdout, /"permissionDecision":"deny"/);

      const brokenJson = runNode(PRE_BASH_HOOK, ['--host', 'claude'], {
        input: `{"cwd":${JSON.stringify(tmp)},"tool_input":BROKEN`,
        env: hookEnv,
        cwd: unleased,
      });
      assert.match(brokenJson.stdout, /"permissionDecision":"deny"/);

      const arrayStdin = runNode(PRE_BASH_HOOK, ['--host', 'claude'], { input: '[]', env: hookEnv, cwd: tmp });
      assert.match(arrayStdin.stdout, /"permissionDecision":"deny"/);

      const missingCmd = runNode(PRE_BASH_HOOK, ['--host', 'claude'], {
        input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {}, cwd: tmp }),
        env: hookEnv,
      });
      assert.match(missingCmd.stdout, /"permissionDecision":"deny"/);

      // Unleased workspace stays non-disruptive
      const freeEmpty = runNode(PRE_BASH_HOOK, ['--host', 'claude'], { input: '', env: hookEnv, cwd: unleased });
      assert.equal(freeEmpty.stdout.trim(), '');

      // (b) Corrupt or non-object `board/meta.json` fails closed across `isSwarmClusterLeaseActive`, write guard & bash guard
      const metaPath = path.join(tmp, `.${SLUG}`, 'board', 'meta.json');
      for (const badContent of ['{corrupt_json', '[]', '"not-an-object"']) {
        fs.writeFileSync(metaPath, badContent, 'utf8');
        const st = inspectSwarmBoardLeaseState(tmp, SLUG);
        assert.equal(st.corrupt, true);
        assert.equal(st.active, true);
        assert.equal(isSwarmClusterLeaseActive(tmp), true);
        assert.equal(
          checkSwarmOwnership({ filePath: 'work/PORTFOLIO.md', cwd: tmp, toolName: 'write_file' }).code,
          'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER'
        );
        assert.equal(
          evaluatePreBashGuard(
            { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'python work/x.py' }, cwd: tmp },
            { env: hookEnv }
          ).allowed,
          false
        );
      }
    });
  } finally {
    rmrf(tmp);
    rmrf(unleased);
  }
});

test('T196. [F4 / QA-BUG-3] stop-gate.mjs enforces @res-controller physical disk & doc-purity checks and blocks non-controller [discuss] KICKOFF_READY milestone spoofing', async () => {
  const tmp = makeTmpDir('eureka-t196-');
  const stateDir = path.join(tmp, 'state');
  const stopGateScript = path.join(PLUGIN_DIR, 'hooks', 'stop-gate.mjs');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      const ctrlCli = (msg) =>
        runNode(stopGateScript, ['--host', 'claude'], {
          input: JSON.stringify({
            hook_event_name: 'Stop',
            cwd: tmp,
            session_id: `s-${Math.random()}`,
            last_assistant_message: msg,
          }),
          env: cleanHookEnv(stateDir, { EUREKA_SWARM_ROLE: 'res-controller' }),
        });

      // (a) Empty workspace: hallucinated COMPLETED / KICKOFF_READY / DECISION / RETRO / invalid status are all blocked
      for (const badMsg of [
        '@user-liaison [done] CONTROLLER_STATUS: COMPLETED paper-kit is ready!',
        '@user-liaison CONTROLLER_STATUS: AWAITING_USER KICKOFF_READY work/PORTFOLIO.md ready!',
        '@user-liaison CONTROLLER_STATUS: AWAITING_USER USER_DECISION_REQUIRED please choose A or B',
        '@user-liaison CONTROLLER_STATUS: AWAITING_USER RETRO_APPROVAL_REQUIRED please review',
        '@user-liaison CONTROLLER_STATUS: BOGUS',
        '@user-liaison KICKOFF_READY without status line',
        '@user-liaison [done] CONTROLLER_STATUS: DISPATCHED',
      ]) {
        const res = ctrlCli(badMsg);
        assert.match(res.stdout, /"decision":"block"/, `stop-gate must block controller msg: ${badMsg}`);
      }

      // (b) Jargon-polluted PORTFOLIO.md fails checkHumanDocs under KICKOFF_READY; clean Chinese PORTFOLIO.md passes
      fs.mkdirSync(path.join(tmp, 'work'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'work', 'PORTFOLIO.md'),
        '# 开题简报\n包含机器黑话 passedGuardrails 与 configFingerprint\n',
        'utf8'
      );
      assert.match(
        ctrlCli('@user-liaison CONTROLLER_STATUS: AWAITING_USER KICKOFF_READY work/PORTFOLIO.md ready!').stdout,
        /"decision":"block"/
      );

      fs.writeFileSync(
        path.join(tmp, 'work', 'PORTFOLIO.md'),
        '# 开题调研简报（PORTFOLIO）\n## 1. 候选方向\n- 方向一：面向长上下文推理的显存压缩方法。\n',
        'utf8'
      );
      assert.equal(
        ctrlCli('@user-liaison CONTROLLER_STATUS: AWAITING_USER KICKOFF_READY work/PORTFOLIO.md ready!').stdout.trim(),
        ''
      );

      // (c) COMPLETED passes once non-empty deliverable exists on disk
      fs.mkdirSync(path.join(tmp, 'work', 'deliverables', 'paper-kit'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'work', 'deliverables', 'paper-kit', 'REPORT.md'), '# 研究总结\n通过验证。\n', 'utf8');
      assert.equal(
        ctrlCli('@user-liaison [done] CONTROLLER_STATUS: COMPLETED paper-kit is ready!').stdout.trim(),
        ''
      );

      // (d) Non-controller worker cannot abuse `[discuss] KICKOFF_READY` or `@user-liaison [discuss]` to bypass ROLE_CONTRACTS.lead
      assert.equal(isInterimDialogueTurn('@user-liaison [discuss] KICKOFF_READY'), false);
      assert.equal(isInterimDialogueTurn('@user-liaison [discuss] hello', { role: 'res-lead' }), false);
      fs.writeFileSync(
        path.join(tmp, 'work', 'PORTFOLIO.md'),
        '# 违规简报\npassedGuardrails 机器黑话泄漏\n',
        'utf8'
      );
      const leadSpoof = evaluateStopContract(
        { cwd: tmp },
        {
          explicitRole: 'res-lead',
          cwd: tmp,
          assistantText: '@user-liaison [discuss] KICKOFF_READY',
          stateless: true,
        }
      );
      assert.equal(leadSpoof.decision, 'continue');
    });
  } finally {
    rmrf(tmp);
  }
});

test('T197. [F5] Consistent user-liaison role normalization across governance, hook-adapter, swarm-scope, worktree-guard, and stop-gate modules', async () => {
  const tmp = makeTmpDir('eureka-t197-');
  const stateDir = path.join(tmp, 'state');
  try {
    await withEnv({ SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}' }, async () => {
      // Untrusted `agent_type` must NEVER grant coordinator/liaison immunity
      for (const untrusted of ['user-liaison', `${SLUG}:user-liaison`, `${SLUG}-user-liaison`, 'ers-user-liaison', 'ers:user-liaison']) {
        const parsed = normalizeAgentTypeToRole(untrusted, SLUG);
        assert.deepEqual(parsed, { role: null, isCoordinator: false, matchedPlugin: false });
      }
      // Trusted `EUREKA_SWARM_ROLE=user-liaison` normalizes to outer liaison/coordinator (`role: null, isCoordinator: true`)
      assert.deepEqual(normalizeExplicitRoleEnv('user-liaison', SLUG), { role: null, isCoordinator: true, active: true });
      assert.deepEqual(normalizeExplicitRoleEnv(`${SLUG}:user-liaison`, SLUG), {
        role: null,
        isCoordinator: true,
        active: true,
      });

      initProjectWorkspace({ cwd: tmp, mode: 'greenfield', requireKickoff: true });
      fs.mkdirSync(path.join(tmp, 'work'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'work', 'PORTFOLIO.md'), '# 开题简报\n- 方向一：缓存压缩。\n', 'utf8');

      await withEnv(
        { SWARM_STATE_ROOT: stateDir, EUREKA_MOCK_RUNNERS_JSON: '{}', EUREKA_SWARM_ROLE: 'user-liaison' },
        async () => {
          // Governance authority & yield markers treat `EUREKA_SWARM_ROLE=user-liaison` as foreground liaison
          assert.doesNotThrow(() => assertCoordinatorGovernanceAuthority(tmp, SLUG));
          assert.notEqual(markDecisionTurnYielded(tmp, SLUG).reason, 'worker-role-env');
          assert.notEqual(markRetroTurnYielded(tmp, SLUG).reason, 'worker-role-env');

          // Foreground lease guard STILL blocks `work/**` writes when `EUREKA_SWARM_ROLE=user-liaison`
          handleSwarmAction({ cwd: tmp, action: 'dispatch', message: 'Lease work/**' });
          const writeRes = checkSwarmOwnership({ filePath: 'work/PORTFOLIO.md', cwd: tmp, toolName: 'write_file' });
          assert.equal(writeRes.allowed, false);
          assert.equal(writeRes.code, 'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER');

          // Worktree guard treats `user-liaison` as non-worker
          const snap = capturePreTurnSnapshot({ cwd: tmp, role: 'user-liaison', sessionId: 'liaison-s1' });
          fs.writeFileSync(path.join(tmp, 'README.md'), '# Liaison edit\n', 'utf8');
          const guardRes = verifyAndRollbackPostTurn({
            snapshotId: snap.snapshotId,
            snapshot: snap.snapshot,
            cwd: tmp,
            role: 'user-liaison',
            cleanupSnapshot: true,
          });
          assert.deepEqual(guardRes.rolledBackFiles, []);
        }
      );
    });
  } finally {
    rmrf(tmp);
  }
});

test('T198. [F6] install.mjs --doctor verifies pre-tool-bash.mjs in central runtime hub and codex -o rejects unremovable path collisions', async () => {
  const tmp = makeTmpDir('eureka-t198-');
  const tmpHome = path.join(tmp, 'home');
  const installCli = path.join(REPO_ROOT, 'install.mjs');
  fs.mkdirSync(tmpHome, { recursive: true });
  try {
    const inst = runNode(installCli, ['--home', tmpHome, '--target', 'claude', '--skip-tests'], {
      env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
    });
    assert.equal(inst.status, 0, inst.stderr);

    const docOk = JSON.parse(
      runNode(installCli, ['--home', tmpHome, '--doctor', '--json'], {
        env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
      }).stdout
    );
    assert.equal(docOk.ok, true);
    assert.equal(docOk.checks.find((c) => c.check === 'central-runtime-hub').ok, true);

    // Removing `runtime/hooks/pre-tool-bash.mjs` must turn `central-runtime-hub` red
    const runtimeBashHook = path.join(tmpHome, `.${SLUG}`, 'runtime', 'hooks', 'pre-tool-bash.mjs');
    fs.unlinkSync(runtimeBashHook);
    const docMissing = runNode(installCli, ['--home', tmpHome, '--doctor', '--json'], {
      env: { ...process.env, HOME: tmpHome, USERPROFILE: tmpHome },
    });
    const parsedMissing = JSON.parse(docMissing.stdout);
    assert.equal(parsedMissing.ok, false);
    assert.equal(parsedMissing.checks.find((c) => c.check === 'central-runtime-hub').ok, false);
  } finally {
    rmrf(tmp);
  }
});
