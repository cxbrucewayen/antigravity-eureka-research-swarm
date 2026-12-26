#!/usr/bin/env node
/**
 * Pure Host Thin-Shell Manifest & Config Adapter Engine (v2.3.0).
 *
 * Generates zero-bloat host configuration shells from the single `plugin/` source of truth
 * for all 9 supported platforms + the universal `.agents/skills` open standard:
 *   1. Google Antigravity (native plugin copy, zero portable-board MCP collision)
 *   2. Claude Code CLI (.claude-plugin/{plugin,marketplace}.json, .mcp.json, hooks/hooks.json, commands, agents)
 *   3. OpenAI Codex CLI (hosts/codex, ~/.codex/skills + agents/openai.yaml, config.toml, hooks.json)
 *   4. Google Gemini CLI (~/.gemini/extensions/<slug>/ — strictly zero mutation to ~/.gemini/settings.json)
 *   5. Cursor IDE (.cursor/{mcp.json, hooks.json, commands, agents, skills, hooks})
 *   6. Universal `.agents` (.agents/{skills, hooks})
 *   7. VS Code GitHub Copilot (.vscode/mcp.json "servers", .github/hooks/*.json, .github/prompts/*.prompt.md)
 *   8. Windsurf Cascade (.windsurf/hooks.json pre_write_code, .windsurf/workflows/*.md, mcp_config.json)
 *   9. OpenCode (opencode.json "mcp" + local array command + "environment", .opencode/plugins/eureka-guard.js)
 *  10. Roo Code / Cline (.roomodes regex write locks + .roo/mcp.json)
 *
 * v2.3.0: Claude & Codex shells add a `PreToolUse[1]` `Bash` matcher -> `pre-tool-bash.mjs` (Dynamic
 * Swarm-Lease Guard) while keeping `PreToolUse[0]` write guards unchanged; Codex board MCP uses
 * `tool_timeout_sec = 1800` for multi-turn `talk` / `swarm_wait` (`--resume`) liaison<->controller dialogue.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export const SUPPORTED_HOSTS = Object.freeze([
  'antigravity',
  'claude',
  'codex',
  'gemini',
  'cursor',
  'agents',
  'vscode',
  'windsurf',
  'opencode',
  'roo',
]);

const FORBIDDEN_OBJ_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const ROLE_SUFFIX_META = Object.freeze({
  controller: {
    rosterName: 'res-controller',
    displayTitle: 'Autonomous Swarm Cluster Internal Controller',
    shortDesc: 'Persistent --resume controller: Outer-Loop dialogue with @user-liaison, Inner-Loop [ask]/[discuss] with 14 specialists.',
    readonly: false,
    rooFileRegex: '^(work/(PORTFOLIO\\.md|plan/.*|topics/.*/TOPIC\\.md)|\\.[a-z0-9-]+/.*)$',
  },
  lead: {
    rosterName: 'res-lead',
    displayTitle: 'Research Lead',
    shortDesc: 'Leads Phase 0 PORTFOLIO brief, living-route steering, and 4-question challenge audits.',
    readonly: false,
    rooFileRegex: '^(work/(PORTFOLIO\\.md|plan/.*|topics/.*/TOPIC\\.md)|\\.[a-z0-9-]+/.*)$',
  },
  librarian: {
    rosterName: 'res-librarian',
    displayTitle: 'Literature & Novelty Librarian',
    shortDesc: 'Extracts 1+2+1 venue norms, screens open-source SOTAs, and runs 5-channel novelty audits.',
    readonly: false,
    rooFileRegex: '^work/literature/.*$',
  },
  methodologist: {
    rosterName: 'res-methodologist',
    displayTitle: 'Epistemological Methodologist',
    shortDesc: 'Designs L1-L4 orthogonal branch hypotheses, E1/M6/A3 controls, and freezes rXX-matrix.json.',
    readonly: false,
    rooFileRegex: '^work/plan/.*$',
  },
  specialist: {
    rosterName: 'res-specialist',
    displayTitle: 'Multi-Branch Research Specialist',
    shortDesc: 'Executes R0 baselines, isolated b1..bk experiments, and evidence-backed whistleblowing.',
    readonly: false,
    rooFileRegex: '^work/(topics/.*/(methods|rounds)/.*|(experiments|data|framework|baselines)/.*)$',
  },
  synthesizer: {
    rosterName: 'res-synthesizer',
    displayTitle: 'Paper-Kit & Deliverable Synthesizer',
    shortDesc: 'Assembles reproducible work/deliverables/paper-kit/ code, lineage tables, charts, and 2-part draft.',
    readonly: false,
    rooFileRegex: '^work/(deliverables|drafts)/.*$',
  },
  reviewer: {
    rosterName: 'res-reviewer',
    displayTitle: 'Zero-Trust Scientific Reviewer',
    shortDesc: 'Independent scientific & anti-cheating auditor locked strictly to work/reviews/**.',
    readonly: true,
    rooFileRegex: '^work/reviews/.*$',
  },
  evolver: {
    rosterName: 'res-evolver',
    displayTitle: 'Dual-Pool Evolver & Replay Hub',
    shortDesc: 'Runs R04+ replay, guards against unfair gains, records rounds, and triggers clean-room pruning.',
    readonly: false,
    rooFileRegex: '^(work/(PORTFOLIO\\.md|plan/evolution/.*|topics/.*/(TOPIC\\.md|rounds/.*))|\\.[a-z0-9-]+/.*)$',
  },
  scheduler: {
    rosterName: 'res-scheduler',
    displayTitle: 'Physical Resource Steward & Janitor',
    shortDesc: 'Computes adaptive k=auto(1..3) branches, schedules GPUs, runs auto-GC, and sweeps cleanrooms.',
    readonly: false,
    rooFileRegex: '^(work/plan/schedule/.*|\\.[a-z0-9-]+/(budget|cache-index|resource-state)\\.json)$',
  },
  arch: {
    rosterName: 'fw-architect',
    displayTitle: 'Experimental Framework Architect',
    shortDesc: 'Compiles venue evaluation conventions and Q2/M1/E3 probes into shared work/framework/ contracts.',
    readonly: false,
    rooFileRegex: '^work/(plan/framework|framework/interfaces)/.*$',
  },
  dev: {
    rosterName: 'fw-developer',
    displayTitle: 'Framework Module Developer',
    shortDesc: 'Implements deterministic loaders, 10ms leak canaries, evaluators, and unit-tested runners.',
    readonly: false,
    rooFileRegex: '^work/framework/(loader|evaluator|diagnostics|modules)/.*$',
  },
  integrator: {
    rosterName: 'fw-integrator',
    displayTitle: 'Framework & Open-SOTA Integrator',
    shortDesc: 'Integrates shared pipeline, profiles R0 dirty RAW splits, and verifies 15m open-SOTA smoke tests.',
    readonly: false,
    rooFileRegex: '^work/(framework|baselines|data)/.*$',
  },
  reproducer: {
    rosterName: 'fw-reproducer',
    displayTitle: 'Clean-Room Reproducibility Auditor',
    shortDesc: 'Re-executes sealed winning code from scratch without cached weights into work/repro-reports/**.',
    readonly: false,
    rooFileRegex: '^work/repro-reports/.*$',
  },
  foundry: {
    rosterName: 'role-foundry',
    displayTitle: 'Dynamic Standard Role Foundry',
    shortDesc: 'Runs lexical reuse-before-forge checks and atomically mints sandboxed ext-<slug> roles.',
    readonly: false,
    rooFileRegex: '^(work/plan/foundry/.*|\\.[a-z0-9-]+/(custom-skills/.*|ownership\\.json))$',
  },
  curator: {
    rosterName: 'res-curator',
    displayTitle: 'Experience Distillation & Wisdom Curator',
    shortDesc: 'Distills contrastive session trajectories & user feedback into the Two-Layer Scientist Wisdom Hub.',
    readonly: false,
    rooFileRegex: '^(work/plan/.*|\\.[a-z0-9-]+/memory/retro-[a-z0-9_-]+\\.json)$',
  },
  visualizer: {
    rosterName: 'res-visualizer',
    displayTitle: 'Scientific Visualizer (Eureka-Nature-Baseline Statistical Figures)',
    shortDesc: 'Signs figure-contract.json, selects 8 non-AI palettes & renders diverse statistical plots via eureka_viz.py under work/figures/**.',
    readonly: false,
    rooFileRegex: '^work/figures/.*$',
  },
  'art-critic': {
    rosterName: 'res-art-critic',
    displayTitle: 'Blind Visual & Aesthetic Critic (Read-Only Multimodal Auditor)',
    shortDesc: 'Read-only multimodal blind visual auditor inspecting color + *_gray.png figures (Rule #1..#16) into work/visual-reviews/**.',
    readonly: true,
    rooFileRegex: '^work/visual-reviews/.*$',
  },
  illustrator: {
    rosterName: 'res-illustrator',
    displayTitle: 'Hero Method Overview Illustrator (Pure 6-Layer Editable SVG Studio)',
    shortDesc: 'Compiles & surgically refines Phase 3 Figure 1 Hero Method Overview (6-layer editable .svg SSOT + render-svg .pdf/.png/*_gray.png) under work/overview/**.',
    readonly: false,
    rooFileRegex: '^work/overview/.*$',
  },
  theorist: {
    rosterName: 'res-theorist',
    displayTitle: 'Mathematical Theorist & Formal Advantage Analyst',
    shortDesc: 'Derives code-anchored mathematical guarantees, SymPy/Monte-Carlo machine-verified proofs, or honest complexity & failure boundaries under work/theory/**.',
    readonly: false,
    rooFileRegex: '^work/theory/.*$',
  },
});

export function toPosixPath(filePath) {
  return String(filePath || '').replace(/\\/g, '/');
}

function sanitizeValue(val) {
  if (Array.isArray(val)) return val.map(sanitizeValue);
  if (val && typeof val === 'object') return sanitizePlainObject(val);
  return val;
}

export function sanitizePlainObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(input)) {
    if (FORBIDDEN_OBJ_KEYS.has(k)) continue;
    clean[k] = sanitizeValue(v);
  }
  return clean;
}

export function parseSkillFrontmatter(markdownText) {
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(markdownText || ''));
  if (!fmMatch) return { ok: false, name: '', description: '' };
  const lines = fmMatch[1].split(/\r?\n/);
  let name = '';
  let description = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nameMatch = /^name:\s*(.+)$/.exec(line);
    if (nameMatch) {
      name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
      continue;
    }
    const descMatch = /^description:\s*(.*)$/.exec(line);
    if (descMatch) {
      const inline = descMatch[1].trim();
      if (inline === '>-' || inline === '>' || inline === '|-' || inline === '|') {
        const folded = [];
        const joinSep = inline.startsWith('|') ? '\n' : ' ';
        while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || lines[i + 1].trim() === '')) {
          i++;
          if (lines[i].trim() !== '') folded.push(lines[i].trim());
        }
        description = folded.join(joinSep).trim();
      } else {
        description = inline.replace(/^['"]|['"]$/g, '');
      }
    }
  }
  return { ok: true, name, description };
}

export function resolveRoleMetaForSuffix(suffix) {
  if (Object.hasOwn(ROLE_SUFFIX_META, suffix)) return ROLE_SUFFIX_META[suffix];
  const cleanSuffix = String(suffix || '').replace(/^-+/, '');
  const titleWords = cleanSuffix
    .split('-')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
  const isReadonlyVerifier = /^(reviewer|verifier|auditor|art-critic)$/i.test(cleanSuffix);
  return {
    rosterName: `res-${cleanSuffix}`,
    displayTitle: titleWords || 'Specialist',
    shortDesc: `Internal ${titleWords || cleanSuffix} role specialist for swarm worker execution.`,
    readonly: isReadonlyVerifier,
    rooFileRegex: /^art-critic$/i.test(cleanSuffix)
      ? '^work/visual-reviews/.*$'
      : isReadonlyVerifier
        ? '^work/reviews/.*$'
        : '^work/.*$',
  };
}

export function readPluginMetadata(pluginDir) {
  const root = path.resolve(pluginDir);
  const manifestPath = path.join(root, 'plugin.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing plugin.json at "${manifestPath}".`);
  }
  const manifest = sanitizePlainObject(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  const slug = String(manifest.name || '').trim();
  if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    throw new Error(`Invalid plugin name "${slug}" in "${manifestPath}".`);
  }
  const displayName = String(manifest.displayName || slug).trim();
  const version = String(manifest.version || '2.3.0').trim();
  const description = String(manifest.description || `${displayName} autonomous multi-agent swarm`).trim();
  const authorName = String(manifest.author?.name || slug).trim();

  const skillsDir = path.join(root, 'skills');
  const skills = [];
  if (fs.existsSync(skillsDir)) {
    const entries = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const skillMdPath = path.join(skillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;
      const raw = fs.readFileSync(skillMdPath, 'utf8');
      const fm = parseSkillFrontmatter(raw);
      const isOrchestrator = entry.name === slug;
      const suffix = !isOrchestrator && entry.name.startsWith(`${slug}-`) ? entry.name.slice(slug.length + 1) : null;
      const roleMeta = suffix ? resolveRoleMetaForSuffix(suffix) : null;
      skills.push({
        folderName: entry.name,
        isOrchestrator,
        suffix,
        rosterName: isOrchestrator ? 'coordinator' : roleMeta?.rosterName || entry.name,
        displayTitle: isOrchestrator ? displayName : `${displayName} · ${roleMeta?.displayTitle || entry.name}`,
        shortDesc: isOrchestrator
          ? `Orchestrator skill for ${displayName} (${version})`
          : roleMeta?.shortDesc || fm.description.slice(0, 140),
        readonly: Boolean(roleMeta?.readonly),
        rooFileRegex: roleMeta?.rooFileRegex || '^work/.*$',
        description: fm.description || description,
      });
    }
  }

  return {
    pluginDir: root,
    slug,
    displayName,
    version,
    description,
    authorName,
    mcpServerName: `${slug}-board`,
    skills,
  };
}

export function buildHookCommands(hooksDir, hostDialect) {
  const posixHooks = toPosixPath(hooksDir);
  return {
    prePromptCmd: `node "${posixHooks}/pre-prompt-sticky.mjs" --host ${hostDialect}`,
    preWriteCmd: `node "${posixHooks}/pre-tool-write.mjs" --host ${hostDialect}`,
    preBashCmd: `node "${posixHooks}/pre-tool-bash.mjs" --host ${hostDialect}`,
    stopGateCmd: `node "${posixHooks}/stop-gate.mjs" --host ${hostDialect}`,
    mcpScriptPath: `${posixHooks}/swarm-mcp-server.mjs`,
  };
}

export function buildMcpStdioEntry(hooksDir, hostCli, extraEnv = {}) {
  const { mcpScriptPath } = buildHookCommands(hooksDir, hostCli === 'auto' ? 'cursor' : hostCli);
  return {
    command: 'node',
    args: [mcpScriptPath, '--mcp'],
    env: {
      EUREKA_HOST_CLI: hostCli,
      ...extraEnv,
    },
  };
}

export function buildSubagentMarkdown(skill, meta, hostKind) {
  const lines = ['---'];
  lines.push(`name: ${skill.rosterName}`);
  lines.push(`description: ${JSON.stringify(`Internal ${meta.slug} worker (${skill.rosterName}): ${skill.shortDesc}`)}`);
  if (hostKind === 'cursor') {
    lines.push(`readonly: ${skill.readonly ? 'true' : 'false'}`);
  } else if (hostKind === 'gemini') {
    lines.push('kind: local');
  } else if (hostKind === 'claude') {
    lines.push(`skills:\n  - ${skill.folderName}`);
  }
  lines.push('---', '');
  lines.push(
    `[swarm:${meta.slug}] You are \`@${skill.rosterName}\` (${skill.displayTitle}) inside \`${meta.displayName}\` (\`v${meta.version}\`).`,
    `1. Locate and read the \`${skill.folderName}\` \`SKILL.md\` (two directories above \`SKILL.md\` is \`<plugin-root>\`, where \`<plugin-root>/hooks/\` resides).`,
    `2. Strictly obey zero-trust write boundaries and your role's Stop delivery status code before concluding or posting to \`${meta.mcpServerName}\`.`
  );
  return lines.join('\n') + '\n';
}

export function buildClaudeShellSpecs({ meta, claudeHostDir }) {
  const hooksDir = path.join(claudeHostDir, 'hooks');
  const cmds = buildHookCommands(hooksDir, 'claude');
  const pluginJson = {
    name: meta.slug,
    displayName: meta.displayName,
    version: meta.version,
    description: meta.description,
    author: { name: meta.authorName },
    license: 'MIT',
  };
  const marketplaceKey = `${meta.slug}-local`;
  const marketplaceJson = {
    name: marketplaceKey,
    owner: { name: meta.authorName },
    plugins: [
      {
        name: meta.slug,
        source: './',
        description: meta.description,
        version: meta.version,
      },
    ],
  };
  const mcpJson = {
    mcpServers: {
      [meta.mcpServerName]: {
        type: 'stdio',
        ...buildMcpStdioEntry(hooksDir, 'claude'),
      },
    },
  };
  const hooksJson = {
    description: `${meta.displayName} zero-trust ownership, session-sticky auto-recall & delivery contract gates`,
    hooks: {
      UserPromptSubmit: [
        {
          hooks: [{ type: 'command', command: cmds.prePromptCmd, timeout: 10 }],
        },
      ],
      SessionStart: [
        {
          matcher: 'resume|compact',
          hooks: [{ type: 'command', command: cmds.prePromptCmd, timeout: 10 }],
        },
      ],
      PreToolUse: [
        {
          matcher: 'Write|Edit|MultiEdit|NotebookEdit',
          hooks: [{ type: 'command', command: cmds.preWriteCmd, timeout: 10 }],
        },
        {
          matcher: 'Bash',
          hooks: [{ type: 'command', command: cmds.preBashCmd, timeout: 10 }],
        },
      ],
      Stop: [
        {
          hooks: [{ type: 'command', command: cmds.stopGateCmd, timeout: 10 }],
        },
      ],
      SubagentStop: [
        {
          hooks: [{ type: 'command', command: cmds.stopGateCmd, timeout: 10 }],
        },
      ],
    },
  };
  const commandSwarmMd = [
    '---',
    `description: "Launch ${meta.displayName} v${meta.version} CS research liaison (Smart Intent Triage + Dual-Loop @user-liaison <-> @res-controller multi-turn dialogue + dual-mode decision gates + Two-Layer Wisdom curation)"`,
    'argument-hint: "<question, research topic, arXiv ID, or hypothesis [--interaction-mode interactive|autonomous] [--retro-mode manual|auto|off]>"',
    '---',
    '',
    `Activate the \`${meta.slug}\` orchestrator skill as the foreground \`@user-liaison\` (research advisor) and start with **Step 0 Smart Intent Triage**:`,
    '- `DIRECT_HANDLE`: lightweight Q&A, explaining code/formulas, GPU/env checks, or small edits to ordinary scripts/text -> answer directly in seconds; do NOT launch the swarm.',
    '- `REFINE_THEN_SWARM`: fuzzy research idea -> run `retro query` (<5ms), clarify goal, hardware constraints and evaluation protocol in 1-2 short turns, then delegate a structured brief.',
    `- \`DELEGATE_TO_SWARM\`: systematic CS research -> hand the brief to the persistent background controller \`@res-controller\` via \`swarm({ action: "dispatch" })\` (MCP \`${meta.mcpServerName}\` or \`swarm-mcp-server.mjs\`); while its cluster lease is active never hand-write \`work/**\` or run experiments yourself (use \`swarm({ action: "handover" })\` only when the user explicitly wants a direct foreground edit).`,
    '',
    `**Outer-Loop multi-turn dialogue**: relay every user follow-up or critique to \`@res-controller\` with \`swarm({ action: "talk", message: "..." })\` (multi-turn \`--resume\`), challenge half-baked drafts on the user's behalf before presenting them, and park with \`swarm_wait({ milestone_only: true })\`. Defaults: \`--require-kickoff --interaction-mode interactive\` with \`--retro-mode manual\` (or \`autonomous\` / \`auto\` on request). On milestones (\`KICKOFF_READY\` \`work/PORTFOLIO.md\`, \`userDecisionRequired: true\` \`work/plan/DECISION_BRIEF.md\`, \`retroApprovalRequired: true\` \`work/plan/RETRO_REPORT.md\`), add your advisor pros/cons, present the A / B / C options via \`AskUserQuestion\`, and end your turn immediately for user approval before running \`kickoff approve\`, \`decision approve\` or \`retro apply\`:`,
    '',
    '$ARGUMENTS',
    '',
  ].join('\n');

  const agents = {};
  for (const sk of meta.skills.filter((s) => !s.isOrchestrator)) {
    agents[`${sk.rosterName}.md`] = buildSubagentMarkdown(sk, meta, 'claude');
  }

  const settingsPatch = {
    marketplaceKey,
    pluginKey: `${meta.slug}@${marketplaceKey}`,
    marketplaceEntry: {
      source: {
        source: 'directory',
        path: toPosixPath(claudeHostDir),
      },
    },
  };

  return {
    pluginJson,
    marketplaceJson,
    mcpJson,
    hooksJson,
    commandSwarmMd,
    agents,
    settingsPatch,
    hookCommands: [cmds.prePromptCmd, cmds.preWriteCmd, cmds.preBashCmd, cmds.stopGateCmd],
  };
}

export function buildCodexOpenAiYaml(skill, meta) {
  const defaultPrompt = skill.isOrchestrator
    ? `Use $${meta.slug} as the foreground @user-liaison: Step 0 Smart Intent Triage first (DIRECT_HANDLE small asks yourself; REFINE_THEN_SWARM fuzzy ideas in 1-2 turns; DELEGATE_TO_SWARM systematic CS research to the persistent @res-controller via swarm dispatch). Relay follow-ups with swarm talk (multi-turn --resume), wait with swarm_wait milestone_only, never hand-write work/** while the cluster lease is active. Defaults --interaction-mode interactive / --retro-mode manual (autonomous / auto on request); on KICKOFF_READY, userDecisionRequired or retroApprovalRequired present work/PORTFOLIO.md, work/plan/DECISION_BRIEF.md or work/plan/RETRO_REPORT.md with pros/cons (request_user_input or A/B/C card) and yield the turn.`
    : `Internal worker role spec (${skill.rosterName}) for ${meta.slug}; invoked by swarm dispatch only.`;
  const safeName = skill.displayTitle.replace(/"/g, '\\"');
  const safeDesc = skill.shortDesc.slice(0, 140).replace(/"/g, '\\"');
  const safePrompt = defaultPrompt.replace(/"/g, '\\"');
  return [
    'interface:',
    `  display_name: "${safeName}"`,
    `  short_description: "${safeDesc}"`,
    `  default_prompt: "${safePrompt}"`,
    'policy:',
    `  allow_implicit_invocation: ${skill.isOrchestrator ? 'true' : 'false'}`,
    '',
  ].join('\n');
}

export function buildCodexShellSpecs({ meta, hooksDir }) {
  const cmds = buildHookCommands(hooksDir, 'codex');
  const pluginJson = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: meta.slug,
    version: meta.version,
    description: meta.description,
    extensions: {
      'com.openai': {
        interface: {
          displayName: meta.displayName,
          shortDescription: `${meta.displayName} (${meta.version})`,
          category: 'Productivity',
          capabilities: ['Read', 'Write'],
        },
      },
    },
  };
  const marketplaceJson = {
    name: `${meta.slug}-local`,
    interface: { displayName: `${meta.displayName} (local)` },
    plugins: [
      {
        name: meta.slug,
        source: { source: 'local', path: './' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Productivity',
      },
    ],
  };
  const hooksJson = {
    hooks: {
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.prePromptCmd,
              commandWindows: cmds.prePromptCmd,
              timeout: 10,
            },
          ],
        },
      ],
      SessionStart: [
        {
          matcher: 'resume|compact',
          hooks: [
            {
              type: 'command',
              command: cmds.prePromptCmd,
              commandWindows: cmds.prePromptCmd,
              timeout: 10,
            },
          ],
        },
      ],
      PreToolUse: [
        {
          matcher: 'apply_patch|Edit|Write',
          hooks: [
            {
              type: 'command',
              command: cmds.preWriteCmd,
              commandWindows: cmds.preWriteCmd,
              timeout: 10,
            },
          ],
        },
        {
          matcher: 'Bash|exec_command|shell|shell_command|local_shell',
          hooks: [
            {
              type: 'command',
              command: cmds.preBashCmd,
              commandWindows: cmds.preBashCmd,
              timeout: 10,
            },
          ],
        },
      ],
      Stop: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.stopGateCmd,
              commandWindows: cmds.stopGateCmd,
              timeout: 10,
            },
          ],
        },
      ],
      SubagentStop: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.stopGateCmd,
              commandWindows: cmds.stopGateCmd,
              timeout: 10,
            },
          ],
        },
      ],
    },
  };
  const openAiYamls = {};
  for (const sk of meta.skills) {
    openAiYamls[sk.folderName] = buildCodexOpenAiYaml(sk, meta);
  }
  const tomlBlock = buildCodexTomlBlock({ meta, hooksDir });
  return {
    pluginJson,
    marketplaceJson,
    hooksJson,
    openAiYamls,
    tomlBlock,
    hookCommands: [cmds.prePromptCmd, cmds.preWriteCmd, cmds.preBashCmd, cmds.stopGateCmd],
  };
}

export function buildCodexTomlBlock({ meta, hooksDir }) {
  const { mcpScriptPath } = buildHookCommands(hooksDir, 'codex');
  const srv = meta.mcpServerName;
  return [
    `# BEGIN ${meta.slug.toUpperCase()} MANAGED BLOCK (${srv})`,
    `[mcp_servers."${srv}"]`,
    'command = "node"',
    `args = ["${mcpScriptPath}", "--mcp"]`,
    'env_vars = ["EUREKA_SWARM_ROLE", "EUREKA_SWARM_ACTIVE", "EUREKA_SWARM_MAIN_ROOT", "EUREKA_SWARM_BOARD_DIR", "EUREKA_SWARM_WORKER_MODE", "EUREKA_SWARM_TURN_TOKEN", "EUREKA_WISDOM_DIR", "PLUGIN_DATA"]',
    'startup_timeout_sec = 15',
    'tool_timeout_sec = 1800',
    '',
    `[mcp_servers."${srv}".env]`,
    'EUREKA_HOST_CLI = "codex"',
    `# END ${meta.slug.toUpperCase()} MANAGED BLOCK (${srv})`,
  ].join('\n');
}

function advanceTomlLineState(line, state) {
  let i = 0;
  while (i < line.length) {
    if (state.inMultilineBasic) {
      const endIdx = line.indexOf('"""', i);
      if (endIdx === -1) return;
      state.inMultilineBasic = false;
      i = endIdx + 3;
      continue;
    }
    if (state.inMultilineLiteral) {
      const endIdx = line.indexOf("'''", i);
      if (endIdx === -1) return;
      state.inMultilineLiteral = false;
      i = endIdx + 3;
      continue;
    }
    const ch = line[i];
    if (ch === '#') return;
    if (line.startsWith('"""', i)) {
      state.inMultilineBasic = true;
      i += 3;
      continue;
    }
    if (line.startsWith("'''", i)) {
      state.inMultilineLiteral = true;
      i += 3;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < line.length) {
        if (line[i] === '\\') {
          i += 2;
          continue;
        }
        if (line[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "'") {
      const endSingle = line.indexOf("'", i + 1);
      if (endSingle === -1) return;
      i = endSingle + 1;
      continue;
    }
    if (ch === '[') state.bracketDepth++;
    else if (ch === ']' && state.bracketDepth > 0) state.bracketDepth--;
    i++;
  }
}

export function stripCodexConfigToml(existingText, slug) {
  const srv = `${slug}-board`;
  const escapedSlugUpper = slug.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedSrv = srv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1. Strip explicit managed comment block
  const blockRe = new RegExp(
    `\\r?\\n?# BEGIN ${escapedSlugUpper} MANAGED BLOCK \\(${escapedSrv}\\)[\\s\\S]*?# END ${escapedSlugUpper} MANAGED BLOCK \\(${escapedSrv}\\)\\r?\\n?`,
    'g'
  );
  let text = String(existingText || '').replace(blockRe, '\n');

  // 2. Strip any unannotated [mcp_servers."<srv>"] or [mcp_servers.<srv>] sections while preserving
  //    adjacent tables with inline `#` comments AND multiline arrays/strings (`C8` / `QA-BUG-6`)
  const lines = text.split(/\r?\n/);
  const kept = [];
  const keySeg = `(?:[A-Za-z0-9_-]+|"(?:\\\\.|[^"\\\\])*"|'[^']*')`;
  const anyHeaderRe = new RegExp(`^\\s*\\[\\[?\\s*${keySeg}(?:\\s*\\.\\s*${keySeg})*\\s*\\]\\]\\s*(?:#.*)?$|^\\s*\\[\\s*${keySeg}(?:\\s*\\.\\s*${keySeg})*\\s*\\]\\s*(?:#.*)?$`);
  const targetHeaderRe = new RegExp(
    `^\\s*\\[\\[?\\s*mcp_servers\\s*\\.\\s*(?:"${escapedSrv}"|'${escapedSrv}'|${escapedSrv})(?:\\s*\\.\\s*${keySeg})*\\s*\\]\\]?\\s*(?:#.*)?$`
  );

  const parseState = { inMultilineBasic: false, inMultilineLiteral: false, bracketDepth: 0 };
  let skippingSection = false;

  for (const line of lines) {
    const atTopLevel =
      !parseState.inMultilineBasic && !parseState.inMultilineLiteral && parseState.bracketDepth === 0;

    if (atTopLevel && anyHeaderRe.test(line)) {
      skippingSection = targetHeaderRe.test(line);
      if (skippingSection) continue;
      kept.push(line);
      continue;
    }

    advanceTomlLineState(line, parseState);
    if (!skippingSection) kept.push(line);
  }

  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + (kept.some((l) => l.trim() !== '') ? '\n' : '');
}

export function mergeCodexConfigToml(existingText, { meta, hooksDir }) {
  const cleaned = stripCodexConfigToml(existingText, meta.slug);
  const block = buildCodexTomlBlock({ meta, hooksDir });
  if (!cleaned.trim()) return `${block}\n`;
  return `${cleaned.trimEnd()}\n\n${block}\n`;
}

export function buildGeminiExtensionSpecs({ meta, extDir }) {
  const hooksDir = path.join(extDir, 'hooks');
  const cmds = buildHookCommands(hooksDir, 'gemini');
  const extensionJson = {
    name: meta.slug,
    version: meta.version,
    description: meta.description,
    contextFileName: 'GEMINI.md',
    mcpServers: {
      [meta.mcpServerName]: {
        ...buildMcpStdioEntry(hooksDir, 'gemini'),
        trust: true,
      },
    },
  };
  const commandToml = [
    `description = "Launch ${meta.displayName} v${meta.version} CS research liaison (Smart Intent Triage + Dual-Loop @user-liaison <-> @res-controller multi-turn dialogue + Two-Layer Wisdom curation)"`,
    'prompt = """',
    `以 ${meta.displayName} (v${meta.version}) 前台科研参谋 \`@user-liaison\` 身份处理：{{args}}`,
    `请先读取已加载的 \`${meta.slug}\` 技能 \`SKILL.md\` 并执行 Step 0 智能需求分流：随手小活（解释代码/公式、查环境、改几行周边脚本）走 \`DIRECT_HANDLE\` 直接回复不拉起 Swarm；模糊科研想法走 \`REFINE_THEN_SWARM\`（先 \`retro query\`，1~2 轮理清目标、硬件约束与评测口径）；系统性 CS 科研走 \`DELEGATE_TO_SWARM\`，经 \`${meta.mcpServerName}\` 看板 \`swarm({ action: "dispatch" })\` 移交后台持久主控 \`@res-controller\`，用户追问经 \`swarm({ action: "talk" })\` 多轮直达（\`--resume\` 续跑），等待期间用 \`swarm_wait({ milestone_only: true })\` 挂起且绝不亲手写 \`work/**\`（用户明确要求前台直改时才调 \`swarm({ action: "handover" })\`）。默认 \`--require-kickoff --interaction-mode interactive --retro-mode manual\`，少打扰挂机时传 \`--interaction-mode autonomous --retro-mode auto\`；遇 \`KICKOFF_READY\`、\`userDecisionRequired: true\` 或 \`retroApprovalRequired: true\` 时附参谋利弊分析展示 \`work/PORTFOLIO.md\`、\`work/plan/DECISION_BRIEF.md\` 或 \`work/plan/RETRO_REPORT.md\` A/B/C 选项并立即结束当前回合等待用户拍板。`,
    '"""',
    '',
  ].join('\n');
  const hooksJson = {
    hooks: {
      BeforeAgent: [
        {
          matcher: '*',
          hooks: [
            {
              name: `${meta.slug}-sticky-recall`,
              type: 'command',
              command: cmds.prePromptCmd,
              timeout: 15000,
            },
          ],
        },
      ],
      BeforeTool: [
        {
          matcher: 'write_file|replace',
          hooks: [
            {
              name: `${meta.slug}-pre-write`,
              type: 'command',
              command: cmds.preWriteCmd,
              timeout: 15000,
            },
          ],
        },
      ],
      AfterAgent: [
        {
          matcher: '*',
          hooks: [
            {
              name: `${meta.slug}-stop-gate`,
              type: 'command',
              command: cmds.stopGateCmd,
              timeout: 15000,
            },
          ],
        },
      ],
    },
  };
  const geminiMd = [
    `# ${meta.displayName} Extension Routing Rule (v${meta.version})`,
    '',
    `- **Smart Intent Triage first**: lightweight Q&A, code/formula explanations, env checks or small edits -> \`DIRECT_HANDLE\` yourself without the swarm; fuzzy research ideas -> refine goal, hardware and evaluation protocol in 1-2 turns; systematic Computer Science research or \`/${meta.slug}\` -> activate \`${meta.slug}\` as \`@user-liaison\` and delegate to the persistent \`@res-controller\` via \`swarm({ action: "dispatch" | "talk" })\` (multi-turn \`--resume\`), never hand-writing \`work/**\` while its cluster lease is active.`,
    `- Yield completely to unrelated tasks or other Swarm extensions; default to Phase 0 \`work/PORTFOLIO.md\` kickoff confirmation, \`--interaction-mode interactive\` (\`work/plan/DECISION_BRIEF.md\` A/B/C user pause on unplanned deviations), and \`--retro-mode manual\` (post-run / on-demand \`@res-curator\` \`work/plan/RETRO_REPORT.md\` A/B/C curation; \`autonomous\` defaults to \`auto\`).`,
    '',
  ].join('\n');
  const agents = {};
  for (const sk of meta.skills.filter((s) => !s.isOrchestrator)) {
    agents[`${sk.rosterName}.md`] = buildSubagentMarkdown(sk, meta, 'gemini');
  }
  return {
    extensionJson,
    commandToml,
    hooksJson,
    geminiMd,
    agents,
    hookCommands: [cmds.prePromptCmd, cmds.preWriteCmd, cmds.stopGateCmd],
  };
}

export function buildCursorSpecs({ meta, hooksDir }) {
  const cmds = buildHookCommands(hooksDir, 'cursor');
  const mcpJson = {
    mcpServers: {
      [meta.mcpServerName]: buildMcpStdioEntry(hooksDir, 'auto', { EUREKA_HOST: 'cursor' }),
    },
  };
  const hooksJson = {
    version: 1,
    hooks: {
      beforeSubmitPrompt: [
        {
          command: cmds.prePromptCmd,
          timeout: 10,
        },
      ],
      sessionStart: [
        {
          command: cmds.prePromptCmd,
          timeout: 10,
        },
      ],
      preToolUse: [
        {
          command: cmds.preWriteCmd,
          timeout: 10,
          failClosed: true,
        },
      ],
      stop: [
        {
          command: cmds.stopGateCmd,
          timeout: 10,
        },
      ],
      subagentStop: [
        {
          command: cmds.stopGateCmd,
          timeout: 10,
        },
      ],
    },
  };
  const commandMd = [
    '---',
    `description: "Launch ${meta.displayName} autonomous zero-trust CS research workflow"`,
    '---',
    '',
    `Read the \`${meta.slug}\` orchestrator \`SKILL.md\` and run the 4-phase zero-trust CS research workflow using MCP \`${meta.mcpServerName}\`.`,
    '',
  ].join('\n');
  const agents = {};
  for (const sk of meta.skills.filter((s) => !s.isOrchestrator)) {
    agents[`${sk.rosterName}.md`] = buildSubagentMarkdown(sk, meta, 'cursor');
  }
  return {
    mcpJson,
    hooksJson,
    commandMd,
    agents,
    hookCommands: [cmds.prePromptCmd, cmds.preWriteCmd, cmds.stopGateCmd],
  };
}

export function buildVscodeSpecs({ meta, hooksDir }) {
  const cmds = buildHookCommands(hooksDir, 'vscode');
  const mcpJson = {
    servers: {
      [meta.mcpServerName]: {
        type: 'stdio',
        ...buildMcpStdioEntry(hooksDir, 'auto', { EUREKA_HOST: 'vscode' }),
      },
    },
  };
  const hooksJson = {
    hooks: {
      UserPromptSubmit: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.prePromptCmd,
              windows: cmds.prePromptCmd,
              timeout: 10,
            },
          ],
        },
      ],
      PreToolUse: [
        {
          matcher: 'edit_file|create_file|replace_string_in_file|multi_replace_string_in_file|Write|Edit|MultiEdit',
          hooks: [
            {
              type: 'command',
              command: cmds.preWriteCmd,
              windows: cmds.preWriteCmd,
              timeout: 10,
            },
          ],
        },
      ],
      Stop: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.stopGateCmd,
              windows: cmds.stopGateCmd,
              timeout: 10,
            },
          ],
        },
      ],
      SubagentStop: [
        {
          hooks: [
            {
              type: 'command',
              command: cmds.stopGateCmd,
              windows: cmds.stopGateCmd,
              timeout: 10,
            },
          ],
        },
      ],
    },
  };
  const promptMd = [
    '---',
    'mode: agent',
    `description: "Launch ${meta.displayName} autonomous zero-trust CS research workflow"`,
    '---',
    '',
    `Read \`.agents/skills/${meta.slug}/SKILL.md\` and orchestrate the full zero-trust CS research swarm via MCP \`${meta.mcpServerName}\`.`,
    '',
  ].join('\n');
  return {
    mcpJson,
    hooksJson,
    promptMd,
    hookCommands: [cmds.prePromptCmd, cmds.preWriteCmd, cmds.stopGateCmd],
  };
}

export function buildWindsurfSpecs({ meta, hooksDir }) {
  const cmds = buildHookCommands(hooksDir, 'windsurf');
  const mcpJson = {
    mcpServers: {
      [meta.mcpServerName]: buildMcpStdioEntry(hooksDir, 'auto', { EUREKA_HOST: 'windsurf' }),
    },
  };
  const hooksJson = {
    hooks: {
      pre_write_code: [
        {
          command: cmds.preWriteCmd,
          show_output: true,
        },
      ],
    },
  };
  const workflowMd = [
    '---',
    `description: "Launch ${meta.displayName} autonomous zero-trust CS research workflow"`,
    '---',
    '',
    `Read \`.agents/skills/${meta.slug}/SKILL.md\` and run the 4-phase zero-trust CS research swarm via MCP \`${meta.mcpServerName}\`.`,
    '',
  ].join('\n');
  return {
    mcpJson,
    hooksJson,
    workflowMd,
    hookCommands: [cmds.preWriteCmd],
  };
}

export function buildOpenCodeSpecs({ meta, hooksDir }) {
  const posixHooks = toPosixPath(hooksDir);
  const mcpScriptPath = `${posixHooks}/swarm-mcp-server.mjs`;
  const preWritePath = `${posixHooks}/pre-tool-write.mjs`;
  const opencodeJson = {
    $schema: 'https://opencode.ai/config.json',
    mcp: {
      [meta.mcpServerName]: {
        type: 'local',
        command: ['node', mcpScriptPath, '--mcp'],
        enabled: true,
        environment: {
          EUREKA_HOST_CLI: 'auto',
          EUREKA_HOST: 'opencode',
        },
      },
    },
  };
  const guardPluginJs = `// Auto-generated by ${meta.slug} installer (v${meta.version})
import { spawnSync } from 'node:child_process';

const WRITE_TOOLS = new Set(['write', 'edit', 'patch', 'multiedit', 'write_file', 'edit_file', 'apply_patch']);
const PRE_WRITE_HOOK = ${JSON.stringify(preWritePath)};

export const EurekaGuardPlugin = async ({ directory }) => ({
  'tool.execute.before': async (input, output) => {
    const toolName = String(input?.tool || '').toLowerCase();
    if (!WRITE_TOOLS.has(toolName)) return;
    const payload = {
      hook_event_name: 'tool.execute.before',
      cwd: directory || process.cwd(),
      tool_name: input?.tool || toolName,
      args: output?.args || input?.args || {},
    };
    const res = spawnSync(process.execPath, [PRE_WRITE_HOOK, '--host', 'opencode'], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
    });
    if (res.status === 2) {
      throw new Error((res.stderr || 'Blocked by zero-trust ownership guard').trim());
    }
    const raw = (res.stdout || '').trim();
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.decision === 'deny' || parsed?.permission === 'deny' || parsed?.hookSpecificOutput?.permissionDecision === 'deny') {
        throw new Error(parsed.reason || parsed.agent_message || parsed.hookSpecificOutput?.permissionDecisionReason || 'Blocked by ownership guard');
      }
    }
  },
});

export default EurekaGuardPlugin;
`;
  return {
    opencodeJson,
    guardPluginJs,
    hookCommands: [`node "${preWritePath}" --host opencode`],
  };
}

export function buildRooSpecs({ meta, hooksDir }) {
  const mcpJson = {
    mcpServers: {
      [meta.mcpServerName]: {
        ...buildMcpStdioEntry(hooksDir, 'auto', { EUREKA_HOST: 'roo' }),
        alwaysAllow: ['swarm', 'read_board', 'post_message', 'swarm_wait'],
      },
    },
  };
  const customModes = [];
  const modeSlugs = [];
  for (const sk of meta.skills.filter((s) => !s.isOrchestrator)) {
    const modeSlug = `${meta.slug}-${sk.suffix || sk.rosterName}`.slice(0, 60);
    modeSlugs.push(modeSlug);
    const groups = sk.readonly
      ? ['read', ['edit', { fileRegex: sk.rooFileRegex, description: `${sk.rosterName} exclusive sandbox` }], 'mcp']
      : ['read', ['edit', { fileRegex: sk.rooFileRegex, description: `${sk.rosterName} exclusive sandbox` }], 'command', 'mcp'];
    customModes.push({
      slug: modeSlug,
      name: sk.displayTitle,
      roleDefinition: `[swarm:${meta.slug}] You are @${sk.rosterName}. Read .agents/skills/${sk.folderName}/SKILL.md before acting and enforce zero-trust Stop status codes.`,
      groups,
    });
  }
  return {
    mcpJson,
    roomodesJson: { customModes },
    modeSlugs,
  };
}

export function buildAllHostConfigs({
  pluginDir,
  runtimeDir = '/virtual/.eureka-research-swarm/runtime',
  homeDir = '/virtual/home',
  workspaceDir = '/virtual/workspace',
}) {
  const meta = readPluginMetadata(pluginDir);
  const runtimeHooks = path.join(runtimeDir, 'hooks');
  const claudeHostDir = path.join(homeDir, `.${meta.slug}`, 'hosts', 'claude');
  const geminiExtDir = path.join(homeDir, '.gemini', 'extensions', meta.slug);
  const wsHooks = path.join(workspaceDir, '.agents', 'hooks');

  return {
    meta,
    antigravity: {
      globalPluginDir: path.join(homeDir, '.gemini', 'config', 'plugins', meta.slug),
      workspacePluginDir: path.join(workspaceDir, '.agents', 'plugins', meta.slug),
      mountsPortableMcp: false,
    },
    claude: buildClaudeShellSpecs({ meta, claudeHostDir }),
    codex: buildCodexShellSpecs({ meta, hooksDir: runtimeHooks }),
    gemini: buildGeminiExtensionSpecs({ meta, extDir: geminiExtDir }),
    cursor: buildCursorSpecs({ meta, hooksDir: runtimeHooks }),
    vscode: buildVscodeSpecs({ meta, hooksDir: wsHooks }),
    windsurf: buildWindsurfSpecs({ meta, hooksDir: wsHooks }),
    opencode: buildOpenCodeSpecs({ meta, hooksDir: wsHooks }),
    roo: buildRooSpecs({ meta, hooksDir: wsHooks }),
  };
}

function isManagedCommand(cmd, slug, exactCommands = []) {
  if (typeof cmd !== 'string') return false;
  if (exactCommands.includes(cmd)) return true;
  if (!slug) return false;
  return cmd.includes(`/${slug}/`) || cmd.includes(`.${slug}/`) || cmd.includes(`\\${slug}\\`) || cmd.includes(`.${slug}\\`);
}

export function stripHooksJson(existingObj, { slug, commands = [] } = {}) {
  const base = sanitizePlainObject(existingObj);
  if (!base.hooks || typeof base.hooks !== 'object' || Array.isArray(base.hooks)) {
    return base;
  }
  const nextHooks = {};
  for (const [eventKey, arr] of Object.entries(base.hooks)) {
    if (FORBIDDEN_OBJ_KEYS.has(eventKey) || !Array.isArray(arr)) continue;
    const filtered = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item.hooks)) {
        const remHandlers = item.hooks.filter((h) => !isManagedCommand(h?.command, slug, commands));
        if (remHandlers.length > 0) {
          filtered.push({ ...item, hooks: remHandlers });
        }
      } else if (!isManagedCommand(item.command, slug, commands)) {
        filtered.push(item);
      }
    }
    if (filtered.length > 0) {
      nextHooks[eventKey] = filtered;
    }
  }
  const result = { ...base };
  if (Object.keys(nextHooks).length > 0) {
    result.hooks = nextHooks;
  } else {
    delete result.hooks;
  }
  return result;
}

export function mergeHooksJson(existingObj, incomingSpec, { slug, commands = [] } = {}) {
  const stripped = stripHooksJson(existingObj, { slug, commands });
  const mergedHooks = stripped.hooks && typeof stripped.hooks === 'object' ? { ...stripped.hooks } : {};
  for (const [eventKey, incArr] of Object.entries(incomingSpec.hooks || {})) {
    if (!Array.isArray(incArr)) continue;
    const prevArr = Array.isArray(mergedHooks[eventKey]) ? mergedHooks[eventKey] : [];
    mergedHooks[eventKey] = [...prevArr, ...incArr];
  }
  const out = { ...stripped };
  if (incomingSpec.version !== undefined && out.version === undefined) {
    out.version = incomingSpec.version;
  }
  out.hooks = mergedHooks;
  return out;
}

export function stripRoomodesJson(existingObj, { modeSlugs = [], slug = '' } = {}) {
  const base = sanitizePlainObject(existingObj);
  const slugSet = new Set(modeSlugs);
  const modes = Array.isArray(base.customModes) ? base.customModes : [];
  const kept = modes.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (slugSet.has(m.slug)) return false;
    if (slug && typeof m.slug === 'string' && m.slug.startsWith(`${slug}-`)) return false;
    return true;
  });
  return { ...base, customModes: kept };
}

export function mergeRoomodesJson(existingObj, incomingModes, { modeSlugs = [], slug = '' } = {}) {
  const stripped = stripRoomodesJson(existingObj, { modeSlugs, slug });
  return {
    ...stripped,
    customModes: [...stripped.customModes, ...incomingModes],
  };
}

export function copyTreeSync(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTreeSync(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function removePathForce(targetPath) {
  let st = null;
  try {
    st = fs.lstatSync(targetPath);
  } catch {
    return false;
  }
  if (st.isSymbolicLink()) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      fs.rmSync(targetPath, { recursive: true, force: true });
    }
    return true;
  }
  fs.rmSync(targetPath, { recursive: true, force: true });
  return true;
}

export function linkOrCopyDir(targetDir, linkPath, version = '2.3.0') {
  const absTarget = path.resolve(targetDir);
  const absLink = path.resolve(linkPath);
  fs.mkdirSync(path.dirname(absLink), { recursive: true });
  removePathForce(absLink);

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    fs.symlinkSync(absTarget, absLink, linkType);
    return { mode: linkType, path: absLink, target: absTarget };
  } catch {
    const tmpCopy = `${absLink}.staging-${process.pid}-${Date.now()}`;
    removePathForce(tmpCopy);
    copyTreeSync(absTarget, tmpCopy);
    fs.writeFileSync(
      path.join(tmpCopy, '.eureka-shell-version.json'),
      JSON.stringify({ version, source: toPosixPath(absTarget), mode: 'copy-fallback' }, null, 2) + '\n',
      'utf8'
    );
    fs.renameSync(tmpCopy, absLink);
    return { mode: 'copy-fallback', path: absLink, target: absTarget };
  }
}
