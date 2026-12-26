#!/usr/bin/env node
/**
 * Zero-dependency CLI & programmatic engine for Role #14 (`@role-foundry`).
 *
 * Enforces the 7-Point Foundry Standard:
 *   1. Reuse-before-forge anti-bloat gate (`check-reuse`, exits 3 on REUSE_EXISTING)
 *   2. Strict role-collision & length guard (`^ext-[a-z0-9][a-z0-9-]{1,19}$`, rejects pm-/qa-/reviewer/res-/fw-)
 *   3. Mandatory `<plugin-slug>-` MCP server prefix validation
 *   4. Sandbox output directory isolation + non-removable kernel `deny` globs
 *   5. Crisp 65~85 line standard `SKILL.md` generation (workspace or plugin target)
 *   6. Fail-closed `ownership.json` parse check + atomic `tmp + rename` registration
 *   7. Self-contained `[swarm:<slug>]` brief wired to `@res-reviewer` (and optional `@fw-reproducer`)
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  hasWindowsAdsStream,
  isDirectExecution,
  isPlainObject,
  ownershipFilePath,
  parseSafeFlags,
  pluginRoot,
  pluginSlug,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  safeOwnGet,
} from './lib-swarm-scope.mjs';
import {
  assertUserGovernanceClear,
  consumeApprovedDecisionToken,
  findUnconsumedDecisionToken,
  requestOrRecordDecision,
} from './lib-decision-gate.mjs';
import { recordUnexpectedCliException } from './lib-swarm-diagnostics.mjs';

const COLLISION_PREFIX_RE = /^(pm-|qa-|reviewer|coordinator|all|narrator|monitor|res-|fw-|role-foundry)/i;
const EXT_COLLISION_RE = /^ext-(?:pm|qa|reviewer|coordinator)(?:$|-)/i;
const VALID_EXT_ROLE_RE = /^ext-[a-z0-9][a-z0-9-]{1,19}$/;
const PERSONAL_PATH_RE =
  /(?:C:\\\\Users\\\\[a-zA-Z0-9._-]+|C:\\Users\\[a-zA-Z0-9._-]+|\/Users\/[a-zA-Z0-9._-]+\/|\/home\/[a-zA-Z0-9._-]+\/)/;
const SPECIALIZED_CAPABILITY_RE =
  /(?:美化|配图|绘图|制图|图表|配色|排版|矢量|润色图|figure|plot|diagram|beautif|stylist|tikz|pgfplots|latex|typeset|lean\s*4?|coq|isabelle|agda|z3|smt|fuzz|symbolic|irb|anonymiz|脱敏|去标识|专利|patent|硬件|fpga|verilog|rtl|ebpf|wasm)/i;

function makeError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function parseList(val) {
  const sanitizeItem = (v) => singleLine(v).replace(/`/g, '');
  if (Array.isArray(val)) {
    return val.map(sanitizeItem).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(',')
      .map(sanitizeItem)
      .filter(Boolean);
  }
  return [];
}

function singleLine(str, fallback = '') {
  const cleaned = String(str ?? fallback)
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function validateExtRoleName(rawName) {
  const trimmed = String(rawName ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      roleName: '',
      slugPart: '',
      code: 'INVALID_EXT_ROLE_NAME',
      error: 'INVALID_EXT_ROLE_NAME: Role name is required and must start with "ext-".',
    };
  }
  if (COLLISION_PREFIX_RE.test(trimmed) || EXT_COLLISION_RE.test(trimmed)) {
    return {
      ok: false,
      roleName: trimmed,
      slugPart: '',
      code: 'COLLISION_OR_RESERVED_ROLE_NAME',
      error: `COLLISION_OR_RESERVED_ROLE_NAME: "${trimmed}" collides with reserved Swarm, Eureka, or gstack-swarm role names.`,
    };
  }
  if (!VALID_EXT_ROLE_RE.test(trimmed) || trimmed.endsWith('-') || trimmed.includes('--')) {
    return {
      ok: false,
      roleName: trimmed,
      slugPart: '',
      code: 'INVALID_EXT_ROLE_NAME',
      error: `INVALID_EXT_ROLE_NAME: "${trimmed}" must match /^ext-[a-z0-9][a-z0-9-]{1,19}$/ (lowercase kebab-case, <= 24 chars, no trailing hyphen).`,
    };
  }
  return {
    ok: true,
    roleName: trimmed,
    slugPart: trimmed.slice(4),
  };
}

function parseStrictForgeBoolean(val, name, defaultVal = false) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  throw makeError('INVALID_BOOLEAN_PARAM', `Invalid boolean value "${val}" for "${name}" (expected true or false).`);
}

export function checkRoleReuse({ capability = '', hasUniqueToolchain = false, hasDistinctArtifact = false } = {}) {
  const cap = singleLine(capability, 'general CS research task');
  const matchedSpecialty = SPECIALIZED_CAPABILITY_RE.exec(cap);
  const boolUnique = parseStrictForgeBoolean(hasUniqueToolchain, 'unique-toolchain', false);
  const boolDistinct = parseStrictForgeBoolean(hasDistinctArtifact, 'distinct-artifact', false);
  if (boolUnique || boolDistinct || Boolean(matchedSpecialty)) {
    return {
      decision: 'FORGE_ELIGIBLE',
      matchedKeyword: matchedSpecialty ? matchedSpecialty[0] : null,
      reason: `Task "${cap}" requires a specialized long-tail toolchain or isolated artifact sandbox beyond the 13 built-in roles.`,
    };
  }

  let suggestedRole = 'res-specialist';
  if (/(?:arxiv|semantic\s*scholar|literature|survey|citation|bibtex|paper|文献|检索|综述|查重)/i.test(cap)) {
    suggestedRole = 'res-librarian';
  } else if (/(?:method|baseline|protocol|ablation\s*design|metric|方法|基线|实验设计|消融方案)/i.test(cap)) {
    suggestedRole = 'res-methodologist';
  } else if (/(?:review|audit|verify|critique|评审|审计|核查)/i.test(cap)) {
    suggestedRole = 'res-reviewer';
  } else if (/(?:reproduce|clean-room|replication\s*run|复现)/i.test(cap)) {
    suggestedRole = 'fw-reproducer';
  } else if (/(?:framework|interface|module|pipeline\s*code|框架|模块开发)/i.test(cap)) {
    suggestedRole = 'fw-developer';
  } else if (/(?:synthesize|synthesis|report|draft|paper\s*writing|汇总|综合|论文撰写)/i.test(cap)) {
    suggestedRole = 'res-synthesizer';
  } else if (/(?:budget|schedule|queue|gpu\s*quota|预算|调度|排队)/i.test(cap)) {
    suggestedRole = 'res-scheduler';
  } else if (/(?:evolve|ledger|branch|prune|演化|迭代)/i.test(cap)) {
    suggestedRole = 'res-evolver';
  }

  return {
    decision: 'REUSE_EXISTING',
    suggestedRole,
    reason: `No unique external toolchain or isolated extension artifact directory required; dispatch existing "@${suggestedRole}" (supports sharding via tasks[]) instead of forging a redundant role.`,
  };
}

function normalizeSandboxOutputDir(rawOutDir, roleName, _slug, cwd) {
  const defaultSandbox = `work/extensions/${roleName}`;
  const candidate =
    rawOutDir !== undefined && rawOutDir !== null && String(rawOutDir).trim() !== ''
      ? String(rawOutDir).trim()
      : defaultSandbox;

  if (
    candidate.includes('\0') ||
    /[\r\n]/.test(candidate) ||
    /^(?:\\\\|\/\/)/.test(candidate) ||
    /^[a-zA-Z]:/.test(candidate) ||
    /^[\\/]/.test(candidate) ||
    path.isAbsolute(candidate) ||
    candidate.split(/[\\/]+/).includes('..') ||
    hasWindowsAdsStream(candidate)
  ) {
    throw makeError(
      'FORBIDDEN_OUTPUT_SANDBOX',
      `Output directory "${candidate}" must be a relative path strictly under "${defaultSandbox}".`
    );
  }

  const realCwd = resolveDeepestRealPath(path.resolve(cwd));
  const resolvedTarget = path.resolve(realCwd, candidate);
  const realTarget = resolveDeepestRealPath(resolvedTarget);
  const rawRel = path.relative(realCwd, realTarget);
  if (
    !rawRel ||
    rawRel === '.' ||
    rawRel === '..' ||
    rawRel.startsWith(`..${path.sep}`) ||
    rawRel.startsWith('../') ||
    path.isAbsolute(rawRel) ||
    /^[a-zA-Z]:/.test(rawRel)
  ) {
    throw makeError(
      'FORBIDDEN_OUTPUT_SANDBOX',
      `Output directory "${candidate}" must reside strictly inside the project workspace.`
    );
  }

  const rel = rawRel.replace(/\\/g, '/').replace(/\/+$/g, '');
  const lower = rel.toLowerCase();
  const expectedLower = defaultSandbox.toLowerCase();
  if (lower !== expectedLower && !lower.startsWith(`${expectedLower}/`)) {
    throw makeError(
      'FORBIDDEN_OUTPUT_SANDBOX',
      `Output directory "${rel}" is outside the mandatory extension sandbox "${defaultSandbox}".`
    );
  }
  return rel;
}

function renderExtensionSkillMd({
  frontmatterName,
  roleName,
  slug,
  title,
  goal,
  inputs,
  outputDir,
  mcps,
  tools,
  rubric,
  needsReproducer,
}) {
  const safeTitle = singleLine(title, 'Specialized CS Research Extension').replace(/`/g, '');
  const safeGoal = singleLine(goal, 'Deliver verifiable domain-specialized artifacts inside an isolated sandbox.').replace(/`/g, '');
  const safeRubric = singleLine(
    rubric,
    'All output files are non-empty, reproducible from logged commands, and consistent with read-only inputs.'
  ).replace(/`/g, '');
  const safeDesc = singleLine(
    `${safeTitle} (@${roleName}) — ${safeGoal} Enforces sandboxed writes under ${outputDir}/ and mandatory @res-reviewer audit.`
  ).replace(/"/g, "'");
  const inputsDisplay = inputs.length > 0 ? inputs.join('`, `') : 'work/plan/problem-sheet.md';
  const mcpsDisplay = mcps.length > 0 ? `\`${mcps.join('`, `')}\`` : '无需额外外部 MCP（仅使用本地标准工具）';
  const toolsDisplay = tools.length > 0 ? `\`${tools.join('`, `')}\`` : 'Node.js / 系统标准只读与分析 CLI';
  const reviewMentions = needsReproducer ? '`@res-reviewer` 与 `@fw-reproducer`' : '`@res-reviewer`';

  const lines = [
    '---',
    `name: ${frontmatterName}`,
    `description: "${safeDesc}"`,
    '---',
    '',
    `# ${frontmatterName}（${safeTitle} · @${roleName}）`,
    '',
    `你是本次计算机科学全自动科研任务的动态铸造特种扩展角色 \`@${roleName}\`，在零信任沙箱中交付可独立复核的专业产物。`,
    '',
    '## 1. 角色定位与核心使命',
    `- **特种目标**：${safeGoal}`,
    `- **所属插件域**：\`[swarm:${slug}]\`（仅对本课题工作区生效，严禁越界触碰无关目录）`,
    `- **零特权契约**：动态铸造角色绝无免审特权，全部产出必须提交 ${reviewMentions} 独立核验。`,
    '',
    '## 2. 读写边界与零信任铁律（PreToolUse 强校验）',
    '- **只读输入路径（严禁修改上游资产）**：',
    `  - \`${inputsDisplay}\``,
    '- **独占写入沙箱（Allow）**：',
    `  - \`${outputDir}/**\`（所有产物、辅助脚本、图表与复验说明均须落盘在此目录内）`,
    '- **内核硬禁写红线（Deny，不可覆盖）**：',
    `  - 严禁写入 \`work/topics/**\`、\`work/baselines/**\`、\`work/framework/**\`、\`work/figures/**\`、\`work/overview/**\`、\`work/theory/**\`、\`work/visual-reviews/**\`、\`work/reviews/**\`、\`work/repro-reports/**\`、\`work/experiments/**/raw/**\`、\`work/deliverables/**\` 与 \`.${slug}/**\`。`,
    '  - 严禁使用 `edit_file` 篡改上游原始实验日志，严禁代写评审报告或直接改写最终结论草稿。',
    '',
    '## 3. 绑定工具链、MCP 服务与缺失降级守则',
    `- **授权带前缀 MCP 服务**：${mcpsDisplay}`,
    `- **授权本地 CLI 工具**：${toolsDisplay}`,
    '- **工具缺失安全降级铁律**：',
    '  1. 动工前先用最小只读命令探测所需 CLI 或 MCP 服务是否就绪。',
    '  2. 若外部求解器、编译器或凭据缺失，严禁凭空编造运行日志、证明通过输出或统计数值！',
    '  3. 无等价本地替代工具时，立即在沙箱记录缺失依赖清单并输出 `EXT_DELIVERABLE_STATUS: BLOCKED` 上报 `@coordinator`。',
    '',
    '## 4. 标准作业流程（5-Step SOP）',
    '1. **精读上游契约**：用 `read_file` 完整阅读只读输入与关联协议，核对符号定义、数据版本与假设前提。',
    `2. **最小冒烟先行（Smoke Check）**：先在 \`${outputDir}/\` 用最小输入样本跑通全链路，确认零语法或环境错误后再扩展到全量规模。`,
    `3. **执行专业产出并留痕**：在 \`${outputDir}/\` 生成正式产物，同步记录精确执行命令、参数配置与随机种子。`,
    '   - 若产出包含可视化图片、矢量图表或配图美化，将预览图额外保存一份到 `<appData>/brain/<conversationId>/` 并附 `Screenshot: <绝对路径> | <10字内说明>`。',
    '4. **认识论诚实守则（Epistemic Honesty）**：',
    '   - 若检验发现反例、负结果或边界失效，必须原样保留证据并明确写出成立与失效边界。',
    '   - 严禁使用 `sorry`/`admit` 占位符作弊、剔除不利异常点或截断坐标轴夸大差异。',
    `5. **客观量表自检与清点**：对照第 5 节量表逐条核验，落盘 \`${outputDir}/manifest.md\` 汇总文件清单与一键复验步骤。`,
    '',
    '## 5. 客观验收量表与异常处理',
    `- **专属验收量表（Rubric）**：${safeRubric}`,
    `- **物理防幻觉核验**：\`${outputDir}/\` 下必须存在至少一个非空（\`size > 0\`）的真实文件，且与上游输入严格自洽。`,
    '- **同轮缺陷修复熔断（3-Strike Breaker）**：',
    `  - 若收到 ${reviewMentions} 的 \`REVISE\` 意见，仅在 \`${outputDir}/\` 内定向修复问题并声明 \`EXT_DELIVERABLE_STATUS: REVISED\`。`,
    '  - 同一缺陷连续返工满 3 次仍未解决时，立即发帖 `@coordinator [escalate]` 附双方证据路径请求裁决。',
    '- **看板通信高信噪比守则**：发帖仅汇报状态码、文件路径、3~5 行关键发现与 `#seq` 引用，禁止在看板刷长篇正文。',
    '',
    '## 6. 零信任提审与 Stop 门禁必填自检清单',
    `- **强制交接闭环**：产出自检通过后，在看板发帖点名 ${reviewMentions} 提请独立审查（并同轮调用 \`swarm_wait\` 待命）。`,
    '- **回合结束前必查项（Stop Gate 原生核验，漏项将自动续跑拦截一次）**：',
    `  - [ ] 全部产物已真实写入 \`${outputDir}/\` 且文件大小大于 0。`,
    '  - [ ] 未触碰任何受保护的原始实验、评审或最终交付目录。',
    '  - [ ] 回复正文或 `post_message` 中包含以下精确状态行之一：',
    '',
    '```text',
    'EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW',
    '# 返工修复后使用：EXT_DELIVERABLE_STATUS: REVISED',
    '# 外部工具或输入缺失阻塞时使用：EXT_DELIVERABLE_STATUS: BLOCKED',
    '```',
    '',
    '## 7. 看板提审汇报模板',
    '- **交付状态**：`EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW`',
    `- **核心产物**：\`${outputDir}/manifest.md\` 及关键输出路径`,
    '- **复核命令**：一行可复跑验证指令或检查路径',
    '- **适用边界**：注明成立前提、精度容差与已知局限',
    `- **提审门牌**：${reviewMentions}`,
  ];

  return lines.join('\n') + '\n';
}

export function forgeAgent(options = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(options.cwd || process.cwd());
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const rawName = options.name || options.roleName || '';
  const nameCheck = validateExtRoleName(rawName);
  if (!nameCheck.ok) {
    throw makeError(nameCheck.code, nameCheck.error);
  }
  const { roleName } = nameCheck;

  const target = String(options.target || 'workspace').toLowerCase();
  if (target !== 'workspace' && target !== 'plugin') {
    throw makeError('INVALID_TARGET', `--target must be "workspace" or "plugin", got "${options.target}".`);
  }

  const mcps = parseList(options.mcps);
  for (const mcpName of mcps) {
    if (!mcpName.startsWith(`${slug}-`)) {
      throw makeError(
        'UNPREFIXED_MCP_NAME',
        `MCP server "${mcpName}" MUST start with "${slug}-" to avoid global Antigravity MCP namespace collisions.`
      );
    }
  }

  const tools = parseList(options.tools);
  const inputs = parseList(options.inputs);
  const outputDir = normalizeSandboxOutputDir(options.outputDir, roleName, slug, resolvedCwd);
  const needsReproducer = parseStrictForgeBoolean(options.needsReproducer, 'needs-reproducer', false);
  const title = singleLine(options.title, `${roleName} Specialist`);
  const goal = singleLine(options.goal, `Deliver specialized artifacts under ${outputDir}/`);
  const rubric = singleLine(
    options.rubric,
    'Artifacts compile/validate cleanly with zero fabricated outputs and complete provenance.'
  );

  // Fail-closed check on existing `ownership.json` BEFORE writing any files
  const ownPath = ownershipFilePath(resolvedCwd);
  const ownershipMap = Object.create(null);
  if (fs.existsSync(ownPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
      if (!isPlainObject(parsed)) {
        throw new Error('Root value must be a JSON object');
      }
      for (const [k, v] of Object.entries(parsed)) {
        if (!FORBIDDEN_OBJECT_KEYS.has(k)) {
          ownershipMap[k] = v;
        }
      }
    } catch (err) {
      throw makeError(
        'CORRUPT_OWNERSHIP_MANIFEST',
        `Existing ownership manifest "${ownPath}" is corrupt (${err instanceof Error ? err.message : String(err)}). Refusing to overwrite.`
      );
    }
  }

  const allow = [`${outputDir}/**`];
  const deny = [
    'work/topics/**',
    'work/baselines/**',
    'work/framework/**',
    'work/figures/**',
    'work/overview/**',
    'work/theory/**',
    'work/visual-reviews/**',
    'work/reviews/**',
    'work/repro-reports/**',
    'work/experiments/**/raw/**',
    'work/deliverables/**',
    `.${slug}/**`,
  ];

  const canonicalRoot = resolveCanonicalProjectRoot(resolvedCwd, slug);
  const frontmatterName = target === 'plugin' ? `${slug}-${roleName}` : roleName;
  const skillPath =
    target === 'plugin'
      ? path.join(pluginRoot(), 'skills', `${slug}-${roleName}`, 'SKILL.md')
      : path.join(canonicalRoot, `.${slug}`, 'custom-skills', roleName, 'SKILL.md');
  const skillReadRef =
    target === 'plugin'
      ? `<plugin-root>/skills/${slug}-${roleName}/SKILL.md`
      : `.${slug}/custom-skills/${roleName}/SKILL.md`;

  const skillContent = renderExtensionSkillMd({
    frontmatterName,
    roleName,
    slug,
    title,
    goal,
    inputs,
    outputDir,
    mcps,
    tools,
    rubric,
    needsReproducer,
  });

  if (PERSONAL_PATH_RE.test(skillContent)) {
    throw makeError('PERSONAL_PATH_DETECTED', 'Refusing to generate SKILL.md containing hardcoded personal home paths.');
  }

  let decisionInfo = null;
  if (projState.exists && projState.project) {
    const forgeTopicId = projState.project.activeTopic || null;
    if (
      findUnconsumedDecisionToken(projState.project, {
        kind: 'UNPLANNED_ROLE_FORGE',
        topicId: forgeTopicId,
        targetSlug: roleName,
      })
    ) {
      consumeApprovedDecisionToken({
        cwd: resolvedCwd,
        kind: 'UNPLANNED_ROLE_FORGE',
        topicId: forgeTopicId,
        targetSlug: roleName,
        slug,
      });
    } else {
      decisionInfo = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'UNPLANNED_ROLE_FORGE',
        topicId: forgeTopicId,
        title: `临时新增特种扩展角色 @${roleName}`,
        originalPlan: '仅使用开题排期内的 13 个内置标准科研角色完成任务',
        empiricalFinding: `当前专项任务（${title}：${goal}）需要独立扩展沙箱 ${outputDir}/ 与专属验收契约`,
        targetSlug: roleName,
        throwOnLock: true,
      });
    }
  }

  fs.mkdirSync(path.dirname(skillPath), { recursive: true });
  fs.writeFileSync(skillPath, skillContent, 'utf8');
  if (target === 'workspace' && canonicalRoot !== resolvedCwd) {
    const localSkillPath = path.join(resolvedCwd, `.${slug}`, 'custom-skills', roleName, 'SKILL.md');
    fs.mkdirSync(path.dirname(localSkillPath), { recursive: true });
    fs.writeFileSync(localSkillPath, skillContent, 'utf8');
  }
  const lineCount = skillContent.trimEnd().split(/\r?\n/).length;

  ownershipMap[roleName] = { allow, deny };
  atomicWriteJson(ownPath, ownershipMap);

  const reviewTargets = needsReproducer ? '@res-reviewer @fw-reproducer' : '@res-reviewer';
  const brief = [
    `[swarm:${slug}] 你是本次科研任务的特种扩展角色（${roleName}：${title}）。`,
    `开工前必须先用 read_file 完整阅读你的专属岗位技能：\`${skillReadRef}\`。`,
    `【核心目标】：${goal}`,
    `【只读输入】：${inputs.length > 0 ? inputs.join(', ') : 'work/plan/problem-sheet.md'}`,
    `【独占写沙箱】：\`${outputDir}/**\`（严禁触碰 raw/、reviews/、repro-reports/、deliverables/ 与 .${slug}/；若产出可视化图片或配图美化，将预览图额外保存一份到 \`<appData>/brain/<conversationId>/\` 并单起一行附 \`Screenshot: <绝对路径> | <10字内说明>\`）`,
    `【验收量表】：${rubric}`,
    `【零信任提审闭环】：完工自检通过后，在看板发帖 \`${reviewTargets}\` 附上 \`EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW\`、产物路径与 3~5 行摘要，并同轮调用 \`swarm_wait\` 等待独立核查结果。`,
  ].join('\n');

  const specPath = path.join(resolvedCwd, 'work', 'plan', 'foundry', `${roleName}-spec.md`);
  fs.mkdirSync(path.dirname(specPath), { recursive: true });
  const specMd = [
    `# Role Foundry Spec: \`@${roleName}\` (${title})`,
    '',
    `- **Plugin**: \`${slug}\``,
    `- **Target**: \`${target}\``,
    `- **Skill Path**: \`${skillReadRef}\` (${lineCount} lines)`,
    `- **Allow**: \`${allow.join('`, `')}\``,
    `- **Deny**: \`${deny.join('`, `')}\``,
    `- **MCPs**: ${mcps.length > 0 ? `\`${mcps.join('`, `')}\`` : 'none'}`,
    `- **CLI Tools**: ${tools.length > 0 ? `\`${tools.join('`, `')}\`` : 'standard'}`,
    `- **Mandatory Reviewers**: \`${reviewTargets}\``,
    '',
    '## Dispatch Brief',
    '```text',
    brief,
    '```',
    '',
  ].join('\n');
  fs.writeFileSync(specPath, specMd, 'utf8');
  if (canonicalRoot !== resolvedCwd) {
    const mainSpecPath = path.join(canonicalRoot, 'work', 'plan', 'foundry', `${roleName}-spec.md`);
    fs.mkdirSync(path.dirname(mainSpecPath), { recursive: true });
    fs.writeFileSync(mainSpecPath, specMd, 'utf8');
  }

  return {
    ok: true,
    roleName,
    title,
    target,
    skillPath,
    ownershipPath: ownPath,
    specPath,
    outputDir,
    allow,
    deny,
    lineCount,
    brief,
    ...(decisionInfo ? { decisionId: decisionInfo.decisionId, decisionStatus: decisionInfo.status } : {}),
  };
}

export const forgeExtRole = forgeAgent;

export function listForgedAgents({ cwd = process.cwd() } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const ownPath = ownershipFilePath(resolvedCwd);
  let ownershipMap = Object.create(null);
  if (fs.existsSync(ownPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
      if (isPlainObject(parsed)) ownershipMap = parsed;
    } catch {
      ownershipMap = Object.create(null);
    }
  }

  const results = [];
  const seen = new Set();

  const wsCustomDir = path.join(resolvedCwd, `.${slug}`, 'custom-skills');
  if (fs.existsSync(wsCustomDir)) {
    for (const entry of fs.readdirSync(wsCustomDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('ext-')) continue;
      const skillPath = path.join(wsCustomDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillPath)) continue;
      const rule = safeOwnGet(ownershipMap, entry.name) ?? safeOwnGet(ownershipMap, `@${entry.name}`);
      seen.add(entry.name);
      results.push({
        roleName: entry.name,
        target: 'workspace',
        skillPath,
        registeredInOwnership: Boolean(isPlainObject(rule) && Array.isArray(rule.allow) && rule.allow.length > 0),
        allow: isPlainObject(rule) && Array.isArray(rule.allow) ? rule.allow : [],
      });
    }
  }

  const pkgSkillsDir = path.join(pluginRoot(), 'skills');
  const pkgPrefix = `${slug}-ext-`;
  if (fs.existsSync(pkgSkillsDir)) {
    for (const entry of fs.readdirSync(pkgSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith(pkgPrefix)) continue;
      const roleName = entry.name.slice(slug.length + 1);
      if (seen.has(roleName)) continue;
      const skillPath = path.join(pkgSkillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillPath)) continue;
      const rule = safeOwnGet(ownershipMap, roleName) ?? safeOwnGet(ownershipMap, `@${roleName}`);
      results.push({
        roleName,
        target: 'plugin',
        skillPath,
        registeredInOwnership: Boolean(isPlainObject(rule) && Array.isArray(rule.allow) && rule.allow.length > 0),
        allow: isPlainObject(rule) && Array.isArray(rule.allow) ? rule.allow : [],
      });
    }
  }

  return results;
}

export function validateForgedAgent({ roleName, cwd = process.cwd() } = {}) {
  const errors = [];
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const nameCheck = validateExtRoleName(roleName);
  if (!nameCheck.ok) {
    errors.push(nameCheck.error);
    return { ok: false, errors, lineCount: 0 };
  }

  const wsSkill = path.join(resolvedCwd, `.${slug}`, 'custom-skills', roleName, 'SKILL.md');
  const pkgSkill = path.join(pluginRoot(), 'skills', `${slug}-${roleName}`, 'SKILL.md');
  const skillPath = fs.existsSync(wsSkill) ? wsSkill : fs.existsSync(pkgSkill) ? pkgSkill : null;

  if (!skillPath) {
    errors.push(`SKILL.md not found for "${roleName}" in workspace custom-skills or plugin skills/.`);
    return { ok: false, errors, lineCount: 0 };
  }

  const content = fs.readFileSync(skillPath, 'utf8');
  const lineCount = content.trimEnd().split(/\r?\n/).length;
  if (lineCount < 60 || lineCount > 95) {
    errors.push(`SKILL.md line count (${lineCount}) is outside the standard 60..95 line window.`);
  }
  if (!/^---\r?\n[\s\S]*?\r?\n---/.test(content)) {
    errors.push('SKILL.md is missing valid YAML frontmatter.');
  }
  if (!content.includes('EXT_DELIVERABLE_STATUS')) {
    errors.push('SKILL.md is missing mandatory EXT_DELIVERABLE_STATUS Stop Gate contract.');
  }
  if (PERSONAL_PATH_RE.test(content)) {
    errors.push('SKILL.md contains a hardcoded personal home path.');
  }

  const ownPath = ownershipFilePath(resolvedCwd);
  if (!fs.existsSync(ownPath)) {
    errors.push(`Missing ownership manifest at "${ownPath}".`);
  } else {
    try {
      const map = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
      if (!isPlainObject(map)) {
        errors.push(`Invalid ownership manifest at "${ownPath}": root must be a JSON object.`);
      } else {
        const rule = safeOwnGet(map, roleName) ?? safeOwnGet(map, `@${roleName}`);
        if (!isPlainObject(rule) || !Array.isArray(rule.allow) || rule.allow.length === 0) {
          errors.push(`Role "${roleName}" is not registered with a non-empty allow list in ownership.json.`);
        }
        const denies = isPlainObject(rule) && Array.isArray(rule.deny) ? rule.deny : [];
        for (const reqDeny of [
          'work/topics/**',
          'work/baselines/**',
          'work/framework/**',
          'work/reviews/**',
          'work/repro-reports/**',
          'work/experiments/**/raw/**',
          'work/deliverables/**',
        ]) {
          if (!denies.includes(reqDeny)) {
            errors.push(`Role "${roleName}" in ownership.json is missing mandatory kernel deny glob "${reqDeny}".`);
          }
        }
      }
    } catch (err) {
      errors.push(`Invalid JSON in "${ownPath}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { ok: errors.length === 0, errors, lineCount };
}

const KNOWN_FORGE_CMDS = new Set(['check-reuse', 'forge', 'list', 'validate']);
const KNOWN_FORGE_BOOL_FLAGS = new Set(['json', 'unique-toolchain', 'distinct-artifact', 'needs-reproducer']);

function parseForgeCliArgs(argv) {
  const positionals = [];
  const flagTokens = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (typeof tok === 'string' && tok.startsWith('--')) {
      const eqIdx = tok.indexOf('=');
      if (eqIdx > 2) {
        flagTokens.push(tok.slice(0, eqIdx), tok.slice(eqIdx + 1));
        continue;
      }
      const key = tok.slice(2);
      const next = argv[i + 1];
      flagTokens.push(tok);
      const isUpcomingCmd = positionals.length === 0 && next !== undefined && KNOWN_FORGE_CMDS.has(next);
      if (
        next !== undefined &&
        !next.startsWith('--') &&
        (!KNOWN_FORGE_BOOL_FLAGS.has(key) || /^(?:true|false|1|0|yes|no)$/i.test(next) || !isUpcomingCmd)
      ) {
        flagTokens.push(next);
        i++;
      }
    } else if (typeof tok === 'string') {
      positionals.push(tok);
    }
  }
  return { positionals, flags: parseSafeFlags(flagTokens) };
}

const isMain = isDirectExecution(import.meta.filename);
if (isMain) {
  const { positionals, flags } = parseForgeCliArgs(process.argv.slice(2));
  const [cmd] = positionals;
  let asJson = flags.json === true || /^(?:true|1|yes)$/i.test(String(flags.json ?? ''));

  try {
    asJson = parseStrictForgeBoolean(flags.json, 'json', false);
    if (cmd === 'check-reuse') {
      const res = checkRoleReuse({
        capability: flags.capability || '',
        hasUniqueToolchain: parseStrictForgeBoolean(flags['unique-toolchain'], 'unique-toolchain', false),
        hasDistinctArtifact: parseStrictForgeBoolean(flags['distinct-artifact'], 'distinct-artifact', false),
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.decision === 'REUSE_EXISTING') {
        console.log(`FOUNDRY_STATUS: REUSED_EXISTING\nSUGGESTED_ROLE: @${res.suggestedRole}\nREASON: ${res.reason}`);
      } else {
        console.log(`DECISION: FORGE_ELIGIBLE\nREASON: ${res.reason}`);
      }
      process.exit(res.decision === 'REUSE_EXISTING' ? 3 : 0);
    } else if (cmd === 'forge') {
      const res = forgeAgent({
        name: flags.name,
        title: flags.title,
        goal: flags.goal,
        inputs: flags.inputs,
        outputDir: flags['output-dir'],
        mcps: flags.mcps,
        tools: flags.tools,
        rubric: flags.rubric,
        needsReproducer: parseStrictForgeBoolean(flags['needs-reproducer'], 'needs-reproducer', false),
        target: flags.target || 'workspace',
        cwd: flags.cwd || process.cwd(),
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(
          `FOUNDRY_STATUS: FORGED\nROLE: @${res.roleName}\nSKILL: ${res.skillPath} (${res.lineCount} lines)\nOWNERSHIP: ${res.ownershipPath}\nSANDBOX: ${res.outputDir}/**`
        );
      }
      process.exit(0);
    } else if (cmd === 'list') {
      const items = listForgedAgents({ cwd: flags.cwd || process.cwd() });
      if (asJson) {
        console.log(JSON.stringify(items, null, 2));
      } else if (items.length === 0) {
        console.log('FORGED_AGENTS: none');
      } else {
        for (const item of items) {
          console.log(
            `@${item.roleName}\ttarget=${item.target}\townership=${item.registeredInOwnership}\tallow=[${item.allow.join(', ')}]\tskill=${item.skillPath}`
          );
        }
      }
      process.exit(0);
    } else if (cmd === 'validate') {
      const res = validateForgedAgent({
        roleName: flags.name,
        cwd: flags.cwd || process.cwd(),
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.ok) {
        console.log(`FORGED_AGENT_VALID: @${flags.name} (${res.lineCount} lines)`);
      } else {
        console.error(`FORGED_AGENT_INVALID: @${flags.name}\n  - ${res.errors.join('\n  - ')}`);
      }
      process.exit(res.ok ? 0 : 2);
    } else {
      console.log('Commands: check-reuse | forge | list | validate');
      process.exit(cmd ? 2 : 0);
    }
  } catch (err) {
    recordUnexpectedCliException(flags.cwd || process.cwd(), 'forge-agent-cli.mjs', err);
    const code = err?.code || 'FOUNDRY_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    if (asJson) {
      if (isPlainObject(err?.details)) {
        console.log(JSON.stringify(err.details, null, 2));
      } else {
        console.log(JSON.stringify({ ok: false, code, error: message }, null, 2));
      }
    } else {
      console.error(message);
    }
    process.exit(2);
  }
}
