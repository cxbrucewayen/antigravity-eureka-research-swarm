import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { installEurekaSwarm, runEurekaDoctor } from '../install.mjs';
import {
  SUPPORTED_HOSTS,
  buildAllHostConfigs,
  parseSkillFrontmatter,
  readPluginMetadata,
  sanitizePlainObject,
  stripCodexConfigToml,
} from '../scripts/host-adapters.mjs';
import { scaffoldSwarm } from '../scripts/scaffold.mjs';
import { validatePlugin } from '../scripts/validate-plugin.mjs';
import { uninstallEurekaSwarm } from '../uninstall.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const INSTALL_CLI = path.join(REPO_ROOT, 'install.mjs');
const UNINSTALL_CLI = path.join(REPO_ROOT, 'uninstall.mjs');
const META = readPluginMetadata(PLUGIN_DIR);
const SLUG = META.slug;
const BOARD_MCP = `${SLUG}-board`;

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNodeScript(scriptPath, args = [], opts = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: opts.cwd || REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...(opts.env || {}) },
  });
}

test('T123. [v2.0 Host Adapters] Pure thin-shell builders enforce exact 9-host MCP, hook, timeout, openai.yaml, and readonly contracts', () => {
  const cfg = buildAllHostConfigs({
    pluginDir: PLUGIN_DIR,
    runtimeDir: '/opt/runtime',
    homeDir: '/opt/home',
    workspaceDir: '/opt/ws',
  });

  assert.equal(SUPPORTED_HOSTS.length, 10);
  assert.equal(cfg.antigravity.mountsPortableMcp, false);

  // Claude Code: 10s timeout, Write|Edit|MultiEdit|NotebookEdit + Stop + SubagentStop, EUREKA_HOST_CLI=claude
  const claudeMcp = cfg.claude.mcpJson.mcpServers[BOARD_MCP];
  assert.equal(claudeMcp.command, 'node');
  assert.match(claudeMcp.args[0], /\/hooks\/swarm-mcp-server\.mjs$/);
  assert.equal(claudeMcp.args[1], '--mcp');
  assert.equal(claudeMcp.env.EUREKA_HOST_CLI, 'claude');
  assert.equal(cfg.claude.hooksJson.hooks.PreToolUse[0].matcher, 'Write|Edit|MultiEdit|NotebookEdit');
  assert.equal(cfg.claude.hooksJson.hooks.PreToolUse[0].hooks[0].timeout, 10);
  assert.match(cfg.claude.hooksJson.hooks.PreToolUse[0].hooks[0].command, /pre-tool-write\.mjs" --host claude$/);
  assert.match(cfg.claude.hooksJson.hooks.Stop[0].hooks[0].command, /stop-gate\.mjs" --host claude$/);
  assert.match(cfg.claude.hooksJson.hooks.SubagentStop[0].hooks[0].command, /stop-gate\.mjs" --host claude$/);
  // v2.3: PreToolUse[1] Bash lease guard (PreToolUse[0] write guard above stays unchanged)
  assert.equal(cfg.claude.hooksJson.hooks.PreToolUse.length, 2);
  assert.equal(cfg.claude.hooksJson.hooks.PreToolUse[1].matcher, 'Bash');
  assert.equal(cfg.claude.hooksJson.hooks.PreToolUse[1].hooks[0].timeout, 10);
  assert.match(cfg.claude.hooksJson.hooks.PreToolUse[1].hooks[0].command, /pre-tool-bash\.mjs" --host claude$/);
  assert.ok(cfg.claude.hookCommands.some((c) => /pre-tool-bash\.mjs" --host claude$/.test(c)));
  assert.equal(Object.keys(cfg.claude.agents).length, 19);
  assert.ok(cfg.claude.agents['res-curator.md']);
  assert.ok(cfg.claude.agents['res-controller.md']);
  assert.ok(cfg.claude.agents['res-visualizer.md']);
  assert.ok(cfg.claude.agents['res-art-critic.md']);
  assert.ok(cfg.claude.agents['res-illustrator.md']);
  assert.ok(cfg.claude.agents['res-theorist.md']);
  assert.match(cfg.claude.commandSwarmMd, /RETRO_REPORT\.md/);
  assert.match(cfg.claude.commandSwarmMd, /DIRECT_HANDLE/);

  // Codex CLI: TOML section, apply_patch|Edit|Write + commandWindows, 19 specialist openai.yaml false vs orchestrator true
  assert.match(cfg.codex.tomlBlock, new RegExp(`\\[mcp_servers\\."${BOARD_MCP}"\\]`));
  assert.match(cfg.codex.tomlBlock, /EUREKA_HOST_CLI = "codex"/);
  assert.match(cfg.codex.tomlBlock, /^tool_timeout_sec = 1800$/m);
  assert.match(cfg.codex.tomlBlock, /"EUREKA_SWARM_TURN_TOKEN"/);
  assert.equal(cfg.codex.hooksJson.hooks.PreToolUse[0].matcher, 'apply_patch|Edit|Write');
  assert.match(cfg.codex.hooksJson.hooks.PreToolUse[0].hooks[0].commandWindows, /pre-tool-write\.mjs" --host codex$/);
  assert.equal(cfg.codex.hooksJson.hooks.PreToolUse.length, 2);
  assert.equal(cfg.codex.hooksJson.hooks.PreToolUse[1].matcher, 'Bash|exec_command|shell|shell_command|local_shell');
  assert.equal(cfg.codex.hooksJson.hooks.PreToolUse[1].hooks[0].timeout, 10);
  assert.match(cfg.codex.hooksJson.hooks.PreToolUse[1].hooks[0].command, /pre-tool-bash\.mjs" --host codex$/);
  assert.match(cfg.codex.hooksJson.hooks.PreToolUse[1].hooks[0].commandWindows, /pre-tool-bash\.mjs" --host codex$/);
  assert.ok(cfg.codex.hookCommands.some((c) => /pre-tool-bash\.mjs" --host codex$/.test(c)));
  assert.match(cfg.codex.openAiYamls[SLUG], /allow_implicit_invocation:\s*true/);
  const specialistSkills = cfg.meta.skills.filter((s) => !s.isOrchestrator);
  assert.equal(specialistSkills.length, 19);
  for (const sk of specialistSkills) {
    assert.match(cfg.codex.openAiYamls[sk.folderName], /allow_implicit_invocation:\s*false/);
  }

  // Gemini CLI: BeforeTool (write_file|replace) + AfterAgent, strictly 15000ms timeout
  const gemMcp = cfg.gemini.extensionJson.mcpServers[BOARD_MCP];
  assert.equal(gemMcp.env.EUREKA_HOST_CLI, 'gemini');
  assert.equal(cfg.gemini.hooksJson.hooks.BeforeTool[0].matcher, 'write_file|replace');
  assert.equal(cfg.gemini.hooksJson.hooks.BeforeTool[0].hooks[0].timeout, 15000);
  assert.equal(cfg.gemini.hooksJson.hooks.AfterAgent[0].hooks[0].timeout, 15000);
  assert.match(cfg.gemini.commandToml, /\{\{args\}\}/);

  // Cursor: version 1, failClosed: true, res-reviewer readonly: true
  assert.equal(cfg.cursor.hooksJson.version, 1);
  assert.equal(cfg.cursor.hooksJson.hooks.preToolUse[0].failClosed, true);
  assert.match(cfg.cursor.agents['res-reviewer.md'], /readonly:\s*true/);
  assert.match(cfg.cursor.agents['res-art-critic.md'], /readonly:\s*true/);
  assert.match(cfg.cursor.agents['res-visualizer.md'], /readonly:\s*false/);
  assert.match(cfg.cursor.agents['res-illustrator.md'], /readonly:\s*false/);
  assert.match(cfg.cursor.agents['res-specialist.md'], /readonly:\s*false/);

  // VS Code ("servers"), Windsurf (pre_write_code), OpenCode ("mcp" + local array + environment), Roo (.roomodes)
  assert.ok(cfg.vscode.mcpJson.servers[BOARD_MCP]);
  assert.equal(Object.hasOwn(cfg.vscode.mcpJson, 'mcpServers'), false);
  assert.match(cfg.windsurf.hooksJson.hooks.pre_write_code[0].command, /pre-tool-write\.mjs" --host windsurf$/);
  const oc = cfg.opencode.opencodeJson.mcp[BOARD_MCP];
  assert.equal(oc.type, 'local');
  assert.equal(Array.isArray(oc.command), true);
  assert.equal(oc.command[0], 'node');
  assert.equal(oc.command[2], '--mcp');
  assert.equal(oc.environment.EUREKA_HOST, 'opencode');
  assert.equal(cfg.roo.roomodesJson.customModes.length, 19);
});

test('T124. [v2.0 Auto-Scan Installer] Default install auto-detects sandbox hosts, keeps Antigravity pure, and never touches ~/.gemini/settings.json', () => {
  const tmpHome = makeTmpDir('eureka-t124-home-');
  try {
    // Seed detected host markers + a sentinel ~/.gemini/settings.json
    fs.mkdirSync(path.join(tmpHome, '.gemini', 'config'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.gemini', 'extensions'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.cursor'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.agents'), { recursive: true });

    const geminiSettingsPath = path.join(tmpHome, '.gemini', 'settings.json');
    const sentinelSettings = '{"model":"gemini-2.5-pro","theme":"Default"}\n';
    fs.writeFileSync(geminiSettingsPath, sentinelSettings, 'utf8');

    const cli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--skip-tests', '--json']);
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);
    const out = JSON.parse(cli.stdout);
    assert.equal(out.ok, true);
    assert.deepEqual(out.installedTargets, ['antigravity', 'claude', 'codex', 'gemini', 'cursor', 'agents']);

    // 1. Antigravity plugin is a pure copy with NO inner symlinks and NO mcp_config.json
    const agyDir = path.join(tmpHome, '.gemini', 'config', 'plugins', SLUG);
    assert.equal(fs.existsSync(path.join(agyDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(agyDir, 'mcp_config.json')), false);
    assert.equal(fs.lstatSync(path.join(agyDir, 'skills')).isSymbolicLink(), false);
    assert.equal(fs.lstatSync(path.join(agyDir, 'hooks')).isSymbolicLink(), false);

    // 2. ~/.gemini/settings.json is byte-for-byte untouched!
    assert.equal(fs.readFileSync(geminiSettingsPath, 'utf8'), sentinelSettings);
    assert.equal(fs.existsSync(`${geminiSettingsPath}.eureka.bak`), false);

    // 3. Gemini CLI is isolated inside ~/.gemini/extensions/<slug>/
    assert.equal(fs.existsSync(path.join(tmpHome, '.gemini', 'extensions', SLUG, 'gemini-extension.json')), true);
    assert.equal(fs.existsSync(path.join(tmpHome, `.${SLUG}`, 'install-receipt.json')), true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('T125. [v2.0 Side-by-Side Invariant] Every installed host shell preserves skills/ & hooks/ side-by-side so ../../hooks/ resolves 100%', async () => {
  const tmpHome = makeTmpDir('eureka-t125-home-');
  const tmpWs = makeTmpDir('eureka-t125-ws-');
  try {
    installEurekaSwarm({ homeDir: tmpHome, targets: 'all', skipTests: true });
    installEurekaSwarm({ homeDir: tmpHome, workspaceDir: tmpWs, skipTests: true });

    const shellRoots = [
      path.join(tmpHome, `.${SLUG}`, 'runtime'),
      path.join(tmpHome, '.gemini', 'config', 'plugins', SLUG),
      path.join(tmpHome, `.${SLUG}`, 'hosts', 'claude'),
      path.join(tmpHome, `.${SLUG}`, 'hosts', 'codex'),
      path.join(tmpHome, '.codex'),
      path.join(tmpHome, '.gemini', 'extensions', SLUG),
      path.join(tmpHome, '.cursor'),
      path.join(tmpHome, '.agents'),
      path.join(tmpHome, '.copilot'),
      path.join(tmpHome, '.codeium', 'windsurf'),
      path.join(tmpHome, '.config', 'opencode'),
      path.join(tmpHome, '.roo'),
      path.join(tmpWs, '.agents'),
      path.join(tmpWs, '.agents', 'plugins', SLUG),
      path.join(tmpWs, '.cursor'),
    ];

    for (const root of shellRoots) {
      const leadSkillMd = path.join(root, 'skills', `${SLUG}-lead`, 'SKILL.md');
      assert.equal(fs.existsSync(leadSkillMd), true, `Missing SKILL.md under ${root}`);
      const pluginRootFromSkill = path.resolve(path.dirname(leadSkillMd), '..', '..');
      assert.equal(
        fs.existsSync(path.join(pluginRootFromSkill, 'hooks', 'pre-tool-write.mjs')),
        true,
        `../../hooks/pre-tool-write.mjs failed from ${leadSkillMd}`
      );
      assert.equal(
        fs.existsSync(path.join(pluginRootFromSkill, 'hooks', 'research-ledger-cli.mjs')),
        true,
        `../../hooks/research-ledger-cli.mjs failed from ${leadSkillMd}`
      );
    }

    // Real cross-lane execution across Claude shell (.claude-plugin/plugin.json) & junctioned .agents/hooks/
    const claudeSwarmCli = path.join(tmpHome, `.${SLUG}`, 'hosts', 'claude', 'hooks', 'swarm-mcp-server.mjs');
    const claudeStatus = runNodeScript(claudeSwarmCli, ['status', '--cwd', tmpWs], { cwd: tmpWs });
    assert.equal(claudeStatus.status, 0, claudeStatus.stderr || claudeStatus.stdout);
    assert.equal(JSON.parse(claudeStatus.stdout).open_board, `[Eureka Swarm Board] .${SLUG}/board/messages.jsonl`);

    const agentsLedgerCli = path.join(tmpWs, '.agents', 'hooks', 'research-ledger-cli.mjs');
    const wsInit = runNodeScript(
      agentsLedgerCli,
      ['project-init', '--cwd', tmpWs, '--mode', 'greenfield', '--domain', 'ai-ml', '--preset', 'lite', '--topic', 'T1', '--title', 'T125', '--auto-approve-kickoff', '--json'],
      { cwd: tmpWs }
    );
    assert.equal(wsInit.status, 0, wsInit.stderr || wsInit.stdout);
    assert.equal(JSON.parse(wsInit.stdout).ok, true);

    // Real dynamic import & execution of generated OpenCode eureka-guard.js plugin
    const guardUrl = pathToFileURL(path.join(tmpWs, '.opencode', 'plugins', 'eureka-guard.js')).href;
    const guardMod = await import(guardUrl);
    const prevRole = process.env.EUREKA_SWARM_ROLE;
    process.env.EUREKA_SWARM_ROLE = 'res-reviewer';
    try {
      const guardInstance = await guardMod.default({ directory: tmpWs });
      await assert.rejects(
        () => guardInstance['tool.execute.before']({ tool: 'write' }, { args: { filePath: path.join(tmpWs, 'work', 'deliverables', 'bad.md') } }),
        /Zero-Trust Verifier Guard/
      );
    } finally {
      if (prevRole === undefined) delete process.env.EUREKA_SWARM_ROLE;
      else process.env.EUREKA_SWARM_ROLE = prevRole;
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('T126. [v2.0 Incremental Merge & Idempotency] Preserves user settings, creates .eureka.bak once, coexists with other Swarm hooks, and avoids duplicates on re-install', () => {
  const tmpHome = makeTmpDir('eureka-t126-home-');
  try {
    fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.cursor'), { recursive: true });

    const origClaudeSettings = JSON.stringify(
      {
        permissions: { allow: ['Read'] },
        enabledPlugins: { 'accept-paper-swarm@local': true },
      },
      null,
      2
    ) + '\n';
    const claudeSettingsPath = path.join(tmpHome, '.claude', 'settings.json');
    fs.writeFileSync(claudeSettingsPath, origClaudeSettings, 'utf8');

    const origCodexToml = [
      '# Personal Codex Config',
      'model = "gpt-5.4"',
      '',
      '[mcp_servers.user_postgres]',
      'command = "npx"',
      'args = ["-y", "pg-mcp"]',
      '',
    ].join('\n');
    const codexTomlPath = path.join(tmpHome, '.codex', 'config.toml');
    fs.writeFileSync(codexTomlPath, origCodexToml, 'utf8');

    const origCodexHooks = JSON.stringify(
      {
        hooks: {
          PreToolUse: [
            {
              matcher: 'apply_patch|Edit|Write',
              hooks: [{ type: 'command', command: 'node "/opt/accept-paper-swarm/hooks/pre-tool-write.mjs" --host codex', timeout: 10 }],
            },
          ],
        },
      },
      null,
      2
    ) + '\n';
    const codexHooksPath = path.join(tmpHome, '.codex', 'hooks.json');
    fs.writeFileSync(codexHooksPath, origCodexHooks, 'utf8');

    // Run install TWICE to verify idempotency and backup immutability
    installEurekaSwarm({ homeDir: tmpHome, targets: 'claude,codex,cursor', skipTests: true });
    installEurekaSwarm({ homeDir: tmpHome, targets: 'claude,codex,cursor', skipTests: true });

    // 1. Original .eureka.bak files retain exact pre-Eureka user content
    assert.equal(fs.readFileSync(`${claudeSettingsPath}.eureka.bak`, 'utf8'), origClaudeSettings);
    assert.equal(fs.readFileSync(`${codexTomlPath}.eureka.bak`, 'utf8'), origCodexToml);
    assert.equal(fs.readFileSync(`${codexHooksPath}.eureka.bak`, 'utf8'), origCodexHooks);

    // 2. Claude settings preserved user keys + added Eureka plugin
    const mergedClaude = JSON.parse(fs.readFileSync(claudeSettingsPath, 'utf8'));
    assert.deepEqual(mergedClaude.permissions, { allow: ['Read'] });
    assert.equal(mergedClaude.enabledPlugins['accept-paper-swarm@local'], true);
    assert.equal(mergedClaude.enabledPlugins[`${SLUG}@${SLUG}-local`], true);

    // 3. Codex config.toml preserved user_postgres & model, with exactly 1 Eureka block
    const mergedToml = fs.readFileSync(codexTomlPath, 'utf8');
    assert.match(mergedToml, /model = "gpt-5\.4"/);
    assert.match(mergedToml, /\[mcp_servers\.user_postgres\]/);
    const occurrences = mergedToml.split(`[mcp_servers."${BOARD_MCP}"]`).length - 1;
    assert.equal(occurrences, 1, 'Expected exactly 1 managed TOML section after double install');

    // 4. Codex hooks.json preserved accept-paper-swarm hook + added exactly 1 Eureka write group + 1 v2.3 Bash lease group
    const mergedHooks = JSON.parse(fs.readFileSync(codexHooksPath, 'utf8'));
    assert.equal(mergedHooks.hooks.PreToolUse.length, 3);
    assert.match(mergedHooks.hooks.PreToolUse[0].hooks[0].command, /accept-paper-swarm/);
    assert.match(mergedHooks.hooks.PreToolUse[1].hooks[0].command, new RegExp(SLUG));
    assert.equal(mergedHooks.hooks.PreToolUse[2].matcher, 'Bash|exec_command|shell|shell_command|local_shell');
    assert.match(mergedHooks.hooks.PreToolUse[2].hooks[0].command, /pre-tool-bash\.mjs" --host codex$/);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('T127. [v2.0 Workspace IDE Shells] --workspace merges VS Code "servers", Windsurf workflows, OpenCode "mcp", and Roo .roomodes cleanly', () => {
  const tmpHome = makeTmpDir('eureka-t127-home-');
  const tmpWs = makeTmpDir('eureka-t127-ws-');
  try {
    fs.mkdirSync(path.join(tmpWs, '.vscode'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpWs, '.vscode', 'mcp.json'),
      JSON.stringify({ servers: { 'existing-lsp': { type: 'stdio', command: 'lsp-bin' } } }, null, 2) + '\n'
    );
    fs.writeFileSync(
      path.join(tmpWs, 'opencode.json'),
      JSON.stringify({ $schema: 'https://opencode.ai/config.json', mcp: { 'existing-oc': { type: 'local', command: ['oc'] } } }, null, 2) + '\n'
    );
    fs.writeFileSync(
      path.join(tmpWs, '.roomodes'),
      JSON.stringify({ customModes: [{ slug: 'my-custom-architect', name: 'My Architect', groups: ['read'] }] }, null, 2) + '\n'
    );

    const cli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--workspace', tmpWs, '--skip-tests', '--json']);
    assert.equal(cli.status, 0, cli.stderr || cli.stdout);

    const vscodeMcp = JSON.parse(fs.readFileSync(path.join(tmpWs, '.vscode', 'mcp.json'), 'utf8'));
    assert.ok(vscodeMcp.servers['existing-lsp']);
    assert.ok(vscodeMcp.servers[BOARD_MCP]);
    assert.equal(fs.existsSync(path.join(tmpWs, '.github', 'hooks', `${SLUG}.json`)), true);
    assert.equal(fs.existsSync(path.join(tmpWs, '.github', 'prompts', `${SLUG}.prompt.md`)), true);

    assert.equal(fs.existsSync(path.join(tmpWs, '.windsurf', 'hooks.json')), true);
    assert.equal(fs.existsSync(path.join(tmpWs, '.windsurf', 'workflows', `${SLUG}.md`)), true);

    const ocJson = JSON.parse(fs.readFileSync(path.join(tmpWs, 'opencode.json'), 'utf8'));
    assert.ok(ocJson.mcp['existing-oc']);
    assert.equal(ocJson.mcp[BOARD_MCP].type, 'local');
    assert.equal(fs.existsSync(path.join(tmpWs, '.opencode', 'plugins', 'eureka-guard.js')), true);

    const roomodes = JSON.parse(fs.readFileSync(path.join(tmpWs, '.roomodes'), 'utf8'));
    assert.equal(roomodes.customModes.some((m) => m.slug === 'my-custom-architect'), true);
    const revMode = roomodes.customModes.find((m) => m.slug === `${SLUG}-reviewer`);
    assert.ok(revMode);
    assert.equal(revMode.groups[1][1].fileRegex, '^work/reviews/.*$');
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('T128. [v2.0 Lossless Uninstaller] Surgically strips Eureka keys/TOML/hooks/modes while preserving BOTH pre-install AND post-install user edits', () => {
  const tmpHome = makeTmpDir('eureka-t128-home-');
  const tmpWs = makeTmpDir('eureka-t128-ws-');
  try {
    fs.mkdirSync(path.join(tmpHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(tmpHome, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(tmpHome, '.claude', 'settings.json'), '{"theme":"dark"}\n', 'utf8');
    fs.writeFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'model = "gpt-5.4"\n', 'utf8');
    fs.writeFileSync(
      path.join(tmpWs, 'opencode.json'),
      '{"$schema":"https://opencode.ai/config.json","mcp":{"pre-oc":{"type":"local","command":["a"]}}}\n',
      'utf8'
    );

    installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude,codex,gemini', skipTests: true });
    installEurekaSwarm({ homeDir: tmpHome, workspaceDir: tmpWs, skipTests: true });

    // Simulate user editing configs AFTER Eureka was installed!
    const claudeCfg = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude', 'settings.json'), 'utf8'));
    claudeCfg.userAddedAfterInstall = 'keep-me';
    fs.writeFileSync(path.join(tmpHome, '.claude', 'settings.json'), JSON.stringify(claudeCfg, null, 2) + '\n', 'utf8');

    fs.appendFileSync(
      path.join(tmpHome, '.codex', 'config.toml'),
      '\n[mcp_servers.added_after_install]\ncommand = "uvx"\n',
      'utf8'
    );

    const ocCfg = JSON.parse(fs.readFileSync(path.join(tmpWs, 'opencode.json'), 'utf8'));
    ocCfg.mcp['post-oc'] = { type: 'local', command: ['b'] };
    fs.writeFileSync(path.join(tmpWs, 'opencode.json'), JSON.stringify(ocCfg, null, 2) + '\n', 'utf8');

    // 1. Scoped workspace uninstall leaves global intact and keeps pre-oc + post-oc in workspace!
    const wsUn = uninstallEurekaSwarm({ homeDir: tmpHome, workspaceDir: tmpWs });
    assert.equal(wsUn.ok, true);
    assert.equal(fs.existsSync(path.join(tmpWs, '.opencode', 'plugins', 'eureka-guard.js')), false);
    assert.equal(fs.existsSync(path.join(tmpWs, '.vscode', 'mcp.json')), false);
    assert.equal(fs.existsSync(path.join(tmpWs, '.roomodes')), false);
    const ocAfter = JSON.parse(fs.readFileSync(path.join(tmpWs, 'opencode.json'), 'utf8'));
    assert.ok(ocAfter.mcp['pre-oc']);
    assert.ok(ocAfter.mcp['post-oc']);
    assert.equal(ocAfter.mcp[BOARD_MCP], undefined);
    assert.equal(fs.existsSync(path.join(tmpWs, 'opencode.json.eureka.bak')), false);
    // Global still intact
    assert.equal(fs.existsSync(path.join(tmpHome, '.gemini', 'extensions', SLUG)), true);

    // 2. Global uninstall removes remaining shells, runtime & receipt while keeping user pre+post edits!
    const glUn = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--json']);
    assert.equal(glUn.status, 0, glUn.stderr);
    const claudeAfter = JSON.parse(fs.readFileSync(path.join(tmpHome, '.claude', 'settings.json'), 'utf8'));
    assert.deepEqual(claudeAfter, { theme: 'dark', userAddedAfterInstall: 'keep-me' });
    const tomlAfter = fs.readFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'utf8');
    assert.match(tomlAfter, /model = "gpt-5\.4"/);
    assert.match(tomlAfter, /\[mcp_servers\.added_after_install\]/);
    assert.equal(tomlAfter.includes(BOARD_MCP), false);
    assert.equal(fs.existsSync(path.join(tmpHome, '.codex', 'hooks.json')), false);
    assert.equal(fs.existsSync(path.join(tmpHome, '.gemini', 'extensions', SLUG)), false);
    assert.equal(fs.existsSync(path.join(tmpHome, `.${SLUG}`, 'install-receipt.json')), false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('T129. [v2.0 Dry-Run & Doctor] --dry-run mutates zero files and --doctor verifies runtime, mock CLI runners, and Gemini isolation', () => {
  const tmpHome = makeTmpDir('eureka-t129-home-');
  const mockBin = makeTmpDir('eureka-t129-bin-');
  try {
    const dryCli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--target', 'all', '--dry-run', '--json']);
    assert.equal(dryCli.status, 0, dryCli.stderr);
    assert.equal(JSON.parse(dryCli.stdout).dryRun, true);
    assert.deepEqual(fs.readdirSync(tmpHome), [], '--dry-run must write zero files into sandbox home');

    // Create mock claude & codex executables in mockBin
    const ext = process.platform === 'win32' ? '.cmd' : '';
    fs.writeFileSync(path.join(mockBin, `claude${ext}`), 'echo mock\n', { mode: 0o755 });
    fs.writeFileSync(path.join(mockBin, `codex${ext}`), 'echo mock\n', { mode: 0o755 });

    installEurekaSwarm({ homeDir: tmpHome, mockBinDir: mockBin, skipTests: true });
    const docCli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--doctor', '--json'], {
      env: { EUREKA_MOCK_BIN_DIR: mockBin },
    });
    assert.equal(docCli.status, 0, docCli.stderr || docCli.stdout);
    const doc = JSON.parse(docCli.stdout);
    assert.equal(doc.ok, true);
    assert.deepEqual(doc.availableCliRunners, ['claude', 'codex']);
    assert.equal(doc.executionModeDefault, 'cli-concurrent');

    // Polluting ~/.gemini/settings.json with board MCP fails gemini-settings-isolation check
    fs.mkdirSync(path.join(tmpHome, '.gemini'), { recursive: true });
    fs.writeFileSync(path.join(tmpHome, '.gemini', 'settings.json'), `{"mcpServers":{"${BOARD_MCP}":{}}}\n`);
    const badDoc = runEurekaDoctor({ homeDir: tmpHome, mockBinDir: mockBin });
    assert.equal(badDoc.ok, false);
    assert.equal(badDoc.checks.find((c) => c.check === 'gemini-settings-isolation').ok, false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(mockBin, { recursive: true, force: true });
  }
});

test('T130. [v2.0 Wrapper Scripts] install.{ps1,sh} & uninstall.{ps1,sh} forward legacy -Workspace / --workspace flags cleanly', () => {
  const tmpHome = makeTmpDir('eureka-t130-home-');
  const tmpWs = makeTmpDir('eureka-t130-ws-');
  try {
    if (process.platform === 'win32') {
      const pwshCheck = spawnSync('pwsh', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], {
        encoding: 'utf8',
      });
      const psExe = pwshCheck.status === 0 ? 'pwsh' : 'powershell.exe';
      const inst = spawnSync(
        psExe,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(REPO_ROOT, 'install.ps1'), '-Workspace', tmpWs, '--home', tmpHome, '--skip-tests', '--json'],
        { encoding: 'utf8' }
      );
      assert.equal(inst.status, 0, inst.stderr || inst.stdout);
      assert.equal(fs.existsSync(path.join(tmpWs, '.agents', 'plugins', SLUG, 'plugin.json')), true);
      assert.equal(fs.existsSync(path.join(tmpWs, '.vscode', 'mcp.json')), true);

      const uninst = spawnSync(
        psExe,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(REPO_ROOT, 'uninstall.ps1'), '-Workspace', tmpWs, '--home', tmpHome, '--json'],
        { encoding: 'utf8' }
      );
      assert.equal(uninst.status, 0, uninst.stderr || uninst.stdout);
      assert.equal(fs.existsSync(path.join(tmpWs, '.agents', 'plugins', SLUG)), false);
    } else {
      const inst = spawnSync(
        'bash',
        [path.join(REPO_ROOT, 'install.sh'), '--workspace', tmpWs, '--home', tmpHome, '--skip-tests', '--json'],
        { encoding: 'utf8' }
      );
      assert.equal(inst.status, 0, inst.stderr || inst.stdout);
      assert.equal(fs.existsSync(path.join(tmpWs, '.agents', 'plugins', SLUG, 'plugin.json')), true);

      const uninst = spawnSync(
        'bash',
        [path.join(REPO_ROOT, 'uninstall.sh'), '--workspace', tmpWs, '--home', tmpHome, '--json'],
        { encoding: 'utf8' }
      );
      assert.equal(uninst.status, 0, uninst.stderr || uninst.stdout);
      assert.equal(fs.existsSync(path.join(tmpWs, '.agents', 'plugins', SLUG)), false);
    }
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('T131. [v2.0 Scaffold Slug Independence] Renamed domain swarm via scaffold.mjs installs, validates, and uninstalls all 9 hosts dynamically', () => {
  if (process.env.SWARM_NESTED_TEST === '1') return;
  const tmpRoot = makeTmpDir('eureka-t131-scaf-');
  const tmpHome = makeTmpDir('eureka-t131-home-');
  const targetSlug = SLUG === 'research-swarm' ? 'systems-swarm' : 'research-swarm';
  const scafDir = path.join(tmpRoot, `antigravity-${targetSlug}`);
  try {
    const res = scaffoldSwarm({
      sourceRoot: REPO_ROOT,
      targetRoot: scafDir,
      slug: targetSlug,
      title: 'Custom Research Swarm',
      domain: 'distributed systems research',
    });
    assert.equal(res.validation.ok, true);
    assert.equal(res.validation.warnings.length, 0);

    const inst = runNodeScript(path.join(scafDir, 'install.mjs'), ['--home', tmpHome, '--target', 'all', '--skip-tests', '--json'], {
      cwd: scafDir,
    });
    assert.equal(inst.status, 0, inst.stderr || inst.stdout);
    const parsedInst = JSON.parse(inst.stdout);
    assert.equal(parsedInst.slug, targetSlug);
    assert.equal(fs.existsSync(path.join(tmpHome, `.${targetSlug}`, 'install-receipt.json')), true);
    assert.equal(fs.existsSync(path.join(tmpHome, '.gemini', 'extensions', targetSlug, 'gemini-extension.json')), true);

    const toml = fs.readFileSync(path.join(tmpHome, '.codex', 'config.toml'), 'utf8');
    assert.match(toml, new RegExp(`\\[mcp_servers\\."${targetSlug}-board"\\]`));

    const uninst = runNodeScript(path.join(scafDir, 'uninstall.mjs'), ['--home', tmpHome, '--json'], { cwd: scafDir });
    assert.equal(uninst.status, 0, uninst.stderr || uninst.stdout);
    assert.equal(fs.existsSync(path.join(tmpHome, '.gemini', 'extensions', targetSlug)), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('T132. [v2.0 Spec & Line Budgets] plugin.json v2.0.0, AGENTS.md <1024B, orchestrator 96..116L, 13 roles 64..84L, and cross-host bridge markers', () => {
  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, val.errors.join('; '));
  assert.equal(val.warnings.length, 0, val.warnings.join('; '));

  const pkgJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8'));
  assert.equal(manifest.version, pkgJson.version);

  const agentsMd = fs.readFileSync(path.join(PLUGIN_DIR, 'rules', 'AGENTS.md'), 'utf8');
  assert.equal(agentsMd.trimStart().startsWith('---'), false);
  assert.ok(Buffer.byteLength(agentsMd, 'utf8') < 1024, 'AGENTS.md must stay strictly < 1024 bytes');

  const orchPath = path.join(PLUGIN_DIR, 'skills', SLUG, 'SKILL.md');
  const orchText = fs.readFileSync(orchPath, 'utf8');
  const orchLines = orchText.trimEnd().split(/\r?\n/).length;
  assert.ok(orchLines >= 96 && orchLines <= 116, `Orchestrator SKILL.md has ${orchLines} lines (expected 96..116)`);
  assert.match(orchText, new RegExp(`${SLUG}-board`));
  assert.match(orchText, /swarm-mcp-server\.mjs/);

  const roleDirs = fs
    .readdirSync(path.join(PLUGIN_DIR, 'skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith(`${SLUG}-`));
  assert.equal(roleDirs.length, 19);
  for (const d of roleDirs) {
    const raw = fs.readFileSync(path.join(PLUGIN_DIR, 'skills', d.name, 'SKILL.md'), 'utf8');
    const lc = raw.trimEnd().split(/\r?\n/).length;
    assert.ok(lc >= 64 && lc <= 84, `${d.name}/SKILL.md has ${lc} lines (expected 64..84)`);
    const fm = parseSkillFrontmatter(raw);
    assert.equal(fm.ok, true);
    assert.ok(fm.description.length > 0 && fm.description.length <= 1024);
    assert.match(fm.description, /Internal worker role spec/i);
  }
});

test('T139. [C8 / QA-BUG-6] stripCodexConfigToml preserves adjacent TOML tables with inline # comments and multiline arrays/strings', () => {
  const complexToml = [
    'model = "gpt-5.4"',
    'instructions = """',
    '[mcp_servers.not_a_real_header_inside_multiline_string]',
    '"""',
    '',
    `[mcp_servers."${BOARD_MCP}"] # unannotated eureka section`,
    'command = "node"',
    'args = [',
    '  "[not.a.table.header]",',
    '  "--mcp"',
    ']',
    '',
    '[mcp_servers.other] # keep me!',
    'command = "npx"',
    'args = [',
    '  "-y",',
    '  "other-mcp"',
    ']',
    '',
    '[mcp_servers.other.env] # keep subtable too!',
    'API_KEY = "preserve"',
    '',
  ].join('\n');

  const stripped = stripCodexConfigToml(complexToml, SLUG);
  assert.equal(stripped.includes(BOARD_MCP), false);
  assert.equal(stripped.includes('[not.a.table.header]'), false);
  assert.match(stripped, /\[mcp_servers\.other\] # keep me!/);
  assert.match(stripped, /command = "npx"/);
  assert.match(stripped, /\[mcp_servers\.other\.env\] # keep subtable too!/);
  assert.match(stripped, /API_KEY = "preserve"/);
  assert.match(stripped, /\[mcp_servers\.not_a_real_header_inside_multiline_string\]/);
});

test('T140. [I1] sanitizePlainObject recursively strips prototype-pollution keys inside nested array elements', () => {
  const maliciousJson = JSON.parse(
    '{"hooks":{"PreToolUse":[{"matcher":"Write","__proto__":{"polluted":true},"hooks":[{"command":"echo ok","constructor":{"bad":1}}]}]},"customModes":[{"slug":"m1","prototype":{"evil":true}}]}'
  );
  const clean = sanitizePlainObject(maliciousJson);
  assert.equal(Object.hasOwn(clean.hooks.PreToolUse[0], '__proto__'), false);
  assert.equal(Object.hasOwn(clean.hooks.PreToolUse[0].hooks[0], 'constructor'), false);
  assert.equal(Object.hasOwn(clean.customModes[0], 'prototype'), false);
  assert.equal(clean.hooks.PreToolUse[0].hooks[0].command, 'echo ok');
  assert.equal(clean.customModes[0].slug, 'm1');
});

test('T140b. [v2.2 Wisdom Hub Survival] <home>/.eureka-research-swarm/wisdom/ is never owned by install-receipt.json and survives upgrades & uninstall unless --purge-wisdom is passed', () => {
  const tmpHome = makeTmpDir('eureka-t140b-home-');
  try {
    const inst = installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude,codex', skipTests: true });
    assert.equal(inst.ok, true);

    const hubRoot = path.join(tmpHome, `.${SLUG}`);
    const wisdomDir = path.join(hubRoot, 'wisdom');
    const receiptPath = path.join(hubRoot, 'install-receipt.json');
    assert.equal(fs.existsSync(wisdomDir), true);

    // 1. wisdom/ must NEVER be listed in install-receipt.json ownedPaths
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    assert.equal(
      receipt.ownedPaths.some((entry) => path.resolve(entry.path).startsWith(path.resolve(wisdomDir))),
      false,
      'wisdom/ must never be recorded as an installer-owned path'
    );

    // Seed accumulated user wisdom card and re-run install (upgrade) -> card survives 100%
    const userCardPath = path.join(wisdomDir, '02-knowledge-base', 'systems-net', 'cache-eviction', 'verified-insights.md');
    fs.mkdirSync(path.dirname(userCardPath), { recursive: true });
    const sentinelCard = '### KB-0001 · 缓存热点分流真招\n- 创建时间: 2026-06-01 | 更新时间: 2026-06-01\n';
    fs.writeFileSync(userCardPath, sentinelCard, 'utf8');

    installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude,codex', skipTests: true });
    assert.equal(fs.readFileSync(userCardPath, 'utf8'), sentinelCard);

    // 2. Normal uninstall removes runtime/hosts/receipt while preserving wisdom/ and user cards
    const normalUn = uninstallEurekaSwarm({ homeDir: tmpHome });
    assert.equal(normalUn.ok, true);
    assert.equal(normalUn.removedPaths.includes(path.resolve(wisdomDir)), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'runtime')), false);
    assert.equal(fs.existsSync(receiptPath), false);
    assert.equal(fs.existsSync(wisdomDir), true);
    assert.equal(fs.readFileSync(userCardPath, 'utf8'), sentinelCard);

    // 3. --dry-run --purge-wisdom previews removal without mutating wisdom/ on disk
    const dryPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--purge-wisdom', '--dry-run', '--json']);
    assert.equal(dryPurge.status, 0, dryPurge.stderr);
    const dryPurgeOut = JSON.parse(dryPurge.stdout);
    assert.equal(dryPurgeOut.removedPaths.includes(path.resolve(wisdomDir)), true);
    assert.equal(fs.existsSync(userCardPath), true);

    // 4. Explicit --purge-wisdom deletes wisdom/ and includes it in removedPaths (preserving diagnostics/ until --purge-diagnostics)
    const realPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--purge-wisdom', '--json']);
    assert.equal(realPurge.status, 0, realPurge.stderr);
    const realPurgeOut = JSON.parse(realPurge.stdout);
    assert.equal(realPurgeOut.purgeWisdom, true);
    assert.equal(realPurgeOut.purgeDiagnostics, false);
    assert.equal(realPurgeOut.removedPaths.includes(path.resolve(wisdomDir)), true);
    assert.equal(fs.existsSync(wisdomDir), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'diagnostics')), true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('T140c. [v2.5 Diagnostics Blackbox Survival & Doctor Version Alignment] install creates diagnostics/reports, --doctor checks diagnostics-hub-ready & host version drift, normal uninstall preserves diagnostics/latest.md, and --purge-diagnostics deletes it', () => {
  const tmpHome = makeTmpDir('eureka-t140c-home-');
  const tmpHomeCli = makeTmpDir('eureka-t140c-cli-home-');
  try {
    const inst = installEurekaSwarm({
      homeDir: tmpHome,
      targets: 'antigravity,claude,codex,gemini',
      skipTests: true,
    });
    assert.equal(inst.ok, true);

    const hubRoot = path.join(tmpHome, `.${SLUG}`);
    const diagnosticsDir = path.join(hubRoot, 'diagnostics');
    const reportsDir = path.join(diagnosticsDir, 'reports');
    const receiptPath = path.join(hubRoot, 'install-receipt.json');
    assert.equal(fs.existsSync(diagnosticsDir), true);
    assert.equal(fs.existsSync(reportsDir), true);

    // 1. diagnostics/ must NEVER be listed in install-receipt.json ownedPaths
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    assert.equal(
      receipt.ownedPaths.some((entry) => path.resolve(entry.path).startsWith(path.resolve(diagnosticsDir))),
      false,
      'diagnostics/ must never be recorded as an installer-owned path'
    );

    // 2. Seed mock diagnostics/latest.md + index.jsonl + reports/INC-001.md and verify --doctor reports [PASS] diagnostics-hub-ready with incident count
    const latestReportPath = path.join(diagnosticsDir, 'latest.md');
    const archivedReportPath = path.join(reportsDir, 'INC-001.md');
    const indexJsonlPath = path.join(diagnosticsDir, 'index.jsonl');
    const mockReport = '# SWARM BUG REPORT\n- Code: UNMERGED_DONE_WORKTREE\n- Token: [REDACTED]\n';
    fs.writeFileSync(latestReportPath, mockReport, 'utf8');
    fs.writeFileSync(archivedReportPath, mockReport, 'utf8');
    fs.writeFileSync(
      indexJsonlPath,
      `${JSON.stringify({ fingerprint: 'abc123456789', code: 'UNMERGED_DONE_WORKTREE' })}\n${JSON.stringify({ fingerprint: 'def987654321', code: 'HOOK_SCHEMA_DRIFT' })}\n`,
      'utf8'
    );

    const docTextCli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--doctor']);
    assert.equal(docTextCli.status, 0, docTextCli.stderr || docTextCli.stdout);
    assert.match(docTextCli.stdout, /\[PASS\] diagnostics-hub-ready: .*2 recorded incident\(s\)/);

    // 3. Doctor flags half-upgraded host version drift (e.g. Antigravity or Gemini manifest out of sync with runtime/plugin.json)
    const agyManifestPath = path.join(tmpHome, '.gemini', 'config', 'plugins', SLUG, 'plugin.json');
    const origAgyManifest = fs.readFileSync(agyManifestPath, 'utf8');
    const driftedAgy = { ...JSON.parse(origAgyManifest), version: '2.4.2' };
    fs.writeFileSync(agyManifestPath, JSON.stringify(driftedAgy, null, 2) + '\n', 'utf8');

    const driftedDoc = runEurekaDoctor({ homeDir: tmpHome });
    assert.equal(driftedDoc.ok, false);
    const runtimeCheck = driftedDoc.checks.find((c) => c.check === 'central-runtime-hub');
    assert.equal(runtimeCheck.ok, false);
    const expectedRuntimeVer = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;
    assert.match(
      runtimeCheck.detail,
      new RegExp(`Version drift detected: .*antigravity\\(2\\.4\\.2\\) != runtime\\(${expectedRuntimeVer.replace(/\./g, '\\.')}\\)`)
    );

    fs.writeFileSync(agyManifestPath, origAgyManifest, 'utf8');
    assert.equal(runEurekaDoctor({ homeDir: tmpHome }).ok, true);

    // 3b. Doctor central-runtime-hub also verifies runtime/hooks/lib-swarm-diagnostics.mjs, lib-write-attribution.mjs, lib-portal-collector.mjs & lib-portal-renderer.mjs exist
    for (const requiredLib of [
      'lib-swarm-diagnostics.mjs',
      'lib-write-attribution.mjs',
      'lib-portal-collector.mjs',
      'lib-portal-renderer.mjs',
    ]) {
      const libPath = path.join(hubRoot, 'runtime', 'hooks', requiredLib);
      const savedLib = fs.readFileSync(libPath, 'utf8');
      fs.unlinkSync(libPath);
      const missingLibDoc = runEurekaDoctor({ homeDir: tmpHome });
      assert.equal(missingLibDoc.ok, false);
      assert.equal(missingLibDoc.checks.find((c) => c.check === 'central-runtime-hub').ok, false);
      fs.writeFileSync(libPath, savedLib, 'utf8');
      assert.equal(runEurekaDoctor({ homeDir: tmpHome }).ok, true);
    }

    // 4. Re-install (upgrade) and normal uninstall both preserve diagnostics/latest.md byte-for-byte
    installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude', skipTests: true });
    assert.equal(fs.readFileSync(latestReportPath, 'utf8'), mockReport);

    const normalUn = uninstallEurekaSwarm({ homeDir: tmpHome });
    assert.equal(normalUn.ok, true);
    assert.equal(normalUn.purgeDiagnostics, false);
    assert.equal(normalUn.removedPaths.includes(path.resolve(diagnosticsDir)), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'runtime')), false);
    assert.equal(fs.existsSync(latestReportPath), true);
    assert.equal(fs.readFileSync(latestReportPath, 'utf8'), mockReport);
    assert.equal(fs.existsSync(archivedReportPath), true);

    // 5. --dry-run --purge-diagnostics previews deletion without mutating disk
    const dryPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--purge-diagnostics', '--dry-run', '--json']);
    assert.equal(dryPurge.status, 0, dryPurge.stderr);
    const dryPurgeOut = JSON.parse(dryPurge.stdout);
    assert.equal(dryPurgeOut.purgeDiagnostics, true);
    assert.equal(dryPurgeOut.removedPaths.includes(path.resolve(diagnosticsDir)), true);
    assert.equal(fs.existsSync(latestReportPath), true);

    // 6. Programmatic uninstallEurekaSwarm({ purgeDiagnostics: true }) deletes diagnostics/ while preserving wisdom/
    const progPurge = uninstallEurekaSwarm({ homeDir: tmpHome, purgeDiagnostics: true });
    assert.equal(progPurge.ok, true);
    assert.equal(progPurge.purgeDiagnostics, true);
    assert.equal(progPurge.removedPaths.includes(path.resolve(diagnosticsDir)), true);
    assert.equal(fs.existsSync(diagnosticsDir), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'wisdom')), true);

    // 7. CLI --purge-diagnostics + --purge-wisdom deletes both persistent hubs (preserving www/ until --purge-portal cleans up empty hubRoot)
    installEurekaSwarm({ homeDir: tmpHomeCli, targets: 'antigravity', skipTests: true });
    const cliDiagFile = path.join(tmpHomeCli, `.${SLUG}`, 'diagnostics', 'latest.md');
    fs.writeFileSync(cliDiagFile, mockReport, 'utf8');
    const cliPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHomeCli, '--purge-wisdom', '--purge-diagnostics', '--json']);
    assert.equal(cliPurge.status, 0, cliPurge.stderr);
    const cliPurgeOut = JSON.parse(cliPurge.stdout);
    assert.equal(cliPurgeOut.ok, true);
    assert.equal(cliPurgeOut.purgeWisdom, true);
    assert.equal(cliPurgeOut.purgeDiagnostics, true);
    assert.equal(cliPurgeOut.purgePortal, false);
    assert.equal(fs.existsSync(cliDiagFile), false);
    assert.equal(fs.existsSync(path.join(tmpHomeCli, `.${SLUG}`, 'www')), true);
    const cliPurgeAll = runNodeScript(UNINSTALL_CLI, ['--home', tmpHomeCli, '--purge-portal', '--json']);
    assert.equal(cliPurgeAll.status, 0, cliPurgeAll.stderr);
    assert.equal(fs.existsSync(path.join(tmpHomeCli, `.${SLUG}`)), false);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpHomeCli, { recursive: true, force: true });
  }
});

test('T140d. [v2.6 Interactive Portal Hub Survival] install creates www/, --doctor reports portal-hub-ready PASS and flags corrupt portal-host.json, normal uninstall preserves www/<slug>--<token>/index.html & portal-host.json, and --purge-portal removes them cleanly', () => {
  const tmpHome = makeTmpDir('eureka-t140d-home-');
  try {
    const inst = installEurekaSwarm({
      homeDir: tmpHome,
      targets: 'antigravity,claude,codex',
      skipTests: true,
    });
    assert.equal(inst.ok, true);

    const hubRoot = path.join(tmpHome, `.${SLUG}`);
    const portalWebDir = path.join(hubRoot, 'www');
    const portalHostConfigPath = path.join(hubRoot, 'portal-host.json');
    const receiptPath = path.join(hubRoot, 'install-receipt.json');
    assert.equal(fs.existsSync(portalWebDir), true);
    assert.equal(fs.lstatSync(portalWebDir).isDirectory(), true);
    assert.equal(fs.lstatSync(portalWebDir).isSymbolicLink(), false);

    // 1. Neither www/ nor portal-host.json may EVER be recorded in install-receipt.json ownedPaths
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    assert.equal(
      receipt.ownedPaths.some(
        (entry) =>
          path.resolve(entry.path) === path.resolve(portalHostConfigPath) ||
          path.resolve(entry.path) === path.resolve(portalWebDir) ||
          path.resolve(entry.path).startsWith(`${path.resolve(portalWebDir)}${path.sep}`)
      ),
      false,
      'www/ and portal-host.json must never be recorded as installer-owned paths'
    );

    // 2. Seed published project portal + portal-host.json and verify --doctor reports [PASS] portal-hub-ready
    const projectPortalIndex = path.join(portalWebDir, 'seismic-inv--k8m3p9x2', 'index.html');
    const topicExplorerHtml = path.join(portalWebDir, 'seismic-inv--k8m3p9x2', 'topics', 'T9', 'explore.html');
    const sentinelPortalHtml = '<!doctype html><html><head><meta name="robots" content="noindex"></head><body>Portal T1..T9</body></html>\n';
    const sentinelTopicHtml = '<!doctype html><html><head><meta name="robots" content="noindex"></head><body>Topic T9 Isolated</body></html>\n';
    const sentinelHostCfg =
      JSON.stringify(
        {
          enabled: true,
          baseUrl: 'https://lab.example.com/r',
          webRoot: portalWebDir,
          prefix: '/r',
        },
        null,
        2
      ) + '\n';
    fs.mkdirSync(path.dirname(topicExplorerHtml), { recursive: true });
    fs.writeFileSync(projectPortalIndex, sentinelPortalHtml, 'utf8');
    fs.writeFileSync(topicExplorerHtml, sentinelTopicHtml, 'utf8');
    fs.writeFileSync(portalHostConfigPath, sentinelHostCfg, 'utf8');

    const docCli = runNodeScript(INSTALL_CLI, ['--home', tmpHome, '--doctor']);
    assert.equal(docCli.status, 0, docCli.stderr || docCli.stdout);
    assert.match(docCli.stdout, /\[PASS\] portal-hub-ready: .*1 published portal\(s\).*portal-host\.json valid/);

    // 3. Doctor flags corrupt JSON or non-plain-object JSON in portal-host.json
    fs.writeFileSync(portalHostConfigPath, '{corrupt-portal-host-json', 'utf8');
    const corruptDoc = runEurekaDoctor({ homeDir: tmpHome });
    assert.equal(corruptDoc.ok, false);
    const corruptCheck = corruptDoc.checks.find((c) => c.check === 'portal-hub-ready');
    assert.equal(corruptCheck.ok, false);
    assert.match(corruptCheck.detail, /Corrupt portal-host\.json/);

    fs.writeFileSync(portalHostConfigPath, '["not-an-object"]\n', 'utf8');
    const arrayDoc = runEurekaDoctor({ homeDir: tmpHome });
    assert.equal(arrayDoc.ok, false);
    assert.equal(arrayDoc.checks.find((c) => c.check === 'portal-hub-ready').ok, false);

    fs.writeFileSync(portalHostConfigPath, sentinelHostCfg, 'utf8');
    assert.equal(runEurekaDoctor({ homeDir: tmpHome }).ok, true);

    // 4. Upgrade (re-install) and normal uninstall both preserve www/<slug>--<token>/** and portal-host.json byte-for-byte
    installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude', skipTests: true });
    assert.equal(fs.readFileSync(projectPortalIndex, 'utf8'), sentinelPortalHtml);
    assert.equal(fs.readFileSync(topicExplorerHtml, 'utf8'), sentinelTopicHtml);
    assert.equal(fs.readFileSync(portalHostConfigPath, 'utf8'), sentinelHostCfg);

    const normalUn = uninstallEurekaSwarm({ homeDir: tmpHome });
    assert.equal(normalUn.ok, true);
    assert.equal(normalUn.purgePortal, false);
    assert.equal(normalUn.removedPaths.includes(path.resolve(portalWebDir)), false);
    assert.equal(normalUn.removedPaths.includes(path.resolve(portalHostConfigPath)), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'runtime')), false);
    assert.equal(fs.existsSync(receiptPath), false);
    assert.equal(fs.readFileSync(projectPortalIndex, 'utf8'), sentinelPortalHtml);
    assert.equal(fs.readFileSync(topicExplorerHtml, 'utf8'), sentinelTopicHtml);
    assert.equal(fs.readFileSync(portalHostConfigPath, 'utf8'), sentinelHostCfg);

    // 5. --dry-run --purge-portal previews deletions without mutating disk
    const dryPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--purge-portal', '--dry-run', '--json']);
    assert.equal(dryPurge.status, 0, dryPurge.stderr);
    const dryPurgeOut = JSON.parse(dryPurge.stdout);
    assert.equal(dryPurgeOut.purgePortal, true);
    assert.equal(dryPurgeOut.removedPaths.includes(path.resolve(portalWebDir)), true);
    assert.equal(dryPurgeOut.removedPaths.includes(path.resolve(portalHostConfigPath)), true);
    assert.equal(fs.existsSync(projectPortalIndex), true);
    assert.equal(fs.existsSync(portalHostConfigPath), true);

    // 6. CLI --purge-portal deletes www/ and portal-host.json cleanly while preserving wisdom/ and diagnostics/
    const realPurge = runNodeScript(UNINSTALL_CLI, ['--home', tmpHome, '--purge-portal', '--json']);
    assert.equal(realPurge.status, 0, realPurge.stderr);
    const realPurgeOut = JSON.parse(realPurge.stdout);
    assert.equal(realPurgeOut.ok, true);
    assert.equal(realPurgeOut.purgePortal, true);
    assert.equal(realPurgeOut.purgeWisdom, false);
    assert.equal(realPurgeOut.purgeDiagnostics, false);
    assert.equal(realPurgeOut.removedPaths.includes(path.resolve(portalWebDir)), true);
    assert.equal(realPurgeOut.removedPaths.includes(path.resolve(portalHostConfigPath)), true);
    assert.equal(fs.existsSync(portalWebDir), false);
    assert.equal(fs.existsSync(portalHostConfigPath), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'wisdom')), true);
    assert.equal(fs.existsSync(path.join(hubRoot, 'diagnostics')), true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('T140e. [v2.7 gitCommitSha Receipt Stamping & eureka CLI Auto-Restart Launcher] stamps 40-hex gitCommitSha + sourceRepoDir, installs <hubRoot>/bin shims, respawns claude/codex/gemini with handed-off prompt on EUREKA_RESTART_SIGNAL_FILE, caps loop at 3, and cleans up on uninstall', () => {
  const tmpHome = makeTmpDir('eureka-t140e-home-');
  const tmpWs = makeTmpDir('eureka-t140e-ws-');
  const nextCwd = makeTmpDir('eureka-t140e-nextcwd-');
  const mockBin = makeTmpDir('eureka-t140e-mockbin-');
  try {
    const inst = installEurekaSwarm({
      homeDir: tmpHome,
      targets: 'antigravity,claude,codex,gemini',
      skipTests: true,
    });
    assert.equal(inst.ok, true);

    const hubRoot = path.join(tmpHome, `.${SLUG}`);
    const binDir = path.join(hubRoot, 'bin');
    const receiptPath = path.join(hubRoot, 'install-receipt.json');
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));

    // 1. Receipt stamps 40-char lowercase gitCommitSha and sourceRepoDir
    const expectedHead = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
      .stdout.trim()
      .toLowerCase();
    assert.match(receipt.gitCommitSha, /^[0-9a-f]{40}$/);
    assert.equal(receipt.gitCommitSha, expectedHead);
    assert.equal(path.resolve(receipt.sourceRepoDir), REPO_ROOT);

    // 2. Global install creates <hubRoot>/bin/{eureka-launcher.mjs,eureka,eureka.cmd,eureka.ps1} and records runtime-bin
    const installedLauncher = path.join(binDir, 'eureka-launcher.mjs');
    assert.equal(fs.existsSync(installedLauncher), true);
    assert.equal(fs.existsSync(path.join(binDir, 'eureka')), true);
    assert.equal(fs.existsSync(path.join(binDir, 'eureka.cmd')), true);
    assert.equal(fs.existsSync(path.join(binDir, 'eureka.ps1')), true);
    assert.equal(
      receipt.ownedPaths.some(
        (entry) => path.resolve(entry.path) === path.resolve(binDir) && entry.target === 'runtime-bin'
      ),
      true
    );

    // Doctor reports gitCommitSha and launcherBinDir
    const doc = runEurekaDoctor({ homeDir: tmpHome });
    assert.equal(doc.ok, true);
    assert.equal(doc.gitCommitSha, expectedHead);
    assert.equal(path.resolve(doc.launcherBinDir), path.resolve(binDir));

    // Verify generated platform shim (`eureka.ps1` on Windows / `eureka` on POSIX) executes and reports v2.9.1
    const expectedLauncherRe = new RegExp(
      `eureka-launcher v${JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version.replace(/\./g, '\\.')}`
    );
    if (process.platform === 'win32') {
      const pwshCheck = spawnSync('pwsh', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.Major'], {
        encoding: 'utf8',
      });
      const psExe = pwshCheck.status === 0 ? 'pwsh' : 'powershell.exe';
      const psShim = spawnSync(
        psExe,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(binDir, 'eureka.ps1'), '--version'],
        { encoding: 'utf8' }
      );
      assert.equal(psShim.status, 0, psShim.stderr || psShim.stdout);
      assert.match(psShim.stdout, expectedLauncherRe);
    } else {
      const shShim = spawnSync(path.join(binDir, 'eureka'), ['--version'], { encoding: 'utf8' });
      assert.equal(shShim.status, 0, shShim.stderr || shShim.stdout);
      assert.match(shShim.stdout, expectedLauncherRe);
    }

    // Verify conditional post-merge self-update doctor check (`lib-self-update.mjs` + `self-update-cli.mjs`)
    const stagedPluginCopy = makeTmpDir('eureka-t140e-plugin-');
    const stagedHome = makeTmpDir('eureka-t140e-selfupd-home-');
    try {
      fs.cpSync(PLUGIN_DIR, stagedPluginCopy, { recursive: true });
      if (!fs.existsSync(path.join(stagedPluginCopy, 'hooks', 'lib-self-update.mjs'))) {
        fs.writeFileSync(path.join(stagedPluginCopy, 'hooks', 'lib-self-update.mjs'), 'export const OK = true;\n', 'utf8');
      }
      if (!fs.existsSync(path.join(stagedPluginCopy, 'hooks', 'self-update-cli.mjs'))) {
        fs.writeFileSync(path.join(stagedPluginCopy, 'hooks', 'self-update-cli.mjs'), '#!/usr/bin/env node\n', 'utf8');
      }
      installEurekaSwarm({ pluginDir: stagedPluginCopy, homeDir: stagedHome, targets: 'antigravity', skipTests: true });
      assert.equal(runEurekaDoctor({ pluginDir: stagedPluginCopy, homeDir: stagedHome }).ok, true);
      fs.unlinkSync(path.join(stagedHome, `.${SLUG}`, 'runtime', 'hooks', 'self-update-cli.mjs'));
      const brokenSelfUpdDoc = runEurekaDoctor({ pluginDir: stagedPluginCopy, homeDir: stagedHome });
      assert.equal(brokenSelfUpdDoc.ok, false);
      assert.equal(brokenSelfUpdDoc.checks.find((c) => c.check === 'central-runtime-hub').ok, false);
    } finally {
      fs.rmSync(stagedPluginCopy, { recursive: true, force: true });
      fs.rmSync(stagedHome, { recursive: true, force: true });
    }

    // Workspace install + workspace uninstall preserves global gitCommitSha, sourceRepoDir, and <hubRoot>/bin
    installEurekaSwarm({ homeDir: tmpHome, workspaceDir: tmpWs, skipTests: true });
    uninstallEurekaSwarm({ homeDir: tmpHome, workspaceDir: tmpWs });
    const receiptAfterWsUn = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    assert.equal(receiptAfterWsUn.gitCommitSha, expectedHead);
    assert.equal(path.resolve(receiptAfterWsUn.sourceRepoDir), REPO_ROOT);
    assert.equal(fs.existsSync(installedLauncher), true);

    // 3. Build cross-platform mock claude / codex / gemini executables in mockBin
    const mockDriverScript = path.join(mockBin, 'mock-runner-driver.mjs');
    fs.writeFileSync(
      mockDriverScript,
      [
        "import * as fs from 'node:fs';",
        'const runnerName = process.argv[2];',
        'const forwardedArgs = process.argv.slice(3);',
        'const logPath = process.env.MOCK_RUN_LOG_PATH;',
        'const mode = process.env.MOCK_SIGNAL_MODE || "once";',
        'const prev = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").trim().split(/\\r?\\n/).filter(Boolean) : [];',
        'const runIndex = prev.length + 1;',
        'const sigFile = process.env.EUREKA_RESTART_SIGNAL_FILE || "";',
        'fs.appendFileSync(logPath, JSON.stringify({',
        '  runIndex,',
        '  runnerName,',
        '  args: forwardedArgs,',
        '  cwd: process.cwd(),',
        '  launcherActive: process.env.EUREKA_LAUNCHER_ACTIVE,',
        '  launcherCli: process.env.EUREKA_LAUNCHER_CLI,',
        '  sigFile,',
        '}) + "\\n", "utf8");',
        'if (mode === "once" && runIndex === 1 && sigFile) {',
        '  fs.writeFileSync(sigFile, JSON.stringify({',
        '    restart: true,',
        '    cwd: process.env.MOCK_NEXT_CWD || process.cwd(),',
        '    handoffPrompt: "研究课题X",',
        '    upgradedToVersion: "2.7.0",',
        '    upgradedToCommit: "abcdef1234567",',
        '  }), "utf8");',
        '} else if (mode === "infinite" && sigFile) {',
        '  fs.writeFileSync(sigFile, JSON.stringify({',
        '    restart: true,',
        '    handoffPrompt: "无限重启保护测试",',
        '    upgradedToVersion: "2.7.0",',
        '    upgradedToCommit: "1234567890abcdef",',
        '  }), "utf8");',
        '}',
      ].join('\n') + '\n',
      'utf8'
    );

    for (const cliName of ['claude', 'codex', 'gemini']) {
      if (process.platform === 'win32') {
        const shimJs = path.join(mockBin, `${cliName}-entry.mjs`);
        fs.writeFileSync(
          shimJs,
          `import { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, [${JSON.stringify(mockDriverScript)}, ${JSON.stringify(cliName)}, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });\nprocess.exit(r.status ?? 0);\n`,
          'utf8'
        );
        fs.writeFileSync(
          path.join(mockBin, `${cliName}.cmd`),
          `@echo off\r\n"${process.execPath}" "${shimJs}" %*\r\n`,
          'utf8'
        );
      } else {
        const posixBin = path.join(mockBin, cliName);
        fs.writeFileSync(
          posixBin,
          `#!/usr/bin/env node\nimport { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, [${JSON.stringify(mockDriverScript)}, ${JSON.stringify(cliName)}, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });\nprocess.exit(r.status ?? 0);\n`,
          { mode: 0o755 }
        );
        fs.chmodSync(posixBin, 0o755);
      }
    }

    // 3a. Claude auto-restart via `--mock-bin-dir`: Run #1 writes signal -> Run #2 respawns in nextCwd with positional continuation prompt
    const claudeLog = path.join(mockBin, 'claude-runs.jsonl');
    const claudeRun = runNodeScript(
      installedLauncher,
      ['--mock-bin-dir', mockBin, 'claude', '--dangerously-skip-permissions'],
      {
        cwd: tmpHome,
        env: { MOCK_RUN_LOG_PATH: claudeLog, MOCK_NEXT_CWD: nextCwd, MOCK_SIGNAL_MODE: 'once' },
      }
    );
    assert.equal(claudeRun.status, 0, claudeRun.stderr || claudeRun.stdout);
    assert.match(
      claudeRun.stdout,
      /\[eureka\] Upgraded to v2\.7\.0 \(abcdef1\) — auto-restarting fresh claude conversation\.\.\./
    );
    const claudeRecords = fs
      .readFileSync(claudeLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((l) => JSON.parse(l));
    assert.equal(claudeRecords.length, 2);
    assert.equal(claudeRecords[0].launcherActive, '1');
    assert.equal(claudeRecords[0].launcherCli, 'claude');
    assert.deepEqual(claudeRecords[0].args, ['--dangerously-skip-permissions']);
    assert.equal(fs.existsSync(claudeRecords[0].sigFile), false, 'Signal file must be deleted immediately on restart');
    assert.equal(fs.realpathSync(claudeRecords[1].cwd), fs.realpathSync(nextCwd));
    assert.deepEqual(claudeRecords[1].args, [
      '--dangerously-skip-permissions',
      '[已升级至 Eureka Research Swarm v2.7.0] 请继续执行刚才的任务：\n研究课题X',
    ]);
    assert.equal(fs.existsSync(claudeRecords[1].sigFile), false);

    // 3b. Gemini auto-restart via PATH lookup: Run #2 passes `-i <continuationPrompt>` for interactive initial prompt
    const geminiLog = path.join(mockBin, 'gemini-runs.jsonl');
    const geminiRun = runNodeScript(installedLauncher, ['gemini', '--yolo'], {
      cwd: tmpHome,
      env: {
        PATH: `${mockBin}${path.delimiter}${process.env.PATH || ''}`,
        MOCK_RUN_LOG_PATH: geminiLog,
        MOCK_NEXT_CWD: nextCwd,
        MOCK_SIGNAL_MODE: 'once',
      },
    });
    assert.equal(geminiRun.status, 0, geminiRun.stderr || geminiRun.stdout);
    const geminiRecords = fs
      .readFileSync(geminiLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((l) => JSON.parse(l));
    assert.equal(geminiRecords.length, 2);
    assert.deepEqual(geminiRecords[1].args, [
      '--yolo',
      '-i',
      '[已升级至 Eureka Research Swarm v2.7.0] 请继续执行刚才的任务：\n研究课题X',
    ]);

    // 3c. MAX_AUTO_RESTARTS = 3 loop protection prevents infinite restart storms (1 initial + 3 restarts = 4 runs total)
    const loopLog = path.join(mockBin, 'codex-loop.jsonl');
    const loopRun = runNodeScript(installedLauncher, ['--mock-bin-dir', mockBin, 'codex'], {
      cwd: tmpHome,
      env: { MOCK_RUN_LOG_PATH: loopLog, MOCK_SIGNAL_MODE: 'infinite' },
    });
    assert.equal(loopRun.status, 0);
    const loopRecords = fs
      .readFileSync(loopLog, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((l) => JSON.parse(l));
    assert.equal(loopRecords.length, 4);

    // 4. Uninstall via `--target all` removes <hubRoot>/bin cleanly while preserving wisdom/, diagnostics/, and www/
    const sentinelWisdom = path.join(hubRoot, 'wisdom', 'keep.txt');
    const sentinelDiag = path.join(hubRoot, 'diagnostics', 'keep.txt');
    const sentinelPortal = path.join(hubRoot, 'www', 'keep.txt');
    fs.writeFileSync(sentinelWisdom, 'wisdom-ok\n', 'utf8');
    fs.writeFileSync(sentinelDiag, 'diag-ok\n', 'utf8');
    fs.writeFileSync(sentinelPortal, 'portal-ok\n', 'utf8');

    const unRes = uninstallEurekaSwarm({ homeDir: tmpHome, targets: 'all' });
    assert.equal(unRes.ok, true);
    assert.equal(fs.existsSync(binDir), false);
    assert.equal(fs.existsSync(path.join(hubRoot, 'runtime')), false);
    assert.equal(fs.existsSync(receiptPath), false);
    assert.equal(fs.existsSync(sentinelWisdom), true);
    assert.equal(fs.existsSync(sentinelDiag), true);
    assert.equal(fs.existsSync(sentinelPortal), true);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(nextCwd, { recursive: true, force: true });
    fs.rmSync(mockBin, { recursive: true, force: true });
  }
});
