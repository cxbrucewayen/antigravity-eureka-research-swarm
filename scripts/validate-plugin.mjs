#!/usr/bin/env node
/**
 * Cross-Host & Official Antigravity Swarm Plugin Spec Validator (v2.3.0).
 * Verifies official Antigravity 2.0 plugin constraints, Agent Skills Open Standard limits,
 * role/orchestrator SKILL.md line budgets, and 9-host thin-shell adapter contracts
 * (incl. v2.3 Claude/Codex `Bash` PreToolUse lease guard and Codex `tool_timeout_sec = 1800`).
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { ROLE_SUFFIX_META, buildAllHostConfigs, parseSkillFrontmatter } from './host-adapters.mjs';

const ALLOWED_PLUGIN_FIELDS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'disabled',
]);

const GROUPED_HOOK_EVENTS = new Set(['PreToolUse', 'PostToolUse']);
const FLAT_HOOK_EVENTS = new Set(['SessionStart', 'PreInvocation', 'PostInvocation', 'Stop']);
const GSTACK_COLLISION_RE = /^(pm-|qa-|reviewer)/i;
const RESERVED_SWARM_ROLE_RE = /^(coordinator|all|narrator|monitor)$/i;
const FORBIDDEN_ARG_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORBIDDEN_STATIC_HOST_DIRS = ['.claude', '.claude-plugin', '.codex', '.codex-plugin', '.cursor', '.windsurf', '.opencode'];

export const TOP_LEVEL_HOOK_ENTRYPOINTS = Object.freeze(
  new Set([
    'research-ledger-cli.mjs',
    'resource-steward-cli.mjs',
    'self-update-cli.mjs',
    'forge-agent-cli.mjs',
    'swarm-lock-cli.mjs',
    'swarm-mcp-server.mjs',
    'pre-tool-write.mjs',
    'pre-tool-bash.mjs',
    'pre-prompt-sticky.mjs',
    'stop-gate.mjs',
  ])
);

export const FOUNDATION_HOOK_MODULES = Object.freeze(
  new Set([
    'lib-canonical-paths.mjs',
    'lib-evidence-policy.mjs',
    'lib-epistemic-design.mjs',
    'lib-experimental-rigor.mjs',
    'lib-ultra-transfer.mjs',
    'lib-figure-lint.mjs',
    'lib-image-provider.mjs',
    'lib-hero-overview-lint.mjs',
    'lib-math-theory-lint.mjs',
    'lib-swarm-scope.mjs',
    'lib-workspace-policy.mjs',
    'lib-swarm-diagnostics.mjs',
    'lib-self-update.mjs',
    'lib-write-attribution.mjs',
    'lib-message-index.mjs',
    'lib-runtime-control.mjs',
    'lib-state-lock.mjs',
    'lib-candidate-lifecycle.mjs',
    'lib-experiment-journal.mjs',
    'lib-round-barrier.mjs',
    'lib-decision-packet.mjs',
  ])
);

export const HIGHER_LAYER_HOOK_MODULES = Object.freeze(
  new Set([
    'lib-worktree-guard.mjs',
    'lib-board-store.mjs',
    'lib-control-channel.mjs',
    'lib-experiment-evidence.mjs',
    'lib-experiment-channel.mjs',
    'lib-feedback-gate.mjs',
    'lib-reactor-scheduler.mjs',
    'lib-round-coordination.mjs',
    'lib-context-router.mjs',
    'lib-worktree-sandbox.mjs',
    'lib-swarm-reactor.mjs',
    'lib-ledger-budget.mjs',
    'lib-workspace-layout.mjs',
    'lib-topic-memory.mjs',
  ])
);

export const HOOK_MODULE_LINE_CEILINGS = Object.freeze({
  'research-ledger-cli.mjs': 1300,
  'swarm-mcp-server.mjs': 1950,
  'stop-gate.mjs': 2100,
  'lib-canonical-paths.mjs': 650,
  'lib-evidence-policy.mjs': 300,
  'lib-epistemic-design.mjs': 1300,
  'lib-experimental-rigor.mjs': 1050,
  'lib-ultra-transfer.mjs': 800,
  'lib-figure-lint.mjs': 900,
  'lib-image-provider.mjs': 400,
  'lib-hero-overview-lint.mjs': 550,
  'lib-math-theory-lint.mjs': 600,
  'lib-portal-hero-studio.mjs': 950,
  'lib-worktree-guard.mjs': 1750,
  'lib-workspace-policy.mjs': 650,
  'lib-board-store.mjs': 1200,
  'lib-message-index.mjs': 180,
  'lib-state-lock.mjs': 100,
  'lib-runtime-control.mjs': 240,
  'lib-control-channel.mjs': 250,
  'lib-candidate-lifecycle.mjs': 300,
  'lib-experiment-journal.mjs': 200,
  'lib-experiment-evidence.mjs': 180,
  'lib-experiment-channel.mjs': 260,
  'lib-feedback-gate.mjs': 100,
  'lib-domain-adapter-runtime.mjs': 140,
  'lib-reactor-scheduler.mjs': 240,
  'lib-round-coordination.mjs': 240,
  'lib-context-router.mjs': 150,
  'lib-round-barrier.mjs': 180,
  'lib-decision-packet.mjs': 240,
  'lib-worktree-sandbox.mjs': 1300,
  'lib-swarm-reactor.mjs': 2000,
  'lib-ledger-budget.mjs': 2100,
  'lib-workspace-layout.mjs': 2500,
  'lib-topic-memory.mjs': 3050,
  'lib-evolution-core.mjs': 4350,
  'lib-retro-curator.mjs': 5100,
});

function parseArgs(argv) {
  const out = Object.create(null);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (!k || FORBIDDEN_ARG_KEYS.has(k)) {
        if (next && !next.startsWith('--')) i++;
        continue;
      }
      if (!next || next.startsWith('--')) out[k] = true;
      else {
        out[k] = next;
        i++;
      }
    }
  }
  return out;
}

function walkFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

function validateMcpManifestFile(mcpFilePath, label, pluginName, errors, warnings) {
  if (!fs.existsSync(mcpFilePath)) return;
  try {
    const mcp = JSON.parse(fs.readFileSync(mcpFilePath, 'utf8'));
    const servers = mcp?.mcpServers || {};
    if (pluginName && Object.hasOwn(servers, `${pluginName}-board`)) {
      errors.push(
        `${label} must NOT mount portable board MCP "${pluginName}-board" inside Antigravity native plugin (conflicts with built-in /swarm).`
      );
    }
    for (const srvName of Object.keys(servers)) {
      if (pluginName && !srvName.startsWith(`${pluginName}-`)) {
        warnings.push(`${label} server "${srvName}" should be prefixed with "${pluginName}-" (MCP server names are global).`);
      }
    }
  } catch (err) {
    errors.push(`Invalid JSON in ${label}: ${err.message}`);
  }
}

function stripCommentsPreservingStrings(source) {
  const len = source.length;
  let out = '';
  let i = 0;
  let quote = '';
  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';
    if (quote) {
      if (ch === '\\') {
        out += source.slice(i, Math.min(len, i + 2));
        i += 2;
        continue;
      }
      if (ch === quote || ((quote === "'" || quote === '"') && (ch === '\n' || ch === '\r'))) {
        quote = '';
      }
      out += ch;
      i++;
      continue;
    }
    if (ch === '\\') {
      out += source.slice(i, Math.min(len, i + 2));
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseRelativeHookImports(source, fileDir, hooksDir) {
  const cleaned = stripCommentsPreservingStrings(source);
  const specifiers = new Set();
  const patterns = [
    /(?:^|[;\r\n])\s*(?:import|export)\s+(?:[^'"`]*?\bfrom\s+)?['"](\.[^'"]+?\.mjs)['"]/g,
    /\bimport\s*\(\s*['"](\.[^'"]+?\.mjs)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    for (const match of cleaned.matchAll(re)) {
      const rawSpec = match[1];
      const resolvedTarget = path.resolve(fileDir, rawSpec);
      if (path.dirname(resolvedTarget) === path.resolve(hooksDir)) {
        specifiers.add(path.basename(resolvedTarget));
      }
    }
  }
  return [...specifiers];
}

function loadCanonicalRolePartitionKeys(policyFilePath) {
  const absPath = path.resolve(policyFilePath);
  try {
    const req = createRequire(import.meta.url);
    if (req.cache && req.cache[absPath]) {
      delete req.cache[absPath];
    }
    const mod = req(absPath);
    if (mod && mod.CANONICAL_ROLE_PARTITIONS && typeof mod.CANONICAL_ROLE_PARTITIONS === 'object') {
      return { ok: true, roles: Object.keys(mod.CANONICAL_ROLE_PARTITIONS) };
    }
    return { ok: false, error: 'CANONICAL_ROLE_PARTITIONS export missing or not an object' };
  } catch (err) {
    if (err && err.code !== 'ERR_REQUIRE_ESM' && err.code !== 'ERR_REQUIRE_ASYNC_MODULE') {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
  const probe = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      'import { pathToFileURL } from "node:url"; const m = await import(pathToFileURL(process.argv[1]).href); if (!m.CANONICAL_ROLE_PARTITIONS || typeof m.CANONICAL_ROLE_PARTITIONS !== "object") process.exit(3); console.log(JSON.stringify(Object.keys(m.CANONICAL_ROLE_PARTITIONS)));',
      absPath,
    ],
    { encoding: 'utf8', timeout: 5000 }
  );
  if (probe.status !== 0) {
    return {
      ok: false,
      error: (probe.stderr || probe.stdout || `exit ${probe.status}`).trim(),
    };
  }
  try {
    const parsed = JSON.parse(probe.stdout.trim());
    return Array.isArray(parsed) ? { ok: true, roles: parsed } : { ok: false, error: 'invalid role keys output' };
  } catch (parseErr) {
    return { ok: false, error: parseErr instanceof Error ? parseErr.message : String(parseErr) };
  }
}

/**
 * Pillar 3 Permanent Anti-Bloat Architectural Gates:
 *   (a) 3-color DFS zero-cycle & strict one-way layering gate across `<pluginDir>/hooks/*.mjs`
 *   (b) Standardized module & thin-entrypoint line-budget ceiling gate
 *   (c) SSOT 15-role registry parity gate (`ROLE_SUFFIX_META` <-> `CANONICAL_ROLE_PARTITIONS`)
 */
export function validateHooksArchitectureContract(pluginDir, errors = [], _warnings = []) {
  const root = path.resolve(pluginDir);
  const hooksDir = path.join(root, 'hooks');
  if (!fs.existsSync(hooksDir)) {
    return { checkedModules: 0, cycles: [] };
  }

  let dirEntries = [];
  try {
    dirEntries = fs.readdirSync(hooksDir, { withFileTypes: true });
  } catch (err) {
    errors.push(`hooks architecture error: unable to read hooks directory "${hooksDir}": ${err.message}`);
    return { checkedModules: 0, cycles: [] };
  }

  const mjsFiles = dirEntries
    .filter((ent) => ent.isFile() && ent.name.endsWith('.mjs'))
    .map((ent) => ent.name)
    .sort();
  if (mjsFiles.length === 0) {
    return { checkedModules: 0, cycles: [] };
  }

  const adj = new Map();

  for (const fileName of mjsFiles) {
    const fullPath = path.join(hooksDir, fileName);
    const rawText = fs.readFileSync(fullPath, 'utf8');
    const lineCount = rawText.length === 0 ? 0 : rawText.replace(/\r?\n$/, '').split(/\r?\n/).length;

    // (b) Standardized Module Line-Budget Ceiling Gate (enforced only on present modules)
    if (Object.hasOwn(HOOK_MODULE_LINE_CEILINGS, fileName)) {
      const ceiling = HOOK_MODULE_LINE_CEILINGS[fileName];
      if (lineCount > ceiling) {
        errors.push(
          `hooks architecture error: hooks/${fileName} exceeds standardized line-budget ceiling (${lineCount} lines > ${ceiling} max). Split domain responsibilities instead of growing a God File.`
        );
      }
    }

    const deps = parseRelativeHookImports(rawText, hooksDir, hooksDir);
    adj.set(fileName, deps);

    const isLibModule = fileName.startsWith('lib-');
    const isFoundationModule = FOUNDATION_HOOK_MODULES.has(fileName);

    for (const dep of deps) {
      // (a.1) No `lib-*.mjs` module may ever import a top-level CLI/hook/server entrypoint
      if (
        isLibModule &&
        (TOP_LEVEL_HOOK_ENTRYPOINTS.has(dep) || dep.endsWith('-cli.mjs') || dep.endsWith('-server.mjs'))
      ) {
        errors.push(
          `hooks architecture error: upward entrypoint import forbidden ("hooks/${fileName}" -> "./${dep}"). Domain lib-*.mjs modules must never import top-level CLI/hook/server entrypoints.`
        );
      }

      // (a.2) Layer-0/1 foundation modules must never import higher-layer orchestration/ledger/sandbox modules
      if (isFoundationModule && HIGHER_LAYER_HOOK_MODULES.has(dep)) {
        errors.push(
          `hooks architecture error: Layer-0/1 foundation purity violation ("hooks/${fileName}" -> "./${dep}"). Foundation modules must remain decoupled from higher-layer orchestration/ledger modules.`
        );
      }
    }
  }

  // (a.3) 3-Color DFS Zero-Cycle Gate (`0` = unvisited, `1` = visiting, `2` = visited)
  const color = new Map();
  const stack = [];
  const cycles = [];
  const recordedCycleSigs = new Set();

  const dfs = (node) => {
    color.set(node, 1);
    stack.push(node);
    for (const nxt of adj.get(node) || []) {
      if (!adj.has(nxt)) continue;
      const st = color.get(nxt) || 0;
      if (st === 1) {
        const cycleSlice = [...stack.slice(stack.indexOf(nxt)), nxt];
        const sig = cycleSlice.join('->');
        if (!recordedCycleSigs.has(sig)) {
          recordedCycleSigs.add(sig);
          cycles.push(cycleSlice);
          errors.push(`hooks architecture error: circular ESM import cycle detected in hooks/: ${cycleSlice.join(' -> ')}`);
        }
      } else if (st === 0) {
        dfs(nxt);
      }
    }
    stack.pop();
    color.set(node, 2);
  };

  for (const fileName of mjsFiles) {
    if (!color.get(fileName)) {
      dfs(fileName);
    }
  }

  // (c) SSOT 15-Role Registry Parity Gate (when `lib-workspace-policy.mjs` exists in `<pluginDir>/hooks/`)
  const policyPath = path.join(hooksDir, 'lib-workspace-policy.mjs');
  if (fs.existsSync(policyPath)) {
    const expectedRoles = Object.values(ROLE_SUFFIX_META)
      .map((meta) => meta.rosterName)
      .sort();
    const loaded = loadCanonicalRolePartitionKeys(policyPath);
    if (!loaded.ok) {
      errors.push(
        `hooks architecture error: unable to load CANONICAL_ROLE_PARTITIONS from hooks/lib-workspace-policy.mjs (${loaded.error}).`
      );
    } else {
      const actualSet = new Set(loaded.roles);
      const expectedSet = new Set(expectedRoles);
      const missingRoles = expectedRoles.filter((r) => !actualSet.has(r));
      const extraRoles = [...actualSet].filter((r) => !expectedSet.has(r)).sort();
      if (missingRoles.length > 0 || extraRoles.length > 0 || actualSet.size !== expectedSet.size) {
        errors.push(
          `hooks architecture error: SSOT 18-role registry parity mismatch between scripts/host-adapters.mjs ROLE_SUFFIX_META and hooks/lib-workspace-policy.mjs CANONICAL_ROLE_PARTITIONS (missing: [${missingRoles.join(', ')}]; extra: [${extraRoles.join(', ')}]).`
        );
      }
    }
  }

  return { checkedModules: mjsFiles.length, cycles };
}

export function validateHostAdaptersContract(pluginDir, errors = [], _warnings = []) {
  const cfg = buildAllHostConfigs({ pluginDir });
  const srv = cfg.meta.mcpServerName;

  if (cfg.antigravity.mountsPortableMcp !== false) {
    errors.push('host-adapters contract error: Antigravity shell must not mount portable board MCP.');
  }

  // Claude Code contract
  const claudeMcp = cfg.claude.mcpJson?.mcpServers?.[srv];
  if (!claudeMcp || claudeMcp.command !== 'node' || !claudeMcp.args?.includes('--mcp')) {
    errors.push(`host-adapters contract error: Claude .mcp.json missing valid "${srv}" --mcp command.`);
  }
  const claudePrompt = cfg.claude.hooksJson?.hooks?.UserPromptSubmit?.[0]?.hooks?.[0];
  const claudeSession = cfg.claude.hooksJson?.hooks?.SessionStart?.[0];
  if (!/pre-prompt-sticky\.mjs"/.test(claudePrompt?.command || '') || claudePrompt?.timeout !== 10) {
    errors.push('host-adapters contract error: Claude hooks/hooks.json UserPromptSubmit must run pre-prompt-sticky.mjs (timeout 10).');
  }
  if (claudeSession?.matcher !== 'resume|compact' || !/pre-prompt-sticky\.mjs"/.test(claudeSession?.hooks?.[0]?.command || '')) {
    errors.push('host-adapters contract error: Claude hooks/hooks.json SessionStart must match "resume|compact" running pre-prompt-sticky.mjs.');
  }
  if (cfg.claude.hooksJson?.hooks?.PreToolUse?.[0]?.hooks?.[0]?.timeout !== 10) {
    errors.push('host-adapters contract error: Claude hooks/hooks.json PreToolUse timeout must be 10 (seconds).');
  }
  const claudeBash = cfg.claude.hooksJson?.hooks?.PreToolUse?.[1];
  if (claudeBash?.matcher !== 'Bash' || !/pre-tool-bash\.mjs"/.test(claudeBash?.hooks?.[0]?.command || '') || claudeBash?.hooks?.[0]?.timeout !== 10) {
    errors.push('host-adapters contract error: Claude hooks/hooks.json PreToolUse[1] must be a "Bash" matcher running pre-tool-bash.mjs (timeout 10).');
  }

  // Codex CLI contract
  if (!cfg.codex.tomlBlock.includes(`[mcp_servers."${srv}"]`)) {
    errors.push(`host-adapters contract error: Codex config.toml block missing [mcp_servers."${srv}"].`);
  }
  if (!/^tool_timeout_sec = 1800$/m.test(cfg.codex.tomlBlock)) {
    errors.push('host-adapters contract error: Codex config.toml block must set tool_timeout_sec = 1800 for multi-turn --resume board calls.');
  }
  const codexPrompt = cfg.codex.hooksJson?.hooks?.UserPromptSubmit?.[0]?.hooks?.[0];
  const codexSession = cfg.codex.hooksJson?.hooks?.SessionStart?.[0];
  if (!/pre-prompt-sticky\.mjs"/.test(codexPrompt?.commandWindows || '') || codexPrompt?.timeout !== 10) {
    errors.push('host-adapters contract error: Codex hooks.json UserPromptSubmit must run pre-prompt-sticky.mjs (with commandWindows, timeout 10).');
  }
  if (codexSession?.matcher !== 'resume|compact' || !/pre-prompt-sticky\.mjs"/.test(codexSession?.hooks?.[0]?.commandWindows || '')) {
    errors.push('host-adapters contract error: Codex hooks.json SessionStart must match "resume|compact" running pre-prompt-sticky.mjs (with commandWindows).');
  }
  if (!cfg.codex.hooksJson?.hooks?.PreToolUse?.[0]?.hooks?.[0]?.commandWindows) {
    errors.push('host-adapters contract error: Codex hooks.json missing commandWindows entry.');
  }
  const codexBash = cfg.codex.hooksJson?.hooks?.PreToolUse?.[1];
  if (
    codexBash?.matcher !== 'Bash|exec_command|shell|shell_command|local_shell' ||
    !/pre-tool-bash\.mjs"/.test(codexBash?.hooks?.[0]?.commandWindows || '')
  ) {
    errors.push(
      'host-adapters contract error: Codex hooks.json PreToolUse[1] must be a "Bash|exec_command|shell|shell_command|local_shell" matcher running pre-tool-bash.mjs (with commandWindows).'
    );
  }
  for (const sk of cfg.meta.skills) {
    const yaml = cfg.codex.openAiYamls[sk.folderName] || '';
    const expectedPolicy = `allow_implicit_invocation: ${sk.isOrchestrator ? 'true' : 'false'}`;
    if (!yaml.includes(expectedPolicy)) {
      errors.push(`host-adapters contract error: Codex openai.yaml for "${sk.folderName}" missing "${expectedPolicy}".`);
    }
  }

  // Gemini CLI contract (15000ms timeout, BeforeAgent + BeforeTool + AfterAgent)
  const gemBeforeAgent = cfg.gemini.hooksJson?.hooks?.BeforeAgent?.[0]?.hooks?.[0];
  const gemPre = cfg.gemini.hooksJson?.hooks?.BeforeTool?.[0]?.hooks?.[0];
  const gemAfter = cfg.gemini.hooksJson?.hooks?.AfterAgent?.[0]?.hooks?.[0];
  if (gemBeforeAgent?.timeout !== 15000 || !/pre-prompt-sticky\.mjs"/.test(gemBeforeAgent?.command || '') || gemPre?.timeout !== 15000 || gemAfter?.timeout !== 15000) {
    errors.push('host-adapters contract error: Gemini CLI hooks/hooks.json BeforeAgent/BeforeTool/AfterAgent timeout must strictly be 15000 (milliseconds).');
  }

  // Cursor contract
  if (cfg.cursor.hooksJson?.version !== 1 || cfg.cursor.hooksJson?.hooks?.preToolUse?.[0]?.failClosed !== true) {
    errors.push('host-adapters contract error: Cursor hooks.json requires version: 1 and failClosed: true.');
  }
  if (cfg.cursor.agents['res-reviewer.md'] && !cfg.cursor.agents['res-reviewer.md'].includes('readonly: true')) {
    errors.push('host-adapters contract error: Cursor res-reviewer.md must set readonly: true.');
  }
  if (cfg.cursor.agents['res-art-critic.md'] && !cfg.cursor.agents['res-art-critic.md'].includes('readonly: true')) {
    errors.push('host-adapters contract error: Cursor res-art-critic.md must set readonly: true.');
  }

  // VS Code Copilot ("servers") & OpenCode ("mcp" + array command + "environment")
  if (!cfg.vscode.mcpJson?.servers?.[srv] || Object.hasOwn(cfg.vscode.mcpJson, 'mcpServers')) {
    errors.push('host-adapters contract error: VS Code .vscode/mcp.json must use top-level "servers" key.');
  }
  const ocMcp = cfg.opencode.opencodeJson?.mcp?.[srv];
  if (!ocMcp || ocMcp.type !== 'local' || !Array.isArray(ocMcp.command) || !ocMcp.environment) {
    errors.push('host-adapters contract error: OpenCode opencode.json must use "mcp", type "local", array "command", and "environment".');
  }

  // Windsurf & Roo Code contracts
  if (!Array.isArray(cfg.windsurf.hooksJson?.hooks?.pre_write_code)) {
    errors.push('host-adapters contract error: Windsurf hooks.json missing pre_write_code handler.');
  }
  if (cfg.meta.skills.some((s) => !s.isOrchestrator) && (!Array.isArray(cfg.roo.roomodesJson?.customModes) || cfg.roo.roomodesJson.customModes.length === 0)) {
    errors.push('host-adapters contract error: Roo .roomodes customModes is empty.');
  }

  return cfg;
}

export function validatePlugin(pluginDir) {
  const errors = [];
  const warnings = [];
  const root = path.resolve(pluginDir);

  if (!fs.existsSync(root)) {
    return { ok: false, errors: [`Plugin directory not found: ${root}`], warnings };
  }

  // 0. Guard against static host duplicate directories inside plugin/
  for (const forbiddenDir of FORBIDDEN_STATIC_HOST_DIRS) {
    if (fs.existsSync(path.join(root, forbiddenDir))) {
      errors.push(
        `Static host shell directory "${forbiddenDir}" found inside plugin/. Keep plugin/ as single source of truth and generate thin shells via install.mjs.`
      );
    }
  }

  // 1. Validate plugin.json against Antigravity official allowlist
  const manifestPath = path.join(root, 'plugin.json');
  let manifest = null;
  if (!fs.existsSync(manifestPath)) {
    errors.push('Missing required plugin.json at plugin root.');
  } else {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (err) {
      errors.push(`Invalid JSON in plugin.json: ${err.message}`);
    }
  }

  const pluginName = manifest?.name || '';
  if (manifest) {
    for (const key of Object.keys(manifest)) {
      if (!ALLOWED_PLUGIN_FIELDS.has(key)) {
        errors.push(`plugin.json contains unsupported top-level field "${key}" (Antigravity silently discards unknown fields).`);
      }
    }
    if (typeof pluginName !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(pluginName)) {
      errors.push(`plugin.json "name" must be lowercase kebab-case, got "${pluginName}".`);
    }
    if (typeof manifest.description !== 'string' || manifest.description.trim().length < 10) {
      errors.push('plugin.json "description" should be a clear one- or two-sentence summary.');
    }
    if (manifest.logo !== undefined) {
      if (typeof manifest.logo !== 'string' || /^https?:\/\//i.test(manifest.logo) || path.isAbsolute(manifest.logo)) {
        errors.push(`plugin.json "logo" must be a relative path inside the plugin directory, got "${manifest.logo}".`);
      } else if (!/\.(svg|png|jpg|jpeg|webp)$/i.test(manifest.logo)) {
        errors.push(`plugin.json "logo" must end in .svg/.png/.jpg/.jpeg/.webp, got "${manifest.logo}".`);
      } else if (!fs.existsSync(path.join(root, manifest.logo))) {
        errors.push(`plugin.json "logo" target does not exist: ${manifest.logo}`);
      }
    }
    if (manifest.suggestedPrompts !== undefined) {
      if (!Array.isArray(manifest.suggestedPrompts)) {
        errors.push('plugin.json "suggestedPrompts" must be an array of strings.');
      } else {
        if (manifest.suggestedPrompts.length > 3) {
          errors.push(`plugin.json "suggestedPrompts" supports at most 3 items (found ${manifest.suggestedPrompts.length}).`);
        }
        if (manifest.suggestedPrompts.some((p) => typeof p !== 'string' || !p.trim())) {
          errors.push('plugin.json "suggestedPrompts" must contain non-empty strings.');
        }
      }
    }
  }

  // 1b. Single-Source Version Parity Gate (prevents manifest vs SKILL.md vs package.json version split-brain)
  const manifestVersion = typeof manifest?.version === 'string' ? manifest.version.trim() : '';
  const repoPkgPath = path.resolve(root, '..', 'package.json');
  let repoPkgVersion = '';
  if (fs.existsSync(repoPkgPath)) {
    try {
      const repoPkg = JSON.parse(fs.readFileSync(repoPkgPath, 'utf8'));
      repoPkgVersion = typeof repoPkg?.version === 'string' ? repoPkg.version.trim() : '';
    } catch {
      /* ignore malformed outer package.json */
    }
  }
  const enforceStrictManifestSkillVersion = Boolean(manifestVersion && (!repoPkgVersion || repoPkgVersion === manifestVersion));
  if (enforceStrictManifestSkillVersion && typeof manifest?.description === 'string') {
    const descVerMatch = /\(v(\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?)\)/i.exec(manifest.description);
    if (descVerMatch && descVerMatch[1] !== manifestVersion) {
      errors.push(
        `plugin.json version split-brain: "version" is "${manifestVersion}" while "description" advertises "v${descVerMatch[1]}".`
      );
    }
  }
  const agentsRule = path.join(root, 'rules', 'AGENTS.md');
  if (fs.existsSync(agentsRule)) {
    const rawRule = fs.readFileSync(agentsRule, 'utf8');
    if (rawRule.trimStart().startsWith('---')) {
      errors.push('rules/AGENTS.md must be plain Markdown without YAML frontmatter.');
    }
    const byteLen = Buffer.byteLength(rawRule, 'utf8');
    if (byteLen > 24000) {
      errors.push(`rules/AGENTS.md exceeds Antigravity 24,000-byte per-file cap (${byteLen} bytes).`);
    } else if (byteLen >= 1024) {
      warnings.push(
        `rules/AGENTS.md is ${byteLen} bytes; keep plugin always-on rules strictly under 1,024 bytes to preserve the global context budget.`
      );
    }
  }

  // 3. Validate hooks.json placement and structure (optional)
  const misplacedHooks = path.join(root, 'hooks', 'hooks.json');
  if (fs.existsSync(misplacedHooks)) {
    errors.push('Misplaced hooks/hooks.json detected: native Antigravity plugins MUST place hooks.json directly at the plugin root.');
  }
  const hooksPath = path.join(root, 'hooks.json');
  if (fs.existsSync(hooksPath)) {
    let hooksCfg = null;
    try {
      hooksCfg = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
    } catch (err) {
      errors.push(`Invalid JSON in hooks.json: ${err.message}`);
    }
    if (hooksCfg && typeof hooksCfg === 'object') {
      for (const [hookKey, spec] of Object.entries(hooksCfg)) {
        if (pluginName && !hookKey.startsWith(`${pluginName}-`)) {
          warnings.push(`hooks.json key "${hookKey}" should be prefixed with "${pluginName}-" to prevent collisions with other plugins.`);
        }
        if (!spec || typeof spec !== 'object') {
          errors.push(`hooks.json entry "${hookKey}" must be an object.`);
          continue;
        }
        for (const [eventKey, val] of Object.entries(spec)) {
          if (eventKey === 'enabled') continue;
          if (GROUPED_HOOK_EVENTS.has(eventKey)) {
            if (!Array.isArray(val)) {
              errors.push(`hooks.json "${hookKey}.${eventKey}" must be an array of { matcher, hooks } groups.`);
              continue;
            }
            for (const grp of val) {
              if (!grp || typeof grp.matcher !== 'string' || !Array.isArray(grp.hooks)) {
                errors.push(`hooks.json "${hookKey}.${eventKey}" group requires "matcher" (string) and "hooks" (array).`);
                continue;
              }
              for (const h of grp.hooks) checkHookCommand(h, root, `${hookKey}.${eventKey}`, errors);
            }
          } else if (FLAT_HOOK_EVENTS.has(eventKey)) {
            if (!Array.isArray(val)) {
              errors.push(`hooks.json "${hookKey}.${eventKey}" must be a flat array of handler objects.`);
              continue;
            }
            for (const h of val) {
              if (h && Array.isArray(h.hooks)) {
                errors.push(`hooks.json "${hookKey}.${eventKey}" must be a FLAT handler array, not grouped with { matcher, hooks }.`);
              } else {
                checkHookCommand(h, root, `${hookKey}.${eventKey}`, errors);
              }
            }
          } else {
            errors.push(`hooks.json "${hookKey}" has unknown event key "${eventKey}".`);
          }
        }
      }
    }
  }

  // 4. Validate skills/*/SKILL.md (Agent Skills Open Standard + line-count health check)
  const skillsDir = path.join(root, 'skills');
  let skillFolders = [];
  if (!fs.existsSync(skillsDir)) {
    errors.push('Missing skills/ directory.');
  } else {
    skillFolders = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    if (skillFolders.length === 0) {
      errors.push('skills/ directory contains no skill subdirectories.');
    }
    const seenSkillVersions = new Map();
    for (const dir of skillFolders) {
      const skillMd = path.join(skillsDir, dir.name, 'SKILL.md');
      if (!fs.existsSync(skillMd)) {
        errors.push(`Skill directory "skills/${dir.name}" is missing required SKILL.md.`);
        continue;
      }
      const text = fs.readFileSync(skillMd, 'utf8');
      const fm = parseSkillFrontmatter(text);
      if (!fm.ok) {
        errors.push(`skills/${dir.name}/SKILL.md is missing required YAML frontmatter.`);
        continue;
      }
      if (!fm.name) {
        errors.push(`skills/${dir.name}/SKILL.md frontmatter is missing "name".`);
      } else {
        if (fm.name !== dir.name) {
          errors.push(`skills/${dir.name}/SKILL.md frontmatter name "${fm.name}" does not match folder name "${dir.name}".`);
        }
        if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(fm.name)) {
          errors.push(`skills/${dir.name}/SKILL.md name "${fm.name}" must be lowercase hyphenated (<= 64 chars).`);
        }
      }
      if (!fm.description) {
        errors.push(`skills/${dir.name}/SKILL.md frontmatter is missing "description".`);
      } else {
        if (fm.description.length > 1024) {
          errors.push(
            `skills/${dir.name}/SKILL.md frontmatter "description" exceeds cross-host 1,024-char Open Standard limit (${fm.description.length} chars).`
          );
        }
        const skillVerMatch = /\(v(\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?)\)/.exec(fm.description);
        if (skillVerMatch) {
          seenSkillVersions.set(dir.name, skillVerMatch[1]);
        }
      }

      const lineCount = text.trimEnd().split(/\r?\n/).length;
      if (pluginName && dir.name.startsWith(`${pluginName}-`)) {
        if (lineCount < 64 || lineCount > 84) {
          warnings.push(
            `skills/${dir.name}/SKILL.md has ${lineCount} lines; keep specialist role skills strictly within 64..84 lines.`
          );
        }
      } else if (pluginName && dir.name === pluginName && skillFolders.length > 1) {
        if (lineCount < 96 || lineCount > 116) {
          warnings.push(
            `skills/${dir.name}/SKILL.md has ${lineCount} lines; keep orchestrator skill within 96..116 lines.`
          );
        }
      }
    }

    const distinctSkillVers = [...new Set(seenSkillVersions.values())];
    if (distinctSkillVers.length > 1) {
      errors.push(
        `SKILL.md version split-brain detected across skills/: found multiple versions [${distinctSkillVers.join(', ')}]. Unify all SKILL.md version tags.`
      );
    } else if (
      enforceStrictManifestSkillVersion &&
      distinctSkillVers.length === 1 &&
      distinctSkillVers[0] !== manifestVersion
    ) {
      errors.push(
        `SKILL.md version "${distinctSkillVers[0]}" does not match plugin.json version "${manifestVersion}".`
      );
    }

    if (pluginName) {
      const orchSkill = path.join(skillsDir, pluginName, 'SKILL.md');
      if (!fs.existsSync(orchSkill)) {
        errors.push(`Missing orchestrator skill at skills/${pluginName}/SKILL.md.`);
      }
      const briefs = path.join(skillsDir, pluginName, 'references', 'brief-templates.md');
      if (fs.existsSync(briefs)) {
        const briefText = fs.readFileSync(briefs, 'utf8');
        if (!briefText.includes(`[swarm:${pluginName}]`)) {
          warnings.push(`skills/${pluginName}/references/brief-templates.md does not include "[swarm:${pluginName}]" isolation markers.`);
        }
      }
    }
  }

  // 5. Validate mcp_config.json AND mcp_config.example.json (if present)
  validateMcpManifestFile(path.join(root, 'mcp_config.json'), 'mcp_config.json', pluginName, errors, warnings);
  validateMcpManifestFile(
    path.join(root, 'mcp_config.example.json'),
    'mcp_config.example.json',
    pluginName,
    errors,
    warnings
  );

  // 6. Check zero hardcoded personal paths inside plugin/
  const personalPathRe =
    /(?:[A-Za-z]:\\\\Users\\\\[a-zA-Z0-9._-]+|[A-Za-z]:\\Users\\[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+\/|\/home\/[a-zA-Z0-9._-]+\/)/;
  for (const file of walkFiles(root)) {
    if (!/\.(mjs|js|ts|json|md|sh|ps1|svg)$/i.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (personalPathRe.test(content)) {
      errors.push(`Hardcoded personal home path detected in ${path.relative(root, file)}`);
    }
  }

  // 7. Check repo-level ownership example for gstack-swarm & native Swarm reserved role collisions
  const ownershipExample = path.resolve(root, '..', 'examples', 'swarm-ownership.example.json');
  if (fs.existsSync(ownershipExample)) {
    try {
      const map = JSON.parse(fs.readFileSync(ownershipExample, 'utf8'));
      for (const roleName of Object.keys(map)) {
        const clean = roleName.replace(/^@/, '');
        if (GSTACK_COLLISION_RE.test(clean)) {
          warnings.push(
            `Role "${clean}" in examples/swarm-ownership.example.json matches gstack-swarm's built-in role regex (pm-*/qa-*/reviewer*). Rename it (e.g. "res-${clean}") to avoid cross-plugin collisions.`
          );
        } else if (RESERVED_SWARM_ROLE_RE.test(clean)) {
          warnings.push(
            `Role "${clean}" in examples/swarm-ownership.example.json collides with reserved Antigravity /swarm roster identifier (${clean}).`
          );
        }
      }
    } catch (err) {
      errors.push(`Invalid JSON in examples/swarm-ownership.example.json: ${err.message}`);
    }
  }

  // 8. Validate hooks architectural contracts (3-color DFS zero-cycle, layering purity, line ceilings, 15-role SSOT)
  if (fs.existsSync(path.join(root, 'hooks'))) {
    validateHooksArchitectureContract(root, errors, warnings);
  }

  // 9. Validate 9-host thin-shell adapter generation contracts on full swarm plugins
  if (errors.length === 0 && pluginName && fs.existsSync(path.join(root, 'hooks')) && skillFolders.length > 1) {
    validateHostAdaptersContract(root, errors, warnings);
  }

  return { ok: errors.length === 0, errors, warnings, pluginName };
}

function checkHookCommand(handler, pluginDir, loc, errors) {
  if (!handler || typeof handler.command !== 'string' || !handler.command.trim()) {
    errors.push(`hooks.json "${loc}" handler is missing required "command" string.`);
    return;
  }
  const relScript = /\.\/([a-zA-Z0-9_./-]+\.(?:mjs|js|sh|ps1))/.exec(handler.command);
  if (relScript) {
    const target = path.join(pluginDir, relScript[1]);
    if (!fs.existsSync(target)) {
      errors.push(`hooks.json "${loc}" references missing script "./${relScript[1]}".`);
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const targetDir = args.plugin || path.resolve(import.meta.dirname, '..', 'plugin');
  const res = validatePlugin(targetDir);
  const outerPkgPath = path.resolve(targetDir, '..', 'package.json');
  const pluginManifestPath = path.join(path.resolve(targetDir), 'plugin.json');
  if (fs.existsSync(outerPkgPath) && fs.existsSync(pluginManifestPath)) {
    try {
      const outerPkg = JSON.parse(fs.readFileSync(outerPkgPath, 'utf8'));
      const plugObj = JSON.parse(fs.readFileSync(pluginManifestPath, 'utf8'));
      if (outerPkg.version && plugObj.version && String(outerPkg.version).trim() !== String(plugObj.version).trim()) {
        res.errors.push(
          `Repository version mismatch: package.json version "${outerPkg.version}" != plugin/plugin.json version "${plugObj.version}".`
        );
        res.ok = false;
      }
    } catch {
      /* handled by validatePlugin */
    }
  }

  if (res.warnings.length > 0) {
    console.warn(`Warnings (${res.warnings.length}):`);
    for (const w of res.warnings) console.warn(`  - [WARN] ${w}`);
  }
  if (!res.ok) {
    console.error(`Validation FAILED (${res.errors.length} error(s)):`);
    for (const e of res.errors) console.error(`  - [ERROR] ${e}`);
    process.exit(1);
  }
  console.log(`Validation PASSED for Cross-Host Swarm plugin "${res.pluginName}" (${targetDir}).`);
}
