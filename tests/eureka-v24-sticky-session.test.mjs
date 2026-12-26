import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { installEurekaSwarm, runEurekaDoctor } from '../install.mjs';
import {
  detectHostDialect,
  encodePromptContextInjection,
  extractPromptHookContext,
} from '../plugin/hooks/lib-hook-adapter.mjs';
import {
  detectExplicitEurekaActivation,
  detectForeignSwarmYield,
  detectStickyOptOut,
  evaluatePrePromptSticky,
  inspectWorkspaceResearchState,
  promoteRecentWorkspaceStickySession,
  readStickySession,
} from '../plugin/hooks/lib-sticky-session.mjs';
import { initProjectWorkspace, requestOrRecordDecision } from '../plugin/hooks/research-ledger-cli.mjs';
import { handleSwarmAction } from '../plugin/hooks/swarm-mcp-server.mjs';
import { uninstallEurekaSwarm } from '../uninstall.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const PRE_PROMPT_HOOK = path.join(PLUGIN_DIR, 'hooks', 'pre-prompt-sticky.mjs');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const SLUG = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8')).name;

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}

function cleanHookEnv(stateDir, extra = {}) {
  const env = {
    ...process.env,
    PLUGIN_ROOT: PLUGIN_DIR,
    SWARM_STATE_ROOT: stateDir,
    EUREKA_SELF_UPDATE_CHECK: '0',
    ...extra,
  };
  const workerKeys = [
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
  for (const k of workerKeys) {
    if (!(k in extra)) delete env[k];
  }
  return env;
}

function runPrePromptCli(payload, { host = '', stateDir, cwd, extraEnv = {} } = {}) {
  const args = host ? ['--host', host] : [];
  const input = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return spawnSync(process.execPath, [PRE_PROMPT_HOOK, ...args], {
    input,
    cwd: cwd || REPO_ROOT,
    env: cleanHookEnv(stateDir, extraEnv),
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('T199: Multi-host prompt dialect detection & wire-schema encoding (Codex/Claude/Antigravity/Gemini/Cursor/VSCode)', () => {
  // 1. Dialect detection
  assert.equal(
    detectHostDialect({ hook_event_name: 'UserPromptSubmit', thread_id: 'thr-1', session_id: 'ses-1', prompt: 'hi' }, []),
    'codex'
  );
  assert.equal(detectHostDialect({ hook_event_name: 'UserPromptSubmit', session_id: 'ses-2', prompt: 'hi' }, []), 'claude');
  assert.equal(detectHostDialect({ hook_event_name: 'BeforeAgent', session_id: 'ses-3', prompt: 'hi' }, []), 'gemini');
  assert.equal(detectHostDialect({ hook_event_name: 'beforeSubmitPrompt', workspace_roots: ['/tmp/ws'] }, []), 'cursor');
  assert.equal(detectHostDialect({ conversationId: 'conv-agy-1', lastUserInput: 'hello' }, []), 'antigravity');

  // 2. Codex structured array prompt extraction & dual thread/session keys
  const extracted = extractPromptHookContext(
    {
      hook_event_name: 'UserPromptSubmit',
      thread_id: 'thread-uuid-1',
      session_id: 'session-uuid-1',
      cwd: '/tmp/proj',
      prompt: [{ type: 'input_text', text: '$eureka-research-swarm 研究长文本推理加速' }],
    },
    ['--host', 'codex']
  );
  assert.equal(extracted.host, 'codex');
  assert.equal(extracted.prompt, '$eureka-research-swarm 研究长文本推理加速');
  assert.deepEqual(extracted.sessionKeys, ['thread-uuid-1', 'session-uuid-1']);

  // 3. Codex & Claude strict wire schema (`additionalProperties: false` -> only hookEventName + additionalContext)
  for (const host of ['codex', 'claude', 'vscode']) {
    const silent = encodePromptContextInjection(host, { inject: false });
    assert.equal(silent.stdout, '');
    assert.equal(silent.exitCode, 0);

    const up = JSON.parse(
      encodePromptContextInjection(host, { inject: true, context: 'auto recall msg', hookEventName: 'UserPromptSubmit' })
        .stdout
    );
    assert.deepEqual(Object.keys(up), ['hookSpecificOutput']);
    assert.deepEqual(Object.keys(up.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName']);
    assert.equal(up.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.equal(up.hookSpecificOutput.additionalContext, 'auto recall msg');

    const ss = JSON.parse(
      encodePromptContextInjection(host, { inject: true, context: 'resumed msg', hookEventName: 'SessionStart' }).stdout
    );
    assert.equal(ss.hookSpecificOutput.hookEventName, 'SessionStart');
  }

  // 4. Antigravity PreInvocation, Gemini BeforeAgent & Cursor wire schemas
  const agy = JSON.parse(encodePromptContextInjection('antigravity', { inject: true, context: 'agy recall' }).stdout);
  assert.equal(agy.injectSteps[0].systemMessage.systemMessage, 'agy recall');
  assert.equal(encodePromptContextInjection('antigravity', { inject: false }).stdout, '{}\n');

  const gem = JSON.parse(
    encodePromptContextInjection('gemini', { inject: true, context: 'gem recall', hookEventName: 'BeforeAgent' }).stdout
  );
  assert.equal(gem.hookSpecificOutput.hookEventName, 'BeforeAgent');
  assert.equal(gem.hookSpecificOutput.additionalContext, 'gem recall');
  assert.equal(encodePromptContextInjection('gemini', { inject: false }).stdout, '{}\n');

  const cur = JSON.parse(encodePromptContextInjection('cursor', { inject: true, context: 'cur recall' }).stdout);
  assert.equal(cur.continue, true);
  assert.equal(cur.additional_context, 'cur recall');
  assert.equal(encodePromptContextInjection('cursor', { inject: false }).stdout, '{"continue":true}\n');
});

test('T200: Same-conversation $eureka-research-swarm sticky recall across Turn 2..N, compaction & session_id rotation', () => {
  const stateDir = makeTmpDir('ers-v24-t200-state-');
  const wsDir = makeTmpDir('ers-v24-t200-ws-');
  try {
    // Turn 1: User invokes `$eureka-research-swarm` in Codex (typing `$e` autocompletes to `$eureka-research-swarm`)
    const turn1 = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-codex-alpha',
        session_id: 'ses-codex-1',
        turn_id: 'turn-1',
        cwd: wsDir,
        prompt: '$eureka-research-swarm 帮我调研 KV Cache 动态剪枝论文',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(turn1.status, 0);
    // Turn 1 itself stays silent (no duplicate skill prompt bloat) while stamping sticky memory
    assert.equal(turn1.stdout, '');

    const saved = readStickySession('codex', ['thr-codex-alpha'], {
      env: { SWARM_STATE_ROOT: stateDir },
      slug: SLUG,
    });
    assert.equal(saved?.active, true);

    // Turn 2: User does NOT mention `$eureka-research-swarm` at all!
    const turn2 = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-codex-alpha',
        session_id: 'ses-codex-1',
        turn_id: 'turn-2',
        cwd: wsDir,
        prompt: '把硬件限制改成单卡 RTX 4090 24GB，顺便接着推进实验设计',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(turn2.status, 0);
    const parsed2 = JSON.parse(turn2.stdout);
    assert.equal(parsed2.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(parsed2.hookSpecificOutput.additionalContext, /session auto-recall/);
    assert.match(parsed2.hookSpecificOutput.additionalContext, /@user-liaison/);
    assert.match(parsed2.hookSpecificOutput.additionalContext, /SKILL\.md/);

    // Turn 3: Context compaction / resume fires `SessionStart` with a rotated `session_id` but same `thread_id`
    const compactTurn = runPrePromptCli(
      {
        hook_event_name: 'SessionStart',
        thread_id: 'thr-codex-alpha',
        session_id: 'ses-codex-after-compact-2',
        cwd: wsDir,
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(compactTurn.status, 0);
    const parsedCompact = JSON.parse(compactTurn.stdout);
    assert.equal(parsedCompact.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(parsedCompact.hookSpecificOutput.additionalContext, /session auto-recall/);

    // Turn 4: Claude Code conversation (`/eureka-research-swarm:swarm` on Turn 1 -> follow-up Topic 2 without slash cmd)
    const claude1 = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'claude-conv-99',
        cwd: wsDir,
        prompt: '/eureka-research-swarm:swarm 验证推测解码加速假设',
      },
      { host: 'claude', stateDir, cwd: wsDir }
    );
    assert.equal(claude1.status, 0);
    assert.equal(claude1.stdout, '');

    const claude2 = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'claude-conv-99',
        cwd: wsDir,
        prompt: '第一个做完了，按同样流程帮我开始第二个课题：MoE 路由负载均衡',
      },
      { host: 'claude', stateDir, cwd: wsDir }
    );
    assert.equal(claude2.status, 0);
    const parsedClaude2 = JSON.parse(claude2.stdout);
    assert.equal(parsedClaude2.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(parsedClaude2.hookSpecificOutput.additionalContext, /Step 0 Smart Intent Triage/);
  } finally {
    rmrf(stateDir);
    rmrf(wsDir);
  }
});

test('T201: Implicit natural-language invocation promotes recent prompt session via swarm dispatch or project-init', () => {
  const stateDir = makeTmpDir('ers-v24-t201-state-');
  const wsDir = makeTmpDir('ers-v24-t201-ws-');
  const savedStateRoot = process.env.SWARM_STATE_ROOT;
  const savedMockRunners = process.env.EUREKA_MOCK_RUNNERS_JSON;
  const savedDisableDetached = process.env.EUREKA_DISABLE_DETACHED_REACTOR;
  try {
    process.env.SWARM_STATE_ROOT = stateDir;
    process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
    process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ claude: false, codex: false, gemini: false });

    // Turn 1: User asks in plain natural language (WITHOUT `$eureka-research-swarm`)
    const turn1 = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-implicit-1',
        session_id: 'ses-implicit-1',
        cwd: wsDir,
        prompt: '帮我系统性复现并改进 FlashAttention-2 的长序列显存瓶颈',
      },
      { host: 'codex', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(turn1.inject, false);
    assert.equal(turn1.reason, 'inactive-session');

    // During Turn 1, foreground agent implicitly triggers `swarm dispatch` (Mode B subagent fallback)
    const disp = handleSwarmAction({
      cwd: wsDir,
      action: 'dispatch',
      title: 'FlashAttention-2 Memory Study',
      message: 'Start Phase 0 literature reconnaissance',
    });
    assert.equal(disp.ok, true);

    // Release lease via handover (simulating Topic 1 completion) so only session stickiness remains
    const ho = handleSwarmAction({ cwd: wsDir, action: 'handover', active: false, note: 'done topic 1' });
    assert.equal(ho.clusterLeaseActive, false);

    // Turn 2: User asks a follow-up in the SAME chat without `$e` -> promoted sticky session recalls!
    const turn2 = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-implicit-1',
        session_id: 'ses-implicit-1',
        cwd: wsDir,
        prompt: '很好，接下来我们继续测试稀疏注意力切口',
      },
      { host: 'codex', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(turn2.inject, true);
    assert.equal(turn2.stickyActive, true);
    assert.match(turn2.context, /session auto-recall/);

    // Also verify `research-ledger-cli.mjs project-init` subprocess promotes recent prompt session
    const wsDir2 = makeTmpDir('ers-v24-t201-ws2-');
    try {
      evaluatePrePromptSticky(
        {
          hook_event_name: 'UserPromptSubmit',
          session_id: 'ses-ledger-init-1',
          cwd: wsDir2,
          prompt: '开一个分布式一致性证明的新课题',
        },
        { host: 'claude', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
      );
      const initRun = spawnSync(
        process.execPath,
        [
          LEDGER_CLI,
          'project-init',
          '--cwd',
          wsDir2,
          '--domain',
          'systems-net',
          '--title',
          'Raft Consensus Proof',
          '--auto-approve-kickoff',
          'true',
          '--json',
        ],
        { env: cleanHookEnv(stateDir), encoding: 'utf8', windowsHide: true }
      );
      assert.equal(initRun.status, 0, initRun.stderr);
      const promoted = readStickySession('claude', ['ses-ledger-init-1'], {
        env: cleanHookEnv(stateDir),
        slug: SLUG,
      });
      assert.equal(promoted?.active, true);
      assert.equal(promoted?.activatedBy, 'ledger:project-init');
    } finally {
      rmrf(wsDir2);
    }
  } finally {
    if (savedStateRoot === undefined) delete process.env.SWARM_STATE_ROOT;
    else process.env.SWARM_STATE_ROOT = savedStateRoot;
    if (savedMockRunners === undefined) delete process.env.EUREKA_MOCK_RUNNERS_JSON;
    else process.env.EUREKA_MOCK_RUNNERS_JSON = savedMockRunners;
    if (savedDisableDetached === undefined) delete process.env.EUREKA_DISABLE_DETACHED_REACTOR;
    else process.env.EUREKA_DISABLE_DETACHED_REACTOR = savedDisableDetached;
    rmrf(stateDir);
    rmrf(wsDir);
  }
});

test('T202: Live pending-gate context injection (KICKOFF_PENDING & subagent AWAITING_USER_DECISION DEC-001)', () => {
  const stateDir = makeTmpDir('ers-v24-t202-state-');
  const wsDir = makeTmpDir('ers-v24-t202-ws-');
  const savedStateRoot = process.env.SWARM_STATE_ROOT;
  try {
    process.env.SWARM_STATE_ROOT = stateDir;

    // 1. Initialize interactive project with kickoff required (`KICKOFF_PENDING`)
    initProjectWorkspace({
      cwd: wsDir,
      mode: 'greenfield',
      csDomain: 'ai-ml',
      preset: 'lite',
      topic: 'T1',
      title: 'Long-Context KV Compression',
      requireKickoff: true,
      interactionMode: 'interactive',
    });

    const stKickoff = inspectWorkspaceResearchState(wsDir, SLUG);
    assert.equal(stKickoff.phaseStatus, 'KICKOFF_PENDING');
    assert.equal(stKickoff.hasActiveGateOrLease, true);

    // User replies "确认开题" without `$e` -> receives exact `kickoff approve` instruction
    const kickoffTurn = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-gate-1',
        cwd: wsDir,
        prompt: '确认开题，按方案 A 推进',
      },
      { host: 'codex', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(kickoffTurn.inject, true);
    assert.equal(kickoffTurn.phaseStatus, 'KICKOFF_PENDING');
    assert.match(kickoffTurn.context, /kickoff approve/);
    assert.match(kickoffTurn.context, /work\/PORTFOLIO\.md/);

    // 2. Approve kickoff, then simulate subagent hitting roadblock -> `DECISION_BRIEF.md` (`DEC-001`)
    const approveKickoff = spawnSync(
      process.execPath,
      [LEDGER_CLI, 'kickoff', 'approve', '--cwd', wsDir, '--auto-create-stub', 'false', '--json'],
      { env: cleanHookEnv(stateDir), encoding: 'utf8', windowsHide: true }
    );
    // Write minimal clean PORTFOLIO.md first if required by kickoff approve
    if (approveKickoff.status !== 0) {
      fs.mkdirSync(path.join(wsDir, 'work'), { recursive: true });
      fs.writeFileSync(
        path.join(wsDir, 'work', 'PORTFOLIO.md'),
        '# 开题调研与作战简报\n\n## 课题方向\n聚焦单卡 24G 长文本推理加速。\n\n## 活路线声明\n遇实测证伪随时吹哨调整。\n',
        'utf8'
      );
      const retry = spawnSync(process.execPath, [LEDGER_CLI, 'kickoff', 'approve', '--cwd', wsDir, '--json'], {
        env: cleanHookEnv(stateDir),
        encoding: 'utf8',
        windowsHide: true,
      });
      assert.equal(retry.status, 0, retry.stderr);
    }

    fs.mkdirSync(path.join(wsDir, 'work', 'experiments'), { recursive: true });
    fs.writeFileSync(path.join(wsDir, 'work', 'experiments', 'oom.log'), 'CUDA out of memory at 32k context\n', 'utf8');

    const dec = requestOrRecordDecision({
      cwd: wsDir,
      kind: 'TACTICAL_PIVOT',
      topic: 'T1',
      round: 1,
      title: '显存峰值超 24G <script> 需切免训切口',
      originalPlan: '在 32k 长度微调动态门控头',
      finding: '单卡 24G 在 16k 即显存溢出',
      evidenceRefs: 'work/experiments/oom.log',
      options: JSON.stringify([
        { id: 'A', label: '改用梯度检查点硬跑微调', pros: '保留原设想', cons: '耗时翻 3 倍' },
        { id: 'B', label: '切换免训练注意力头筛选切口', pros: '24G 轻松跑通 64k', cons: '需重锁一组基线' },
        { id: 'C', label: '缩减评测长度到 8k', pros: '改动最小', cons: '说服力下降' },
      ]),
      recommended: 'B',
    });
    assert.equal(dec.userDecisionRequired, true);
    assert.equal(dec.decisionId, 'DEC-001');

    // User replies simply "选 B" without typing `$eureka-research-swarm`!
    const decTurn = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-gate-1',
        cwd: path.join(wsDir, 'work', 'experiments'), // even from a subdirectory!
        prompt: '选 B，顺便问下重锁基线大概要几分钟？',
      },
      { host: 'codex', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(decTurn.inject, true);
    assert.equal(decTurn.phaseStatus, 'AWAITING_USER_DECISION');
    assert.equal(decTurn.decisionId, 'DEC-001');
    assert.match(decTurn.context, /DEC-001/);
    assert.match(decTurn.context, /decision approve/);
    assert.match(decTurn.context, /--id DEC-001/);
    assert.doesNotMatch(decTurn.context, /<script>/); // angle brackets sanitized!
  } finally {
    if (savedStateRoot === undefined) delete process.env.SWARM_STATE_ROOT;
    else process.env.SWARM_STATE_ROOT = savedStateRoot;
    rmrf(stateDir);
    rmrf(wsDir);
  }
});

test('T203: Non-intrusion & zero-trust guardrails (ordinary chats, background workers, foreign swarms, user opt-out)', () => {
  const stateDir = makeTmpDir('ers-v24-t203-state-');
  const wsDir = makeTmpDir('ers-v24-t203-ws-');
  try {
    // 1. Prompt classifier unit checks
    assert.equal(detectExplicitEurekaActivation('$eureka-research-swarm 跑实验', SLUG), true);
    assert.equal(detectExplicitEurekaActivation('/eureka-research-swarm:swarm start', SLUG), true);
    assert.equal(detectExplicitEurekaActivation('退出 eureka-research-swarm', SLUG), false);
    assert.equal(detectStickyOptOut('后面不用科研 swarm 了，我自己改文档', SLUG), true);
    assert.equal(detectStickyOptOut('eureka sticky off', SLUG), true);
    assert.equal(detectForeignSwarmYield('$gstack-review 帮我审一下 PR', SLUG), true);
    assert.equal(detectForeignSwarmYield('/swarm 使用 gstack-swarm 开发前端', SLUG), true);
    assert.equal(detectForeignSwarmYield('/swarm 启动 eureka-research-swarm 跑课题', SLUG), false);

    // 2. Ordinary coding conversation (never activated Eureka) -> 100% silent
    const normalTurn = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-normal-web',
        cwd: wsDir,
        prompt: '帮我写一个防抖的 React 搜索框组件',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(normalTurn.status, 0);
    assert.equal(normalTurn.stdout, '');

    // 3. Activate sticky session, then verify background workers NEVER receive @user-liaison injection
    runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '$eureka-research-swarm 启动课题',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );

    const workerByEnv = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: 'Execute inner-loop literature check',
      },
      {
        host: 'codex',
        stateDir,
        cwd: wsDir,
        extraEnv: { EUREKA_SWARM_WORKER_MODE: 'cli', EUREKA_SWARM_ROLE: 'res-controller' },
      }
    );
    assert.equal(workerByEnv.stdout, '');

    const workerByAgentType = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'thr-mixed-1',
        agent_type: 'eureka-research-swarm:res-specialist-1',
        cwd: wsDir,
        prompt: 'Run branch b1',
      },
      { host: 'claude', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(workerByAgentType.inject, false);
    assert.equal(workerByAgentType.worker, true);

    const workerByEnvelope = evaluatePrePromptSticky(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '[swarm:eureka-research-swarm] You are @res-librarian. Audit recent papers.',
      },
      { host: 'codex', env: cleanHookEnv(stateDir), pluginDir: PLUGIN_DIR }
    );
    assert.equal(workerByEnvelope.inject, false);

    // 4. Foreign swarm yield ($gstack-review) yields on that turn, WITHOUT erasing sticky memory for next turn!
    const foreignTurn = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '$gstack-review 顺手审查一下周边脚本 diff',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(foreignTurn.stdout, '');

    const backToResearch = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '回到刚才的科研课题，看看开题报告好了没',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.match(backToResearch.stdout, /session auto-recall/);

    // 5. Explicit user opt-out deactivates sticky session cleanly until re-invoked
    const optOutTurn = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '退出科研 swarm，接下来我们聊点普通脚本',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(optOutTurn.stdout, '');

    const afterOptOut = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '帮我把 README 里的错别字改一下',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.equal(afterOptOut.stdout, '');

    // Re-invoking `$eureka-research-swarm` later in the same chat turns sticky memory back on
    runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '$eureka-research-swarm 重新启动新课题',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    const reActivatedNextTurn = runPrePromptCli(
      {
        hook_event_name: 'UserPromptSubmit',
        thread_id: 'thr-mixed-1',
        cwd: wsDir,
        prompt: '继续推进这个新课题',
      },
      { host: 'codex', stateDir, cwd: wsDir }
    );
    assert.match(reActivatedNextTurn.stdout, /session auto-recall/);
  } finally {
    rmrf(stateDir);
    rmrf(wsDir);
  }
});

test('T204: Fail-open prompt hook safety & full 10-host install / doctor / lossless uninstall lifecycle for pre-prompt-sticky', () => {
  const stateDir = makeTmpDir('ers-v24-t204-state-');
  const fakeHome = makeTmpDir('ers-v24-t204-home-');
  const fakeWs = makeTmpDir('ers-v24-t204-ws-');
  try {
    // 1. Empty stdin, malformed JSON, and non-object JSON must exit 0 cleanly without blocking user chat
    for (const badInput of ['', '{corrupt-json', '["not-an-object"]', '42']) {
      const codexRes = runPrePromptCli(badInput, { host: 'codex', stateDir });
      assert.equal(codexRes.status, 0);
      assert.equal(codexRes.stdout, '');

      const agyRes = runPrePromptCli(badInput, { host: 'antigravity', stateDir });
      assert.equal(agyRes.status, 0);
      assert.equal(agyRes.stdout, '{}\n');
    }

    // 2. Seed pre-existing user hooks in Codex (`~/.codex/hooks.json`), install all targets, verify doctor & lossless uninstall
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });
    const preCodexHooks = {
      hooks: {
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo user-custom-hook', timeout: 5 }] }],
      },
    };
    fs.writeFileSync(path.join(fakeHome, '.codex', 'hooks.json'), JSON.stringify(preCodexHooks, null, 2), 'utf8');

    const installed = installEurekaSwarm({
      pluginDir: PLUGIN_DIR,
      homeDir: fakeHome,
      targets: 'all',
      skipTests: true,
    });
    assert.equal(installed.ok, true);
    assert.equal(installed.version, JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version);

    const codexHooksAfter = JSON.parse(fs.readFileSync(path.join(fakeHome, '.codex', 'hooks.json'), 'utf8'));
    assert.equal(codexHooksAfter.hooks.UserPromptSubmit.length, 2);
    assert.equal(codexHooksAfter.hooks.UserPromptSubmit[0].hooks[0].command, 'echo user-custom-hook');
    assert.match(codexHooksAfter.hooks.UserPromptSubmit[1].hooks[0].commandWindows, /pre-prompt-sticky\.mjs/);
    assert.equal(codexHooksAfter.hooks.SessionStart[0].matcher, 'resume|compact');

    const doctor = runEurekaDoctor({ pluginDir: PLUGIN_DIR, homeDir: fakeHome });
    assert.equal(doctor.ok, true, JSON.stringify(doctor.checks, null, 2));

    const uninstalled = uninstallEurekaSwarm({ pluginDir: PLUGIN_DIR, homeDir: fakeHome });
    assert.equal(uninstalled.ok, true);
    const codexHooksRestored = JSON.parse(fs.readFileSync(path.join(fakeHome, '.codex', 'hooks.json'), 'utf8'));
    assert.deepEqual(codexHooksRestored, preCodexHooks);
  } finally {
    rmrf(stateDir);
    rmrf(fakeHome);
    rmrf(fakeWs);
  }
});
