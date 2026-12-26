/**
 * Eureka Research Swarm v2.8.0 — Heterogeneous CLI Runner Discovery, Subprocess Reactor & Anti-Chatter Breaker.
 *
 * Single-responsibility domain module owning:
 *   1. Cross-platform process tree termination (`killProcessTree`), Windows npm `.cmd` shim unwrapping,
 *      CLI runner probing (`detectAvailableRunners`), and dual-mode routing (`resolveWorkerRunnerAndMode`).
 *   2. Worker prompt assembly (`roleToSkillFolderName`, wisdom digest, `buildCliInvocationArgs`,
 *      `parseRunnerStdout`, `sanitizeStderrTail`), governance execution freezes (`isAddBlockedOnDecisionWorker`,
 *      `isAddBlockedOnRetroWorker`, `isWorkerFrozenByGovernance`), and TCB-guarded subprocess execution
 *      (`spawnCliAttempt`, `executeSingleWorkerTurnIfPending`, `surfaceWorkerTurnError`).
 *   3. Empirical & live-log progress signatures (`computeEmpiricalProgressSignature`,
 *      `computeBoardLogsSignature`), anti-chatter circuit breaker, concurrent wave drainer
 *      (`drainReactorPendingTurns`), and detached daemon management (`ensureDetachedReactorDaemon`,
 *      `triggerReactorForMainRoot`, `runEphemeralReactorDaemon`).
 *
 * Strictly acyclic Layer-3 module: imports `./lib-board-store.mjs`, `./lib-worktree-sandbox.mjs`,
 * and foundational guards; ZERO imports from `swarm-mcp-server.mjs`.
 */
import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { claimPendingTurn, scanRunnable, scheduleReadyTurns } from './lib-reactor-scheduler.mjs';
import { pendingControllerInput } from './lib-control-channel.mjs';
import { formatDecisionPacketContext, formatWorkerContext } from './lib-context-router.mjs';
import { inferRoundStatus } from './lib-round-barrier.mjs';
import { controllerRound, roundCutoff, workerRoundHint } from './lib-round-coordination.mjs';
import { boardMessageHead, readMessageWindow } from './lib-message-index.mjs';
import { readRuntimeControl, turnInterrupted, watchRuntimeControl, withAdmission } from './lib-runtime-control.mjs';
import { buildCanonicalCoordinatesLockLines } from './lib-canonical-paths.mjs';
import {
  atomicWriteJson,
  baseShardRole,
  isIllustratorRole,
  isPidAlive,
  isPlainObject,
  isTheoristRole,
  pluginRoot,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
  stateRoot,
} from './lib-swarm-scope.mjs';
import { evaluateIllustratorLaunchGate } from './lib-image-provider.mjs';
import { evaluateTheoristLaunchGate } from './lib-math-theory-lint.mjs';
import {
  DECISION_BRIEF_REL_PATH,
  isKickoffApprovalPending,
  isUserDecisionPending,
} from './lib-decision-gate.mjs';
import {
  RETRO_REPORT_REL_PATH,
  buildWorkerWisdomInjection,
  isRetroApprovalPending,
} from './lib-retro-curator.mjs';
import {
  capturePreTurnSnapshot,
  verifyAndRollbackPostTurn,
} from './lib-worktree-guard.mjs';
import {
  recordGateFriction,
  recordSwarmDiagnosticIncident,
} from './lib-swarm-diagnostics.mjs';
import {
  CLUSTER_CONTROLLER_NAME,
  CONVERGENCE_BREAKER_STREAK,
  CONVERGENCE_NUDGE_STREAK,
  CONVERGENCE_NUDGE_TEXT,
  CONVERGENCE_REQUIRED_TEXT,
  DEFAULT_MAX_REACTOR_WAVES,
  DEFAULT_MAX_STDIO_BYTES,
  DEFAULT_TURN_TIMEOUT_MS,
  MODEL_ID_RE,
  SESSION_ID_RE,
  SUPPORTED_CLI_RUNNERS,
  TERMINAL_STATUS_RE,
  USER_LIAISON_NAME,
  appendBoardMessageUnlocked,
  boardDirPath,
  makeError,
  mintMemberInstanceId,
  readBoardMeta,
  readBoardRoster,
  registerActiveCliWorkerLease,
  unregisterActiveCliWorkerLease,
  validateWorkerBaseName,
  withBoardLock,
  writeBoardRoster,
} from './lib-board-store.mjs';
import {
  hasOtherActiveTurnOnCwd,
  refreshSubagentWakeSnapshotUnlocked,
  syncMainWorkToIdleWorktree,
} from './lib-worktree-sandbox.mjs';

const activeChildProcesses = new Map();
const activeReactorState = new Map();
let registeredStopContractEvaluator = null;

export function registerStopContractEvaluator(fn) {
  if (typeof fn === 'function') {
    registeredStopContractEvaluator = fn;
  }
}

function childKey(mainRoot, name) {
  const root = path.resolve(mainRoot);
  return JSON.stringify([process.platform === 'win32' ? root.toLowerCase() : root, name]);
}

export function abortActiveWorkerProcess(workerName, reason = 'killed', mainRoot = process.cwd()) {
  const handle = activeChildProcesses.get(childKey(mainRoot, workerName));
  if (!handle) return false;
  handle.abort(reason);
  return true;
}

export function hasActiveInProcessReactor() {
  return activeReactorState.size > 0;
}

export function killProcessTree(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 1) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/F', '/T', '/PID', String(n)], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 5000,
      });
    } catch {
      /* fallback below */
    }
    try {
      process.kill(n, 'SIGKILL');
    } catch {
      /* ignore */
    }
  } else {
    try {
      process.kill(-n, 'SIGKILL');
    } catch {
      /* fallback to direct PID */
    }
    try {
      process.kill(n, 'SIGKILL');
    } catch {
      /* ignore */
    }
  }
}

// ============================================================================
// Runner Discovery, Windows npm Shim Unwrapping & Smart Dual-Mode Resolution
// ============================================================================

function tryUnwrapWindowsNpmCmdShim(cmdFilePath) {
  try {
    const content = fs.readFileSync(cmdFilePath, 'utf8');
    const dir = path.dirname(cmdFilePath);
    const re = /%(?:~dp0|dp0%)\\([^\r\n"%]+?\.(?:mjs|cjs|js))\b/gi;
    let m;
    while ((m = re.exec(content)) !== null) {
      const candidate = path.resolve(dir, m[1].replace(/\\/g, path.sep));
      if (fs.existsSync(candidate)) {
        return { command: process.execPath, prefixArgs: [candidate], shimPath: cmdFilePath };
      }
    }
  } catch {
    /* fallback to safe verbatim ComSpec wrapper */
  }
  return {
    command: process.env.ComSpec || 'cmd.exe',
    prefixArgs: [],
    cmdBatchScript: cmdFilePath,
    shimPath: cmdFilePath,
  };
}

function quoteSafeWindowsCmdToken(rawArg) {
  const s = String(rawArg ?? '');
  if (/[\0\r\n"%!&|<>^]/.test(s)) {
    throw makeError(
      'UNSAFE_CMD_ARGUMENT',
      `Refusing unsafe shell metacharacter in Windows .cmd batch invocation argument: ${JSON.stringify(s)}`
    );
  }
  return `"${s}"`;
}

function probeBinaryOnPath(binName, envPath = process.env.PATH || '') {
  const pathSep = process.platform === 'win32' ? ';' : ':';
  const dirs = String(envPath)
    .split(pathSep)
    .map((d) => d.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);

  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, `${binName}${ext}`);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        if (process.platform === 'win32' && (ext === '.cmd' || ext === '.bat')) {
          return { available: true, binaryPath: full, ...tryUnwrapWindowsNpmCmdShim(full) };
        }
        return { available: true, binaryPath: full, command: full, prefixArgs: [] };
      } catch {
        /* continue */
      }
    }
  }
  return null;
}

/**
 * Detects available CLI runners (`claude`, `codex`, `gemini`) from `EUREKA_MOCK_RUNNERS_JSON` or `PATH`.
 * When `EUREKA_MOCK_RUNNERS_JSON` is set, strictly honors the mock map without probing host `PATH`
 * so tests can deterministically simulate both multi-CLI mixing and zero-CLI Mode B fallback.
 */
export function detectAvailableRunners({ env = process.env, override = null } = {}) {
  const rawMock = override !== null && override !== undefined ? override : env.EUREKA_MOCK_RUNNERS_JSON;
  const runners = Object.create(null);

  if (rawMock !== undefined && rawMock !== null && String(rawMock).trim() !== '') {
    let parsed = rawMock;
    if (typeof rawMock === 'string') {
      try {
        parsed = JSON.parse(rawMock);
      } catch (err) {
        throw makeError(
          'INVALID_MOCK_RUNNERS_JSON',
          `Failed to parse EUREKA_MOCK_RUNNERS_JSON: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    if (!isPlainObject(parsed)) {
      throw makeError('INVALID_MOCK_RUNNERS_JSON', 'EUREKA_MOCK_RUNNERS_JSON must be a JSON object.');
    }

    for (const name of SUPPORTED_CLI_RUNNERS) {
      const spec = parsed[name];
      if (!spec || (isPlainObject(spec) && spec.available === false)) continue;
      if (typeof spec === 'string') {
        const isJs = /\.(?:mjs|cjs|js)$/i.test(spec);
        runners[name] = {
          name,
          mocked: true,
          available: true,
          command: isJs ? process.execPath : spec,
          prefixArgs: isJs ? [spec] : [],
          env: {},
        };
      } else if (spec === true) {
        runners[name] = {
          name,
          mocked: true,
          available: true,
          command: process.execPath,
          prefixArgs: ['-e', 'process.exit(0)'],
          env: {},
        };
      } else if (isPlainObject(spec)) {
        const script = typeof spec.script === 'string' ? spec.script : '';
        const cmd = typeof spec.command === 'string' && spec.command ? spec.command : process.execPath;
        const args = Array.isArray(spec.args) ? spec.args.map(String) : script ? [script] : [];
        runners[name] = {
          name,
          mocked: true,
          available: true,
          command: cmd,
          prefixArgs: args,
          env: isPlainObject(spec.env) ? spec.env : {},
        };
      }
    }
    return runners;
  }

  for (const name of SUPPORTED_CLI_RUNNERS) {
    const probed = probeBinaryOnPath(name, env.PATH || '');
    if (probed) {
      runners[name] = {
        name,
        mocked: false,
        ...probed,
        env: {},
      };
    }
  }
  return runners;
}

function readDriverRoutingPreset(mainRoot, slug) {
  const routingFile = path.join(boardDirPath(mainRoot, slug), 'driver-routing.json');
  if (!fs.existsSync(routingFile)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(routingFile, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function resolveWorkerRunnerAndMode({
  roleName = '',
  runner = '',
  model = '',
  executionMode = '',
  availableRunners = null,
  cwd = process.cwd(),
  env = process.env,
} = {}) {
  const runners = availableRunners || detectAvailableRunners({ env });
  const availableNames = SUPPORTED_CLI_RUNNERS.filter((r) => Boolean(runners[r]?.available));

  const rawExecMode = String(
    executionMode || env.EUREKA_EXECUTION_MODE || env.EUREKA_SWARM_EXECUTION_MODE || env.EUREKA_SWARM_DRIVER || 'auto'
  )
    .trim()
    .toLowerCase();

  let requestedRunner = typeof runner === 'string' ? runner.trim().toLowerCase() : '';
  let cleanModel = typeof model === 'string' ? model.trim() : '';

  const modelPrefixMatch = /^(claude|codex|gemini|subagent):(.+)$/i.exec(cleanModel);
  if (modelPrefixMatch) {
    if (!requestedRunner) requestedRunner = modelPrefixMatch[1].toLowerCase();
    cleanModel = modelPrefixMatch[2].trim();
  } else if (cleanModel.toLowerCase() === 'subagent') {
    requestedRunner = 'subagent';
    cleanModel = '';
  }

  if (cleanModel && !MODEL_ID_RE.test(cleanModel)) {
    throw makeError(
      'INVALID_MODEL_ID',
      `Invalid model identifier "${cleanModel}" (leading "-" flags and shell metacharacters are forbidden).`
    );
  }

  if (rawExecMode === 'subagent' || requestedRunner === 'subagent' || availableNames.length === 0) {
    if (rawExecMode === 'cli' && availableNames.length === 0) {
      throw makeError(
        'NO_CLI_RUNNER_AVAILABLE',
        'Execution mode "cli" requested, but no supported CLI (claude/codex/gemini) is installed.'
      );
    }
    return {
      executionMode: 'subagent',
      runner: 'subagent',
      model: cleanModel || 'host-subagent',
      runnerSpec: null,
      availableRunners: availableNames,
    };
  }

  if (!requestedRunner && roleName) {
    const slug = pluginSlug();
    const routing = readDriverRoutingPreset(resolveCanonicalProjectRoot(cwd, slug), slug);
    const base = baseShardRole(roleName);
    const presetVal = routing ? routing[roleName] ?? routing[`@${roleName}`] ?? routing[base] ?? routing[`@${base}`] : null;
    if (typeof presetVal === 'string' && presetVal.trim()) {
      const pm = /^(claude|codex|gemini)(?::(.+))?$/i.exec(presetVal.trim());
      if (pm && runners[pm[1].toLowerCase()]?.available) {
        requestedRunner = pm[1].toLowerCase();
        if (!cleanModel && pm[2]) cleanModel = pm[2].trim();
      }
    }
  }

  if (requestedRunner) {
    if (!SUPPORTED_CLI_RUNNERS.includes(requestedRunner)) {
      throw makeError(
        'UNSUPPORTED_RUNNER',
        `Unsupported runner "${requestedRunner}" (expected claude, codex, gemini, or subagent).`
      );
    }
    if (!runners[requestedRunner]?.available) {
      throw makeError(
        'RUNNER_NOT_INSTALLED',
        `Requested CLI runner "${requestedRunner}" is not available on this machine (available: [${availableNames.join(', ')}]).`
      );
    }
    return {
      executionMode: 'cli',
      runner: requestedRunner,
      model: cleanModel,
      runnerSpec: runners[requestedRunner],
      availableRunners: availableNames,
    };
  }

  const hostHint = String(env.EUREKA_HOST_CLI || env.EUREKA_HOST || '').trim().toLowerCase();
  const normalizedHostCli = hostHint.startsWith('claude')
    ? 'claude'
    : hostHint.startsWith('codex')
      ? 'codex'
      : hostHint.startsWith('gemini')
        ? 'gemini'
        : '';

  const chosenRunner =
    normalizedHostCli && runners[normalizedHostCli]?.available ? normalizedHostCli : availableNames[0];

  return {
    executionMode: 'cli',
    runner: chosenRunner,
    model: cleanModel,
    runnerSpec: runners[chosenRunner],
    availableRunners: availableNames,
  };
}

// ============================================================================
// Mode A On-Demand Worker Reactor (`0MB` Idle Sleep + Session Continuity)
// ============================================================================

export function roleToSkillFolderName(workerName, slug) {
  const base = baseShardRole(workerName);
  if (base.startsWith('ext-')) return null;
  const map = {
    'res-controller': 'controller',
    'res-lead': 'lead',
    'res-librarian': 'librarian',
    'res-methodologist': 'methodologist',
    'res-specialist': 'specialist',
    'res-synthesizer': 'synthesizer',
    'res-reviewer': 'reviewer',
    'res-evolver': 'evolver',
    'res-scheduler': 'scheduler',
    'fw-architect': 'arch',
    'fw-developer': 'dev',
    'fw-integrator': 'integrator',
    'fw-reproducer': 'reproducer',
    'role-foundry': 'foundry',
    'res-curator': 'curator',
    curator: 'curator',
    'res-visualizer': 'visualizer',
    visualizer: 'visualizer',
    'res-art-critic': 'art-critic',
    'art-critic': 'art-critic',
    'res-illustrator': 'illustrator',
    illustrator: 'illustrator',
    'res-theorist': 'theorist',
    theorist: 'theorist',
    'lead-planner': 'planner',
    planner: 'planner',
    producer: 'producer',
    auditor: 'verifier',
    verifier: 'verifier',
  };
  const suffix = map[base];
  return suffix ? `${slug}-${suffix}` : null;
}

function buildControllerBootstrapBrief(slug) {
  const skillPath = path.join(pluginRoot(), 'skills', `${slug}-controller`, 'SKILL.md');
  return [
    `[swarm:${slug}] You are ${CLUSTER_CONTROLLER_NAME}, the persistent internal Swarm cluster controller (multi-turn --resume session).`,
    `Load "${skillPath}" first and follow it.`,
    'Coordinate the 18 specialists (res-lead, res-librarian, res-methodologist, res-specialist-1..k, res-reviewer, res-evolver, res-scheduler, res-synthesizer, res-curator, res-visualizer, res-art-critic, res-illustrator, res-theorist, fw-architect, fw-developer, fw-integrator, fw-reproducer, role-foundry) via multi-turn board dialogue ([ask]/[discuss]/[clarify]/[revise]/[challenge]); spawn them with the swarm "add" action as needed (note: res-illustrator is reserved strictly for Phase 3 finalization after image-config check; res-theorist stays in 0-Token hibernation unless triggered by Phase 3 COMPLETED finalization, --with-paper-draft, or explicit user request).',
    `Report only milestones, clarification questions, KICKOFF_READY, AWAITING_USER_DECISION, escalations and final completion back to ${USER_LIAISON_NAME} (prefixing with the at-sign when addressing them).`,
    'You may write only work/PORTFOLIO.md, work/plan/**, work/topics/*/TOPIC.md and control-plane state, and you can NEVER approve kickoff, decisions or retro proposals yourself (FORBIDDEN_WORKER_GOVERNANCE_APPROVAL).',
  ].join('\n');
}

/**
 * Must be called inside `withBoardLock`. Ensures `@res-controller` is an active roster member (re-activating a
 * killed one), posting its bootstrap brief as `@user-liaison`. Returns `{ member, spawned, briefSeq, subagentDispatch }`.
 */
export function ensureClusterControllerUnlocked({
  mainRoot,
  boardDir,
  slug,
  meta,
  roster,
  runner,
  model,
  executionMode,
}) {
  const existing = roster.members[CLUSTER_CONTROLLER_NAME];
  if (existing && existing.state !== 'killed') {
    return { member: existing, spawned: false, briefSeq: null, subagentDispatch: null };
  }
  const resolved = resolveWorkerRunnerAndMode({
    roleName: CLUSTER_CONTROLLER_NAME,
    runner,
    model,
    executionMode,
    cwd: mainRoot,
  });
  const preBriefSeq = meta.headSeq || 0;
  const briefText = `@${CLUSTER_CONTROLLER_NAME} ${buildControllerBootstrapBrief(slug)}`;
  const msg = withAdmission(mainRoot, () => appendBoardMessageUnlocked(boardDir, meta, { agent: USER_LIAISON_NAME, text: briefText, kind: 'brief' }));
  const instanceId = mintMemberInstanceId(CLUSTER_CONTROLLER_NAME);
  const member = {
    name: CLUSTER_CONTROLLER_NAME,
    instanceId,
    groupPrefix: null,
    runner: resolved.runner,
    model: resolved.model,
    executionMode: resolved.executionMode,
    state: 'waiting',
    workspace: 'inherit',
    cwd: mainRoot,
    worktreePath: null,
    worktreeBranch: null,
    baseCommit: null,
    fork: null,
    addedBy: USER_LIAISON_NAME,
    cliSessionId: null,
    pid: null,
    lastReadSeq: preBriefSeq,
    turnStartSeq: preBriefSeq,
    wakeCount: 0,
    activeSnapshotId: null,
    activeSnapshotSeq: null,
    activeSnapshotEpoch: null,
    activeTurnId: null,
    snapshotActiveTurn: false,
    hadConcurrentSharedOverlap: false,
    credentialRevokedAt: null,
    createdAt: msg.time,
    updatedAt: msg.time,
  };
  roster.members[CLUSTER_CONTROLLER_NAME] = member;
  const skillFolder = roleToSkillFolderName(CLUSTER_CONTROLLER_NAME, slug);
  const subagentDispatch =
    resolved.executionMode === 'subagent'
      ? [
          {
            worker: CLUSTER_CONTROLLER_NAME,
            instanceId,
            cwd: mainRoot,
            seq: msg.seq,
            skillPath: skillFolder ? path.join(pluginRoot(), 'skills', skillFolder, 'SKILL.md') : null,
            brief: briefText,
            instruction: `Dispatch your host's built-in subagent for @${CLUSTER_CONTROLLER_NAME} in cwd="${mainRoot}". When done, call post_message({ as: "${CLUSTER_CONTROLLER_NAME}", instanceId: "${instanceId}", text: "@${USER_LIAISON_NAME} ..." }) on ${slug}-board.`,
          },
        ]
      : null;
  return { member, spawned: true, briefSeq: msg.seq, subagentDispatch };
}

function resolveWorkspaceWisdomDigest(mainRoot, slug, roleName, unreadText = '') {
  try {
    const projState = readProjectConfig(mainRoot, slug);
    const csDomain = projState.exists && !projState.corrupt ? projState.project?.csDomain || '' : '';
    let topicTitle = projState.exists && !projState.corrupt ? projState.project?.activeTopic || '' : '';
    const portFile = path.join(mainRoot, `.${slug}`, 'memory', 'portfolio.json');
    if (fs.existsSync(portFile)) {
      try {
        const port = JSON.parse(fs.readFileSync(portFile, 'utf8'));
        const active = Array.isArray(port?.topics)
          ? port.topics.find((t) => t?.topicId === port?.activeTopic) || port.topics[0]
          : null;
        if (active?.title) topicTitle = String(active.title);
      } catch {
        /* ignore */
      }
    }
    return buildWorkerWisdomInjection({
      slug,
      role: roleName,
      csDomain,
      topicTitle,
      query: String(unreadText || '').slice(0, 240),
    });
  } catch {
    return '';
  }
}

function buildWorkerTurnPrompt({ convergenceNudge = '', ...rest }) {
  const body = buildWorkerTurnPromptBody(rest);
  return convergenceNudge ? `${convergenceNudge}\n\n${body}` : body;
}

function buildWorkerTurnPromptBody({
  slug,
  mainRoot,
  member,
  unreadMessages,
  decisionPacket = null,
  isResume,
  retryFeedback = '',
}) {
  const skillFolder = roleToSkillFolderName(member.name, slug);
  const skillHint = member.name.startsWith('ext-')
    ? path.join(mainRoot, `.${slug}`, 'custom-skills', baseShardRole(member.name), 'SKILL.md')
    : skillFolder
      ? path.join(pluginRoot(), 'skills', skillFolder, 'SKILL.md')
      : '';

  const boardLines = decisionPacket && member.name === CLUSTER_CONTROLLER_NAME
    ? formatDecisionPacketContext(decisionPacket, undefined, member.name)
    : [workerRoundHint(member), formatWorkerContext(unreadMessages, undefined, member.name)].filter(Boolean).join('\n');
  const mcpCliPath = path.join(pluginRoot(), 'hooks', 'swarm-mcp-server.mjs');
  const baseName = baseShardRole(member.name);
  const needsCoordStamp =
    member.name === CLUSTER_CONTROLLER_NAME ||
    baseName === 'res-lead' ||
    baseName === 'res-methodologist' ||
    baseName === 'res-specialist' ||
    baseName === 'res-evolver';
  const coordBlock = needsCoordStamp
    ? buildCanonicalCoordinatesLockLines(mainRoot, { slug }).join('\n')
    : '';

  if (retryFeedback) {
    return [
      `[Eureka Swarm Guard Retry for @${member.name}]`,
      retryFeedback,
      ...(!isResume && decisionPacket ? [boardLines] : []),
      ...(coordBlock ? ['', coordBlock] : []),
      '',
      'Fix the issue above in your assigned workspace, verify required artifacts exist on disk, and post your updated status via `post_message` (or `node "' +
        mcpCliPath +
        '" post --cwd "' +
        member.cwd +
        '" --text "@..."`).',
    ].join('\n');
  }

  if (isResume) {
    return [
      `New Swarm Board wakeup for @${member.name} (workspace: ${member.cwd}):`,
      ...(coordBlock ? [coordBlock] : []),
      '',
      boardLines,
      '',
      `Reply on the board via \`post_message\` (or \`node "${mcpCliPath}" post --cwd "${member.cwd}" --text "@..."\`) when your turn's deliverable is complete.`,
    ].join('\n');
  }

  const wisdomDigest = resolveWorkspaceWisdomDigest(mainRoot, slug, member.name, boardLines);
  return [
    `You are @${member.name} in Eureka Research Swarm (${slug}).`,
    `Assigned workspace: ${member.cwd}`,
    ...(skillHint ? [`Required role skill: ${skillHint}`] : []),
    `Board CLI fallback (if MCP tools are not bound): node "${mcpCliPath}" <read|post> --cwd "${member.cwd}"`,
    ...(coordBlock ? [coordBlock] : []),
    ...(wisdomDigest ? ['', wisdomDigest] : []),
    '',
    '=== Unread Swarm Board Messages ===',
    boardLines,
  ].join('\n');
}

function sanitizeResumedSessionId(rawSessionId) {
  if (typeof rawSessionId !== 'string') return null;
  const trimmed = rawSessionId.trim();
  if (!trimmed) return null;
  return SESSION_ID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Builds the exact argv for a worker CLI turn.
 *
 * - `codex` Turn 1: `exec -C <cwd> --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox --json -o <last> [-m] -`
 * - `codex` Turn 2+: `exec resume --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox --json -o <last> [-m] -- <session> -`
 * - `claude`: `-p --permission-mode bypassPermissions --output-format json --add-dir <mainRoot> --add-dir <stateRoot> [--resume] [--model]`
 */
export function buildCliInvocationArgs(
  runner,
  model,
  workerCwd,
  sessionId,
  mockRunner,
  workerName,
  taskFilePath,
  { lastMessageFilePath = '', mainRoot = '', stateRootDir = '' } = {}
) {
  if (model && !MODEL_ID_RE.test(model)) {
    throw makeError('INVALID_MODEL_ID', `Invalid CLI model identifier "${model}".`);
  }
  if (sessionId && !SESSION_ID_RE.test(sessionId)) {
    throw makeError('INVALID_SESSION_ID', `Invalid CLI session identifier "${sessionId}".`);
  }

  if (mockRunner) {
    const args = ['--role', workerName, '--cwd', workerCwd, '--task-file', taskFilePath];
    if (model) args.push('--model', model);
    if (sessionId) args.push('--resume', sessionId);
    return args;
  }

  if (runner === 'claude') {
    const args = ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'json'];
    const extraDirs = [];
    for (const d of [mainRoot, stateRootDir]) {
      if (typeof d === 'string' && d.trim() && !extraDirs.includes(path.resolve(d))) extraDirs.push(path.resolve(d));
    }
    for (const d of extraDirs) args.push('--add-dir', d);
    if (sessionId) args.push('--resume', sessionId);
    if (model) args.push('--model', model);
    return args;
  }

  if (runner === 'codex') {
    const common = ['--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', '--json'];
    const outFile = typeof lastMessageFilePath === 'string' && lastMessageFilePath.trim() ? ['-o', lastMessageFilePath] : [];
    const modelArgs = model ? ['-m', model] : [];
    if (sessionId) {
      return ['exec', 'resume', ...common, ...outFile, ...modelArgs, '--', sessionId, '-'];
    }
    return ['exec', '-C', workerCwd, ...common, ...outFile, ...modelArgs, '-'];
  }

  // `gemini`
  const shortKick = sessionId
    ? 'Process the Eureka Swarm board wakeup provided on stdin.'
    : 'Execute the Eureka Research Swarm assignment provided on stdin.';
  const args = ['-p', shortKick, '--approval-mode', 'yolo', '-o', 'json'];
  if (sessionId) args.push('--resume', sessionId);
  if (model) args.push('-m', model);
  return args;
}

/**
 * Parses runner stdout into `{ sessionId, assistantText }`. For `codex --json` JSONL streams, only the FINAL
 * `agent_message` (or `result`) is surfaced — intermediate reasoning / command / tool events are never concatenated.
 */
export function parseRunnerStdout(runner, rawStdout) {
  const trimmed = String(rawStdout || '').trim();
  if (!trimmed) return { sessionId: null, assistantText: '' };

  if (runner === 'codex') {
    let threadId = null;
    let lastAgentMessage = null;
    let lastResult = null;
    let lastGenericText = null;
    const plainLines = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l) continue;
      if (!l.startsWith('{')) {
        plainLines.push(l);
        continue;
      }
      let ev;
      try {
        ev = JSON.parse(l);
      } catch {
        plainLines.push(l);
        continue;
      }
      if (!isPlainObject(ev)) continue;
      const candThread = sanitizeResumedSessionId(ev.thread_id);
      const candSess = sanitizeResumedSessionId(ev.session_id);
      if (candThread) threadId = candThread;
      if (candSess) threadId = candSess;
      const item = isPlainObject(ev.item) ? ev.item : null;
      const msg = isPlainObject(ev.msg) ? ev.msg : null;
      if (item && typeof item.text === 'string') {
        const itemType = String(item.type || item.item_type || '').toLowerCase();
        if (itemType === 'agent_message' || itemType === 'assistant_message') lastAgentMessage = item.text;
        else if (!itemType) lastGenericText = item.text;
        continue;
      }
      if (msg && String(msg.type || '').toLowerCase() === 'agent_message' && typeof msg.message === 'string') {
        lastAgentMessage = msg.message;
        continue;
      }
      if (typeof ev.result === 'string') {
        lastResult = ev.result;
        continue;
      }
      const evType = String(ev.type || '').toLowerCase();
      if (typeof ev.text === 'string' && (!evType || evType === 'agent_message' || evType === 'message')) {
        if (evType === 'agent_message') lastAgentMessage = ev.text;
        else lastGenericText = ev.text;
      }
    }
    const finalText = lastAgentMessage ?? lastResult ?? lastGenericText ?? (plainLines.length > 0 ? plainLines.join('\n') : '');
    return { sessionId: threadId, assistantText: String(finalText).trim() };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (isPlainObject(parsed)) {
      const sessionId =
        sanitizeResumedSessionId(parsed.session_id) || sanitizeResumedSessionId(parsed.sessionId) || null;
      const assistantText =
        typeof parsed.result === 'string'
          ? parsed.result
          : typeof parsed.response === 'string'
            ? parsed.response
            : typeof parsed.text === 'string'
              ? parsed.text
              : '';
      return { sessionId, assistantText };
    }
  } catch {
    /* plain text fallback */
  }
  return { sessionId: null, assistantText: trimmed };
}

function readAndRemoveLastMessageFile(lastMessageFilePath) {
  if (!lastMessageFilePath) return '';
  let text = '';
  try {
    const st = fs.lstatSync(lastMessageFilePath);
    if (st.isFile() && !st.isSymbolicLink() && st.size > 0 && st.size <= DEFAULT_MAX_STDIO_BYTES) {
      text = fs.readFileSync(lastMessageFilePath, 'utf8').trim();
    }
  } catch {
    text = '';
  }
  try {
    fs.rmSync(lastMessageFilePath, { force: true });
  } catch {
    /* ignore */
  }
  return text;
}

export function spawnCliAttempt({
  mainRoot,
  boardDir,
  swarmId,
  member,
  runnerSpec,
  promptText,
  taskFilePath,
  sessionId,
  lastMessageFilePath = '',
}) {
  return new Promise((resolve) => {
    const isMocked = Boolean(runnerSpec.mocked);
    const effectiveLastMessageFile = !isMocked && member.runner === 'codex' ? lastMessageFilePath : '';
    const stateRootDir = stateRoot();
    if (!isMocked && member.runner === 'claude') {
      try {
        fs.mkdirSync(stateRootDir, { recursive: true });
      } catch {
        /* non-fatal */
      }
    }
    let cliArgs;
    try {
      if (effectiveLastMessageFile) {
        try {
          fs.unlinkSync(effectiveLastMessageFile);
        } catch (rmErr) {
          if (rmErr && rmErr.code !== 'ENOENT') throw rmErr;
        }
      }
      cliArgs = buildCliInvocationArgs(
        member.runner,
        member.model,
        member.cwd,
        sessionId,
        isMocked,
        member.name,
        taskFilePath,
        { lastMessageFilePath: effectiveLastMessageFile, mainRoot, stateRootDir }
      );
    } catch (err) {
      resolve({
        exitCode: 1,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
        sessionId: null,
        assistantText: '',
      });
      return;
    }

    let spawnCommand = runnerSpec.command;
    let spawnArgs = [...(runnerSpec.prefixArgs || []), ...cliArgs];
    let windowsVerbatimArguments = false;

    if (process.platform === 'win32' && runnerSpec.cmdBatchScript) {
      try {
        const quotedTokens = [runnerSpec.cmdBatchScript, ...spawnArgs].map(quoteSafeWindowsCmdToken);
        spawnCommand = runnerSpec.command || process.env.ComSpec || 'cmd.exe';
        spawnArgs = ['/d', '/s', '/v:off', '/c', `"${quotedTokens.join(' ')}"`];
        windowsVerbatimArguments = true;
      } catch (err) {
        resolve({
          exitCode: 1,
          stdout: '',
          stderr: err instanceof Error ? err.message : String(err),
          sessionId: null,
          assistantText: '',
        });
        return;
      }
    }

    const turnToken = crypto.randomBytes(24).toString('hex');
    const turnTokenSha256 = crypto.createHash('sha256').update(turnToken, 'utf8').digest('hex');

    const childEnv = {
      ...process.env,
      ...(isPlainObject(runnerSpec.env) ? runnerSpec.env : {}),
      EUREKA_SWARM_ACTIVE: '1',
      EUREKA_SWARM_ROLE: member.name,
      EUREKA_SWARM_RUNNER: member.runner,
      EUREKA_SWARM_SESSION_ID: `${swarmId}:${member.name}`,
      EUREKA_SWARM_MAIN_ROOT: mainRoot,
      EUREKA_SWARM_CWD: member.cwd,
      EUREKA_SWARM_BOARD_DIR: boardDir,
      EUREKA_SWARM_WORKER_MODE: 'cli',
      EUREKA_SWARM_TURN_TOKEN: turnToken,
      PLUGIN_ROOT: pluginRoot(),
      SWARM_STATE_ROOT: stateRoot(),
    };
    childEnv.EUREKA_SWARM_CONTROL_EPOCH = String(member.controlEpoch || 0);
    delete childEnv.EUREKA_SWARM_CONTROL_KEY;
    delete childEnv.CLAUDECODE;
    delete childEnv.CLAUDE_CODE_ENTRYPOINT;

    const logsDir = path.join(boardDir, 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, `${member.name}.log`);

    const turnTimeoutMs = Math.max(
      200,
      Number(process.env.EUREKA_SWARM_TURN_TIMEOUT_MS || DEFAULT_TURN_TIMEOUT_MS)
    );
    const maxStdioBytes = Math.max(
      4096,
      Number(process.env.EUREKA_SWARM_MAX_STDIO_BYTES || DEFAULT_MAX_STDIO_BYTES)
    );

    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const key = childKey(mainRoot, member.name);
    let unsubscribe;
    let abortReason;
    let settled = false;
    let turnTimer = null;
    let orphanPipeTimer = null;
    let child;

    const destroyChildStreams = () => {
      try {
        child?.stdin?.destroy();
      } catch {
        /* ignore */
      }
      try {
        child?.stdout?.destroy();
      } catch {
        /* ignore */
      }
      try {
        child?.stderr?.destroy();
      } catch {
        /* ignore */
      }
    };

    const finishOnce = (code, extra = {}) => {
      if (settled) return;
      settled = true;
      if (turnTimer) clearTimeout(turnTimer);
      if (orphanPipeTimer) clearTimeout(orphanPipeTimer);
      unsubscribe?.();
      activeChildProcesses.delete(key);
      if (abortReason) {
        code = 137;
        extra = { aborted: true, controlInterrupted: abortReason === 'control' };
      }
      if (child?.pid) {
        unregisterActiveCliWorkerLease(child.pid);
      }
      try {
        if (stderr.trim()) {
          fs.appendFileSync(logFile, `[${new Date().toISOString()}] exit=${code}\n${stderr}\n`, 'utf8');
        }
      } catch {
        /* ignore */
      }
      const parsed = parseRunnerStdout(member.runner, stdout);
      const lastMessageText = readAndRemoveLastMessageFile(effectiveLastMessageFile);
      resolve({
        exitCode: code ?? 1,
        stdout,
        stderr,
        sessionId: parsed.sessionId,
        assistantText: lastMessageText || parsed.assistantText,
        ...extra,
      });
    };

    try {
      child = withAdmission(mainRoot, () => spawn(spawnCommand, spawnArgs, {
        cwd: member.cwd,
        env: childEnv,
        shell: false,
        windowsHide: true,
        windowsVerbatimArguments,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      }), { epoch: member.controlEpoch });
    } catch (err) {
      if (err.code === 'SWARM_CONTROL_BLOCKED') abortReason = 'control';
      stderr = err instanceof Error ? err.message : String(err);
      finishOnce(1);
      return;
    }

    activeChildProcesses.set(key, {
      pid: child.pid || null,
      abort: (reason = 'killed') => {
        if (settled || abortReason) return;
        abortReason = reason;
        if (child.pid) killProcessTree(child.pid);
        destroyChildStreams();
        stderr += `\n[swarm-reactor] Worker process terminated (${reason}).`;
        // Acknowledge only after the OS reports exit/close, not on kill request.
      },
    });
    unsubscribe = watchRuntimeControl(mainRoot, state => {
      if (turnInterrupted(state, member.controlEpoch)) activeChildProcesses.get(key)?.abort('control');
    });

    turnTimer = setTimeout(() => {
      if (child.pid) killProcessTree(child.pid);
      destroyChildStreams();
      stderr += `\n[swarm-reactor] Turn timed out after ${turnTimeoutMs}ms.`;
      if (!abortReason || !child.pid || !isPidAlive(child.pid)) finishOnce(124, { timedOut: true });
    }, turnTimeoutMs);
    if (typeof turnTimer.unref === 'function') turnTimer.unref();

    if (child.pid) {
      registerActiveCliWorkerLease({
        pid: child.pid,
        workerName: member.name,
        mainRoot,
        cwd: member.cwd,
        tokenSha256: turnTokenSha256,
        slug: pluginSlug(),
      });
      try {
        withBoardLock(boardDir, () => {
          const r = readBoardRoster(boardDir);
          if (r.members[member.name] && r.members[member.name].state !== 'killed') {
            r.members[member.name].pid = child.pid;
            writeBoardRoster(boardDir, r);
          }
        });
      } catch {
        /* non-fatal */
      }
    }

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => {
      const len = Buffer.byteLength(c, 'utf8');
      if (stdoutBytes + len <= maxStdioBytes) {
        stdout += c;
        stdoutBytes += len;
      } else if (stdoutBytes < maxStdioBytes) {
        stdout += c.slice(0, Math.max(0, maxStdioBytes - stdoutBytes));
        stdoutBytes = maxStdioBytes;
      }
    });
    child.stderr.on('data', (c) => {
      const len = Buffer.byteLength(c, 'utf8');
      if (stderrBytes + len <= maxStdioBytes) {
        stderr += c;
        stderrBytes += len;
      } else if (stderrBytes < maxStdioBytes) {
        stderr += c.slice(0, Math.max(0, maxStdioBytes - stderrBytes));
        stderrBytes = maxStdioBytes;
      }
    });
    child.stdin.on('error', () => {
      /* ignore EPIPE if runner exits early */
    });
    try {
      child.stdin.end(promptText, 'utf8');
    } catch {
      /* ignore */
    }

    child.once('error', (err) => {
      stderr += `\n${err instanceof Error ? err.message : String(err)}`;
    });

    child.once('exit', (code) => {
      if (settled) return;
      orphanPipeTimer = setTimeout(() => {
        if (settled) return;
        if (child.pid) killProcessTree(child.pid);
        destroyChildStreams();
        finishOnce(code ?? 1);
      }, 250);
      if (typeof orphanPipeTimer.unref === 'function') orphanPipeTimer.unref();
    });

    child.once('close', (code) => {
      finishOnce(code ?? 1);
    });
  });
}

function isFrozenReactorExecutionWorker(workerName) {
  const base = baseShardRole(String(workerName || '').trim().toLowerCase());
  if (!base) return false;
  if (base.startsWith('ext-')) return true;
  return (
    base === 'res-specialist' ||
    base === 'producer' ||
    base.endsWith('-producer') ||
    base === 'fw-developer' ||
    base === 'fw-integrator' ||
    base === 'res-scheduler' ||
    base === 'res-evolver' ||
    base === 'res-synthesizer' ||
    base === 'res-visualizer' ||
    base === 'res-illustrator' ||
    base === 'res-theorist'
  );
}

export function isAddBlockedOnDecisionWorker(workerName) {
  const base = baseShardRole(String(workerName || '').trim().toLowerCase());
  if (!base) return false;
  if (base.startsWith('ext-')) return true;
  return (
    base === 'res-specialist' ||
    base === 'producer' ||
    base.endsWith('-producer') ||
    base === 'fw-developer' ||
    base === 'fw-integrator' ||
    base === 'res-visualizer' ||
    base === 'res-illustrator' ||
    base === 'res-theorist'
  );
}

export function isAddBlockedOnRetroWorker(workerName) {
  const base = baseShardRole(String(workerName || '').trim().toLowerCase());
  if (!base) return false;
  if (base.startsWith('ext-')) return true;
  return (
    base === 'res-specialist' ||
    base === 'producer' ||
    base.endsWith('-producer') ||
    base === 'fw-developer' ||
    base === 'fw-integrator' ||
    base === 'res-evolver' ||
    base === 'res-synthesizer' ||
    base === 'res-scheduler' ||
    base === 'res-visualizer' ||
    base === 'res-illustrator' ||
    base === 'res-theorist'
  );
}

export function isWorkerFrozenByGovernance(mainRoot, workerName, slug = pluginSlug()) {
  if (!isFrozenReactorExecutionWorker(workerName)) return false;
  const projState = readProjectConfig(mainRoot, slug);
  if (!projState.exists) return false;
  if (projState.corrupt) return true;
  return (
    isKickoffApprovalPending(projState.project) ||
    isUserDecisionPending(projState.project) ||
    isRetroApprovalPending(projState.project)
  );
}

/**
 * Parses `tasks` / `n` spawn slices for `swarm({ action: "add" })` and enforces governance pending gates.
 */
export function parseWorkerAddSpecsAndCheckGovernance({ mainRoot, slug, baseName, brief, tasks, n }) {
  const briefText = String(brief || '').trim();
  if (!briefText) {
    throw makeError('MISSING_BRIEF', 'A non-empty "brief" is required when adding a swarm worker.');
  }

  let taskSlices = [];
  if (Array.isArray(tasks) && tasks.length > 0) {
    taskSlices = tasks.map((t) => String(t ?? '').trim());
  } else if (typeof tasks === 'string' && tasks.trim()) {
    try {
      const parsedTasks = JSON.parse(tasks);
      if (Array.isArray(parsedTasks)) taskSlices = parsedTasks.map((t) => String(t ?? '').trim());
      else taskSlices = tasks.split(',').map((s) => s.trim()).filter(Boolean);
    } catch {
      taskSlices = tasks.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  const numCopies = taskSlices.length > 0 ? taskSlices.length : Math.max(1, Math.floor(Number(n) || 1));
  const specsToSpawn = [];
  if (taskSlices.length > 0 || numCopies > 1) {
    for (let i = 0; i < numCopies; i++) {
      const wName = validateWorkerBaseName(`${baseName}-${i + 1}`);
      const sliceBrief = taskSlices[i]
        ? `[Assigned Task Slice ${i + 1}/${numCopies}: ${taskSlices[i]}]\n${briefText}`
        : briefText;
      specsToSpawn.push({ workerName: wName, groupPrefix: baseName, workerBrief: sliceBrief });
    }
  } else {
    const shardPrefix = baseShardRole(baseName) !== baseName ? baseShardRole(baseName) : null;
    specsToSpawn.push({ workerName: baseName, groupPrefix: shardPrefix, workerBrief: briefText });
  }

  const projState = readProjectConfig(mainRoot, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (
    projState.exists &&
    isUserDecisionPending(projState.project) &&
    specsToSpawn.some((s) => isAddBlockedOnDecisionWorker(s.workerName))
  ) {
    const pending = projState.project.pendingUserDecision;
    const msg = `Cannot spawn execution worker "@${baseName}" while pendingUserDecision "${pending.decisionId}" (${pending.kind}) awaits user confirmation. Present "${DECISION_BRIEF_REL_PATH}" to the user and run "research-ledger-cli.mjs decision approve" first.`;
    const err = makeError('USER_DECISION_REQUIRED', msg);
    err.details = {
      ok: false,
      code: 'USER_DECISION_REQUIRED',
      decisionId: pending.decisionId,
      kind: pending.kind,
      briefPath: DECISION_BRIEF_REL_PATH,
      pendingUserDecision: pending,
      error: `USER_DECISION_REQUIRED: ${msg}`,
    };
    throw err;
  }
  if (
    projState.exists &&
    isRetroApprovalPending(projState.project) &&
    specsToSpawn.some((s) => isAddBlockedOnRetroWorker(s.workerName))
  ) {
    const pending = projState.project.pendingRetroApproval;
    const msg = `Cannot spawn execution worker "@${baseName}" while pendingRetroApproval "${pending.retroId}" awaits user confirmation. Present "${RETRO_REPORT_REL_PATH}" to the user and run "research-ledger-cli.mjs retro apply" first.`;
    const err = makeError('RETRO_APPROVAL_REQUIRED', msg);
    err.details = {
      ok: false,
      code: 'RETRO_APPROVAL_REQUIRED',
      retroApprovalRequired: true,
      retroId: pending.retroId,
      reportPath: RETRO_REPORT_REL_PATH,
      pendingRetroApproval: pending,
      error: `RETRO_APPROVAL_REQUIRED: ${msg}`,
    };
    throw err;
  }

  if (projState.exists && specsToSpawn.some((s) => isIllustratorRole(s.workerName))) {
    const combinedBriefs = specsToSpawn.map((s) => s.workerBrief).join('\n');
    const hintedTopic =
      /work\/overview\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})(?:\/|\b)/.exec(combinedBriefs)?.[1] ||
      /(?:--topic|\btopic)\s*[:=]?\s*["']?(T\d+)["']?\b/i.exec(combinedBriefs)?.[1] ||
      '';
    const gate = evaluateIllustratorLaunchGate(mainRoot, { topic: hintedTopic, slug });
    if (!gate.ok) {
      const err = makeError(gate.code, gate.reason);
      err.details = { ok: false, ...gate, error: `${gate.code}: ${gate.reason}` };
      throw err;
    }
  }

  if (projState.exists && specsToSpawn.some((s) => isTheoristRole(s.workerName))) {
    const combinedBriefs = specsToSpawn.map((s) => s.workerBrief).join('\n');
    const hintedTopic =
      /work\/theory\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})(?:\/|\b)/.exec(combinedBriefs)?.[1] ||
      /(?:--topic|\btopic)\s*[:=]?\s*["']?(T\d+)["']?\b/i.exec(combinedBriefs)?.[1] ||
      '';
    const gate = evaluateTheoristLaunchGate(mainRoot, { topic: hintedTopic, slug });
    if (!gate.ok) {
      const err = makeError(gate.code, gate.reason);
      err.details = { ok: false, ...gate, error: `${gate.code}: ${gate.reason}` };
      throw err;
    }
  }

  return specsToSpawn;
}

export async function executeSingleWorkerTurnIfPending(mainRoot, workerName) {
  const slug = pluginSlug();
  const boardDir = boardDirPath(mainRoot, slug);

  let claimed;
  try {
    claimed = claimPendingTurn({ mainRoot, boardDir, workerName,
      isFrozen: name => isWorkerFrozenByGovernance(mainRoot, name, slug) });
  } catch (err) {
    if (err.code === 'SWARM_CONTROL_BLOCKED') return false;
    throw err;
  }

  if (!claimed) return false;

  const availableRunners = detectAvailableRunners();
  const runnerSpec = availableRunners[claimed.member.runner];
  if (!runnerSpec) {
    withBoardLock(boardDir, () => {
      const roster = readBoardRoster(boardDir);
      if (roster.members[workerName] && roster.members[workerName].state !== 'killed') {
        roster.members[workerName].state = 'stopped';
        roster.members[workerName].pid = null;
        writeBoardRoster(boardDir, roster);
      }
    });
    if (claimed.member.roundId && workerName !== CLUSTER_CONTROLLER_NAME) {
      surfaceWorkerTurnError({ mainRoot, boardDir, workerName, headAtClaim: claimed.headAtClaim,
        runRes: { exitCode: 'unavailable', stderr: 'CLI runner unavailable' }, epoch: claimed.member.controlEpoch });
    }
    return false;
  }

  const epoch = claimed.member.controlEpoch;
  const interrupted = () => turnInterrupted(readRuntimeControl(mainRoot), epoch);
  let activeSessionId = claimed.member.cliSessionId || null;
  let retryFeedback = '';
  let lastRunRes = null;
  let settledCleanly = false;
  let lastStopRes = null;
  let lastGuardRes = null;
  const tasksDir = path.join(boardDir, 'tasks');
  fs.mkdirSync(tasksDir, { recursive: true });

  try {
    const isIsolatedWorktree = path.resolve(claimed.member.cwd) !== path.resolve(mainRoot);
    if (isIsolatedWorktree && Number(claimed.member.wakeCount || 0) > 1) {
      withBoardLock(boardDir, () => {
        syncMainWorkToIdleWorktree({
          mainRoot,
          worktreePath: claimed.member.cwd,
          swarmId: claimed.swarmId,
          workerName,
          slug,
        });
      });
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      if (interrupted() || (attempt && readRuntimeControl(mainRoot).mode !== 'running')) break;
      const concurrentSharedWritersAtStart = !isIsolatedWorktree && withBoardLock(boardDir, () =>
        hasOtherActiveTurnOnCwd(readBoardRoster(boardDir), claimed.member.cwd, workerName));
      const snap = capturePreTurnSnapshot({
        cwd: claimed.member.cwd,
        role: workerName,
        sessionId: `${claimed.swarmId}:${workerName}`,
        swarmId: claimed.swarmId,
        instanceId: claimed.member.instanceId || '',
        turnId: `w${claimed.member.wakeCount}-a${attempt}`,
        taskSeq: claimed.headAtClaim,
        executionSource: 'cli-turn',
        boardHeadSeq: claimed.headAtClaim,
        concurrentSharedWritersAtStart,
        syncAcceptedBaseline: attempt === 0 && !concurrentSharedWritersAtStart,
      });
      const mainCtrlSnap = isIsolatedWorktree
        ? capturePreTurnSnapshot({
            cwd: mainRoot,
            role: workerName,
            sessionId: `${claimed.swarmId}:${workerName}:ctrl`,
            onlyControlPlane: true,
          })
        : null;

      const promptText = buildWorkerTurnPrompt({
        slug,
        mainRoot,
        member: claimed.member,
        unreadMessages: claimed.unreadSlice,
        decisionPacket: claimed.decisionPacket,
        isResume: Boolean(activeSessionId),
        retryFeedback,
        convergenceNudge: claimed.convergenceNudge,
      });
      const taskFilePath = path.join(tasksDir, `${workerName}-w${claimed.member.wakeCount}-a${attempt}.md`);
      fs.writeFileSync(taskFilePath, promptText, 'utf8');
      const lastMessageFilePath = path.join(
        tasksDir,
        `${workerName}-w${claimed.member.wakeCount}-a${attempt}-${process.pid}-${Date.now()}-last.txt`
      );

      const runRes = await spawnCliAttempt({
        mainRoot,
        boardDir,
        swarmId: claimed.swarmId,
        member: claimed.member,
        runnerSpec,
        promptText,
        taskFilePath,
        sessionId: activeSessionId,
        lastMessageFilePath,
      });
      lastRunRes = runRes;

      if (runRes.sessionId) {
        activeSessionId = runRes.sessionId;
      }

      const guardRes = verifyAndRollbackPostTurn({
        snapshotId: snap.snapshotId,
        snapshot: snap.snapshot,
        cwd: claimed.member.cwd,
        role: workerName,
        cleanupSnapshot: true,
      });
      if (mainCtrlSnap) {
        const ctrlGuardRes = verifyAndRollbackPostTurn({
          snapshotId: mainCtrlSnap.snapshotId,
          snapshot: mainCtrlSnap.snapshot,
          cwd: mainRoot,
          role: workerName,
          cleanupSnapshot: true,
        });
        for (const f of ctrlGuardRes.rolledBackFiles) {
          const tagged = `main:${f}`;
          if (!guardRes.rolledBackFiles.includes(tagged)) {
            guardRes.rolledBackFiles.push(tagged);
          }
        }
        for (const v of ctrlGuardRes.violations) {
          guardRes.violations.push(v);
        }
      }

      if (guardRes.rolledBackFiles.length > 0) {
        recordGateFriction(claimed.member.cwd, {
          role: workerName,
          gateCode: 'OWNERSHIP_VIOLATION_ROLLED_BACK',
          turnMarker: `cli-wake-${claimed.member.wakeCount}`,
          detail: guardRes.rolledBackFiles.join(', '),
          module: 'plugin/hooks/lib-swarm-reactor.mjs:executeSingleWorkerTurnIfPending',
          slug,
        });
      }

      if (runRes.aborted || interrupted()) break;
      // A fresh user directive supersedes stdout and any corrective retry.
      if (pendingControllerInput(boardDir, claimed.member)) return true;
      const stopRes =
        typeof registeredStopContractEvaluator === 'function'
          ? registeredStopContractEvaluator(
              {
                cwd: claimed.member.cwd,
                turn_id: `w${claimed.member.wakeCount}-a${attempt}`,
              },
              {
                explicitRole: workerName,
                cwd: claimed.member.cwd,
                assistantText: runRes.assistantText,
                turnId: `w${claimed.member.wakeCount}-a${attempt}`,
                frictionTurnMarker: `cli-wake-${claimed.member.wakeCount}`,
                stateless: true,
              }
            )
          : {};

      lastGuardRes = guardRes;
      lastStopRes = stopRes;

      if (runRes.exitCode !== 0) break;
      if (guardRes.rolledBackFiles.length === 0 && !stopRes.decision) {
        settledCleanly = true;
        withBoardLock(boardDir, () => {
          if (pendingControllerInput(boardDir, claimed.member)) return;
          const { messages: msgs } = readMessageWindow(boardDir, { since: claimed.headAtClaim });
          const stdoutStatus = claimed.member.roundId && inferRoundStatus({ text: runRes.assistantText });
          const postedThisTurn = msgs.some(m => m.agent === workerName && (!stdoutStatus || inferRoundStatus(m)));
          if (!postedThisTurn && runRes.assistantText && runRes.assistantText.trim()) {
            const meta = readBoardMeta(boardDir);
            const textOut = /@[a-z0-9]/i.test(runRes.assistantText)
              ? runRes.assistantText.trim()
              : `@${claimed.member.roundId && workerName !== CLUSTER_CONTROLLER_NAME ? CLUSTER_CONTROLLER_NAME : 'coordinator'} ${runRes.assistantText.trim()}`;
            withAdmission(mainRoot, () => appendBoardMessageUnlocked(boardDir, meta, {
              agent: workerName,
              text: textOut,
              kind: 'post',
              roundId: claimed.member.roundId || '',
              roundStatus: stdoutStatus || '',
            }), { delivery: true, epoch });
          }
        });
        break;
      }

      if (attempt === 0) {
        const parts = [];
        if (guardRes.rolledBackFiles.length > 0) {
          parts.push(
            `[OWNERSHIP_VIOLATION_ROLLED_BACK] Unauthorized file modifications were automatically reverted: ${guardRes.rolledBackFiles.join(', ')}. ${guardRes.violations.map((v) => v.reason).join(' ')}`
          );
        }
        if (stopRes.decision && stopRes.reason) {
          parts.push(stopRes.reason);
        }
        retryFeedback = parts.join('\n');
      }
    }

    if (interrupted()) return true;
    if (!settledCleanly && lastRunRes && lastRunRes.exitCode === 0 && !lastRunRes.aborted) {
      const reasonParts = [];
      if (lastStopRes && lastStopRes.decision && lastStopRes.reason) {
        reasonParts.push(String(lastStopRes.reason));
      }
      if (lastGuardRes && Array.isArray(lastGuardRes.rolledBackFiles) && lastGuardRes.rolledBackFiles.length > 0) {
        reasonParts.push(`OWNERSHIP_VIOLATION_ROLLED_BACK (${lastGuardRes.rolledBackFiles.join(', ')})`);
      }
      const reasonPreview = (reasonParts.join('; ') || 'unmet role delivery contract')
        .replace(/@([a-zA-Z0-9])/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);
      withBoardLock(boardDir, () => {
        const { messages: msgs } = readMessageWindow(boardDir, { since: claimed.headAtClaim });
        const alreadyAlerted = msgs.some(
          (m) =>
            Number(m.seq || 0) > claimed.headAtClaim &&
            (m.agent === workerName || String(m.text || '').includes(`@${workerName}`)) &&
            /\[(?:DELIVERY_CONTRACT_UNMET|WORKER_TURN_ERROR)\]/i.test(String(m.text || ''))
        );
        if (!alreadyAlerted) {
          const meta = readBoardMeta(boardDir);
          withAdmission(mainRoot, () => appendBoardMessageUnlocked(boardDir, meta, {
            agent: workerName,
            text: `@${CLUSTER_CONTROLLER_NAME} [DELIVERY_CONTRACT_UNMET] @${workerName} exited after retry without satisfying delivery contract: ${reasonPreview}`,
            kind: 'error',
            ...(claimed.member.roundId ? { roundId: claimed.member.roundId, roundStatus: 'failed' } : {}),
          }), { delivery: true, epoch });
        }
      });
    }

    if (lastRunRes && lastRunRes.exitCode !== 0 && !lastRunRes.aborted) {
      surfaceWorkerTurnError({ mainRoot, boardDir, workerName, headAtClaim: claimed.headAtClaim, runRes: lastRunRes, epoch });
    }
  } catch (err) {
    if (err.code !== 'SWARM_CONTROL_BLOCKED') throw err;
  } finally {
    withBoardLock(boardDir, () => {
      const roster = readBoardRoster(boardDir);
      const m = roster.members[workerName];
      if (m && m.instanceId === claimed.member.instanceId && m.state !== 'killed') {
        const control = readRuntimeControl(mainRoot);
        m.state = 'waiting';
        m.pid = null;
        m.controlAckEpoch = control.controlEpoch;
        if (turnInterrupted(control, epoch) || lastRunRes?.controlInterrupted) {
          // Retain the consumed-through cursor and the previous good session for resume.
          m.lastReadSeq = claimed.member.lastReadSeq || 0;
          if (claimed.convergenceNudge) m.pendingConvergenceNudge = claimed.convergenceNudge;
        } else {
          if (activeSessionId) m.cliSessionId = activeSessionId;
          if (claimed.roundBarrier?.status === 'incomplete' && m.roundId === claimed.roundBarrier.roundId &&
              m.roundDeadlineAt === claimed.roundBarrier.deadlineAt) m.roundDeadlineDelivered = true;
          // A speculative swarm_wait(since=head) must not swallow a newer
          // control / official wake that superseded the current prompt.
          m.lastReadSeq = pendingControllerInput(boardDir, claimed.member)
            ? claimed.headAtClaim : Math.max(Number(m.lastReadSeq || 0), claimed.headAtClaim);
        }
        m.updatedAt = new Date().toISOString();
        const ctrl = roster.members[CLUSTER_CONTROLLER_NAME];
        if (control.mode === 'running' && m.roundId && ctrl?.roundId === m.roundId && ctrl.executionMode === 'subagent') {
          const meta = readBoardMeta(boardDir);
          const view = controllerRound({ boardDir, roster, since: claimed.headAtClaim, cutoff: roundCutoff(meta, control) });
          if (view?.barrier.ready && view.barrier.reports[workerName]?.seq > claimed.headAtClaim) {
            refreshSubagentWakeSnapshotUnlocked({ member: ctrl, roster, mainRoot, meta, slug, wakingCaller: workerName });
          }
        }
        writeBoardRoster(boardDir, roster);
      }
    });
  }

  return true;
}

/**
 * Sanitizes a CLI stderr tail for public board display: strips control chars, neutralizes `@mentions`
 * (no accidental wakeups), redacts likely secrets, collapses whitespace, and keeps the last 200 chars.
 */
export function sanitizeStderrTail(rawStderr, maxLen = 200) {
  let s = String(rawStderr || '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ')
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|xox[abpr])[-_][A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\b(api[_-]?key|token|secret|password|authorization|bearer)\b\s*[:=]?\s*\S+/gi, '$1=[REDACTED]')
    .replace(/\b[0-9a-f]{32,}\b/gi, '[REDACTED]')
    .replace(/@/g, '(at)')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > maxLen) s = s.slice(s.length - maxLen);
  return s;
}

export function surfaceWorkerTurnError({ mainRoot = '', boardDir, workerName, headAtClaim, runRes, epoch }) {
  try {
    withBoardLock(boardDir, () => {
      const { messages: msgs } = readMessageWindow(boardDir, { since: headAtClaim });
      const roster = readBoardRoster(boardDir);
      const roundId = roster.members[workerName]?.roundId;
      if (msgs.some(m => m.agent === workerName && (!roundId || inferRoundStatus(m)))) return;
      const ctrl = roster.members[CLUSTER_CONTROLLER_NAME];
      const target =
        workerName !== CLUSTER_CONTROLLER_NAME && ctrl && ctrl.state !== 'killed' ? CLUSTER_CONTROLLER_NAME : 'coordinator';
      const tail = sanitizeStderrTail(runRes.stderr) || '(empty stderr)';
      const reasonTag = runRes.timedOut ? ' (turn timeout)' : '';
      const meta = readBoardMeta(boardDir);
      withAdmission(mainRoot || path.dirname(path.dirname(boardDir)), () => appendBoardMessageUnlocked(boardDir, meta, {
        agent: workerName,
        text: `@${target} [WORKER_TURN_ERROR] Worker "${workerName}" CLI turn exited with code ${runRes.exitCode}${reasonTag} without posting to the board. stderr tail: ${tail}`,
        kind: 'post',
        ...(roundId ? { roundId, roundStatus: 'failed' } : {}),
      }), { delivery: true, epoch });
      recordSwarmDiagnosticIncident(mainRoot || path.dirname(path.dirname(path.resolve(boardDir))), {
        dimension: 'D4',
        severity: 'P1',
        code: 'WORKER_CLI_TURN_ERROR',
        role: workerName,
        module: 'plugin/hooks/lib-swarm-reactor.mjs:surfaceWorkerTurnError',
        humanSummary: `后台成员 @${workerName} CLI 子进程异常退出 (exit=${runRes.exitCode}${reasonTag}) 且未向看板发帖汇报。`,
        detail: `exitCode=${runRes.exitCode}${reasonTag} stderr=${tail}`,
        autoProtectionTaken: '已在看板补发 [WORKER_TURN_ERROR] 唤醒主控接管，并自动回收子进程状态',
      });
    });
  } catch {
    /* non-fatal: never let error surfacing crash the reactor */
  }
}

// ============================================================================
// Empirical & Live-Log Progress Signatures + v2.3 Anti-Chatter Circuit Breaker
// ============================================================================

/**
 * Cheap empirical-progress fingerprint: file count / total size / summed mtimes under every distinct
 * roster workspace's `work/` tree, plus `.<slug>/ledger.jsonl` size. Symlinks are never followed.
 */
export function computeEmpiricalProgressSignature(mainRoot, slug, boardDir) {
  const workDirs = new Set([path.resolve(mainRoot, 'work')]);
  try {
    const roster = readBoardRoster(boardDir);
    for (const m of Object.values(roster.members)) {
      if (m && typeof m.cwd === 'string' && m.cwd && m.state !== 'killed') workDirs.add(path.resolve(m.cwd, 'work'));
    }
  } catch {
    /* ignore */
  }
  let count = 0;
  let totalSize = 0;
  let mtimeSum = 0;
  let visited = 0;
  const MAX_VISITS = 20_000;
  for (const root of workDirs) {
    const stack = [root];
    while (stack.length > 0 && visited < MAX_VISITS) {
      const dir = stack.pop();
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (++visited > MAX_VISITS) break;
        if (ent.isSymbolicLink()) continue;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          stack.push(full);
        } else if (ent.isFile()) {
          try {
            const st = fs.statSync(full);
            count++;
            totalSize += st.size;
            mtimeSum = (mtimeSum + Math.floor(st.mtimeMs)) % Number.MAX_SAFE_INTEGER;
          } catch {
            /* ignore */
          }
        }
      }
    }
  }
  let ledgerSize = 0;
  try {
    ledgerSize = fs.statSync(path.join(mainRoot, `.${slug}`, 'ledger.jsonl')).size;
  } catch {
    ledgerSize = 0;
  }
  return `${count}:${totalSize}:${mtimeSum}:${ledgerSize}`;
}

/**
 * Fast non-symlink stat sum of `boardDir/logs/*.log` (`count:totalSize:mtimeSum`) so live worker log
 * output during long-running turns is detected as real progress by `handleSwarmWait` liveness heartbeats.
 */
export function computeBoardLogsSignature(boardDir) {
  if (!boardDir) return '0:0:0';
  const logsDir = path.join(boardDir, 'logs');
  let dirSt;
  try {
    dirSt = fs.lstatSync(logsDir);
  } catch {
    return '0:0:0';
  }
  if (!dirSt || dirSt.isSymbolicLink() || !dirSt.isDirectory()) return '0:0:0';
  let entries;
  try {
    entries = fs.readdirSync(logsDir, { withFileTypes: true });
  } catch {
    return '0:0:0';
  }
  let count = 0;
  let totalSize = 0;
  let mtimeSum = 0;
  for (const ent of entries) {
    if (!ent.name.endsWith('.log') || ent.isSymbolicLink()) continue;
    const full = path.join(logsDir, ent.name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink() || !st.isFile()) continue;
      count++;
      totalSize += st.size;
      mtimeSum = (mtimeSum + Math.floor(st.mtimeMs)) % Number.MAX_SAFE_INTEGER;
    } catch {
      /* ignore transient log removal */
    }
  }
  return `${count}:${totalSize}:${mtimeSum}`;
}

export function hasPendingUnfrozenCliWakeups({ mainRoot, slug = pluginSlug(), boardDir, roster = null }) {
  return scanRunnable({ mainRoot, boardDir, roster,
    isFrozen: name => isWorkerFrozenByGovernance(mainRoot, name, slug) }).length > 0;
}

function classifyReactorWave({ boardDir, mainRoot, slug, headBefore, progressChanged }) {
  const { messages: posted } = readMessageWindow(boardDir, { since: headBefore });
  if (posted.length === 0) return 'idle';
  if (progressChanged) return 'progress';
  for (const m of posted) {
    const text = String(m.text || '');
    const agent = String(m.agent || '').toLowerCase();
    if (m.kind === 'experiment' || agent === USER_LIAISON_NAME || agent === 'coordinator' || agent === 'orchestrator') return 'progress';
    if (m.roundStatus || m.done === true || /\[done\]/i.test(text) || TERMINAL_STATUS_RE.test(text)) return 'progress';
    if (/KICKOFF_READY|AWAITING_USER_DECISION|USER_DECISION_REQUIRED|RETRO_APPROVAL_REQUIRED|MILESTONE_READY/i.test(text)) {
      return 'progress';
    }
  }
  const projState = readProjectConfig(mainRoot, slug);
  if (
    projState.exists &&
    !projState.corrupt &&
    (isUserDecisionPending(projState.project) || isRetroApprovalPending(projState.project))
  ) {
    return 'progress';
  }
  return 'chatter';
}

function queueControllerConvergenceNudge(boardDir) {
  withBoardLock(boardDir, () => {
    const roster = readBoardRoster(boardDir);
    const ctrl = roster.members[CLUSTER_CONTROLLER_NAME];
    if (ctrl && ctrl.state !== 'killed') {
      ctrl.pendingConvergenceNudge = CONVERGENCE_NUDGE_TEXT;
      ctrl.updatedAt = new Date().toISOString();
      writeBoardRoster(boardDir, roster);
    }
  });
}

function tripConvergenceBreaker(boardDir, mainRoot = '') {
  withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    const now = new Date().toISOString();
    meta.reactorPaused = true;
    meta.reactorPausedAt = now;
    meta.reactorPausedReason = 'CONVERGENCE_REQUIRED';
    const ccCoordinator = meta.clusterLeaseActive === true ? '' : ' (cc @coordinator)';
    appendBoardMessageUnlocked(boardDir, meta, {
      agent: 'swarm-reactor',
      text: `${CONVERGENCE_REQUIRED_TEXT}${ccCoordinator}`,
      kind: 'post',
    });
  });
  recordSwarmDiagnosticIncident(mainRoot || path.dirname(path.dirname(path.resolve(boardDir))), {
    dimension: 'D4',
    severity: 'P1',
    code: 'INNER_LOOP_CONVERGENCE_BREAKER',
    role: CLUSTER_CONTROLLER_NAME,
    module: 'plugin/hooks/lib-swarm-reactor.mjs:tripConvergenceBreaker',
    humanSummary: '内环连续 8 波纯对话讨论未产生新实验产物或里程碑，已触发防空谈熔断暂停调度器。',
    detail: CONVERGENCE_REQUIRED_TEXT,
    autoProtectionTaken: '已设置 reactorPaused=true 并向 @user-liaison 上报 [CONVERGENCE_REQUIRED] 等待指导',
  });
}

function resolveMaxReactorWaves() {
  const n = Math.floor(Number(process.env.EUREKA_SWARM_MAX_WAVES || DEFAULT_MAX_REACTOR_WAVES));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_REACTOR_WAVES;
}

/**
 * Drains all pending Mode A CLI worker `@mention` turns concurrently across the roster.
 * Safe to await in tests or trigger fire-and-forget from MCP / daemon.
 */
export async function drainReactorPendingTurns({ cwd = process.cwd() } = {}) {
  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const key = process.platform === 'win32' ? mainRoot.toLowerCase() : mainRoot;

  const existing = activeReactorState.get(key);
  if (existing) {
    if (!existing.signal) {
      await existing.promise;
      return drainReactorPendingTurns({ cwd: mainRoot });
    }
    existing.signal();
    return existing.promise;
  }

  const boardDir = boardDirPath(mainRoot, slug);
  const state = { signal: null, promise: null };
  let progressSig, headBefore, pureChatterStreak = 0;
  const onBatch = wave => {
    const head = boardMessageHead(boardDir).head;
    if (wave > 0 && head === headBefore) return true;
    const nextSig = computeEmpiricalProgressSignature(mainRoot, slug, boardDir);
    if (wave > 0) {
      const verdict = classifyReactorWave({ boardDir, mainRoot, slug, headBefore, progressChanged: nextSig !== progressSig });
      if (verdict === 'chatter') pureChatterStreak++;
      else if (verdict === 'progress') pureChatterStreak = 0;
      if (verdict === 'chatter' && pureChatterStreak === CONVERGENCE_NUDGE_STREAK) queueControllerConvergenceNudge(boardDir);
      if (pureChatterStreak >= CONVERGENCE_BREAKER_STREAK) {
        tripConvergenceBreaker(boardDir, mainRoot);
        return false;
      }
    }
    progressSig = nextSig;
    headBefore = head;
    return true;
  };
  state.promise = scheduleReadyTurns({
    mainRoot, boardDir, state, onBatch, maxWaves: resolveMaxReactorWaves(),
    scan: onDeadline => scanRunnable({ mainRoot, boardDir, onDeadline, isFrozen: name => isWorkerFrozenByGovernance(mainRoot, name, slug) }),
    run: name => executeSingleWorkerTurnIfPending(mainRoot, name),
  }).finally(() => activeReactorState.delete(key));
  activeReactorState.set(key, state);
  return state.promise;
}

export function ensureDetachedReactorDaemon(mainRoot) {
  if (readRuntimeControl(mainRoot).mode !== 'running') return;
  const slug = pluginSlug();
  const boardDir = boardDirPath(mainRoot, slug);
  const daemonFile = path.join(boardDir, 'daemon.json');
  if (fs.existsSync(daemonFile)) {
    try {
      const info = JSON.parse(fs.readFileSync(daemonFile, 'utf8'));
      if (info?.pid && isPidAlive(info.pid)) {
        return;
      }
    } catch {
      /* stale daemon.json */
    }
  }

  if (process.env.EUREKA_DISABLE_DETACHED_REACTOR === '1') {
    void drainReactorPendingTurns({ cwd: mainRoot });
    return;
  }

  try {
    const daemonEntryScript = path.join(path.dirname(import.meta.filename), 'swarm-mcp-server.mjs');
    const child = spawn(process.execPath, [daemonEntryScript, 'daemon', '--cwd', mainRoot], {
      cwd: os.tmpdir(),
      env: { ...process.env, EUREKA_SWARM_CONTROL_KEY: undefined },
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    void drainReactorPendingTurns({ cwd: mainRoot });
  }
}

export function triggerReactorForMainRoot(mainRoot, spawnReactorInProcess) {
  if (String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') return;
  if (spawnReactorInProcess || process.env.EUREKA_DISABLE_DETACHED_REACTOR === '1') {
    void drainReactorPendingTurns({ cwd: mainRoot });
  } else {
    ensureDetachedReactorDaemon(mainRoot);
  }
}

export async function runEphemeralReactorDaemon(mainRoot) {
  const slug = pluginSlug();
  const boardDir = boardDirPath(mainRoot, slug);
  fs.mkdirSync(boardDir, { recursive: true });
  const daemonFile = path.join(boardDir, 'daemon.json');
  atomicWriteJson(daemonFile, {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    heartbeatAt: new Date().toISOString(),
  });

  let watcher = null;
  let wakeSignal = null;
  try {
    watcher = fs.watch(boardDir, (_ev, filename) => {
      if (!filename || filename === 'wakeup.seq' || filename === 'messages.jsonl') {
        if (wakeSignal) wakeSignal();
      }
    });
  } catch {
    watcher = null;
  }

  try {
    let idleTicks = 0;
    while (idleTicks < 6) {
      await drainReactorPendingTurns({ cwd: mainRoot });
      const stillWorking = withBoardLock(boardDir, () => {
        const roster = readBoardRoster(boardDir);
        return Object.values(roster.members).some((m) => m.executionMode === 'cli' && m.state === 'working');
      });
      if (stillWorking) {
        idleTicks = 0;
      } else {
        idleTicks++;
      }
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 120);
        wakeSignal = () => {
          clearTimeout(t);
          idleTicks = 0;
          resolve();
        };
      });
    }
  } finally {
    try {
      const cur = JSON.parse(fs.readFileSync(daemonFile, 'utf8'));
      if (cur?.pid === process.pid) fs.rmSync(daemonFile, { force: true });
    } catch {
      /* ignore */
    }
    if (watcher) {
      try {
        watcher.close();
      } catch {
        /* ignore */
      }
    }
  }
}
