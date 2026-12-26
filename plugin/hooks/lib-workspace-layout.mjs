/**
 * Eureka Research Swarm v2.8.0 — 4-Quadrant Workspace Scaffolder, Layout & Anti-Snooping
 * Integrity Verifier, Anti-Rubber-Stamp Novelty Audit & Zero-Jargon Human Report Gate.
 *
 * Layering guarantee (Strict One-Way Acyclic Dependency Graph):
 *   - Imports ONLY `node:*` built-ins, lower-level hooks, and `./lib-ledger-budget.mjs`.
 *   - NEVER imports `lib-topic-memory.mjs`, `research-ledger-cli.mjs`, or `swarm-mcp-server.mjs`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { scanCanonicalWorkspaceViolations } from './lib-canonical-paths.mjs';
import {
  atomicWriteJson,
  isPlainObject,
  isValidBaselineSlug,
  ownershipFilePath,
  pluginSlug,
  projectFilePath,
  readProjectConfig,
  readWorktreeLink,
  resolveCanonicalProjectRoot,
  sanitizeAcceptedWorkspaceRelPath,
  validateProjectManifestObject,
} from './lib-swarm-scope.mjs';
import {
  checkRoundCleanroomViolations,
  hasForbiddenEnvelopeFlag,
  inspectSingleHumanMarkdown,
  kickoffApprove as kickoffApproveCore,
  kickoffStatus as kickoffStatusCore,
  parseCommonMarkFenceLine,
} from './lib-evolution-core.mjs';
import {
  DECISION_BRIEF_MAX_CODE_LINES,
  DECISION_BRIEF_MAX_LINES,
  DECISION_BRIEF_REL_PATH,
  approveDecision as approveDecisionCore,
  assertUserGovernanceClear,
  consumeApprovedDecisionToken,
  isUserDecisionPending,
  normalizeInteractionMode,
  requestOrRecordDecision,
  writeDecisionGovernanceSeal,
} from './lib-decision-gate.mjs';
import {
  RETRO_EXTRA_JARGON_PATTERNS,
  RETRO_REPORT_MAX_CODE_LINES,
  RETRO_REPORT_MAX_LINES,
  RETRO_REPORT_REL_PATH,
  normalizeRetroMode,
  writeRetroGovernanceSeal,
} from './lib-retro-curator.mjs';
import { buildProjectPortal as buildProjectPortalCore } from './lib-portal-renderer.mjs';
import { lintWorkspaceFigures } from './lib-figure-lint.mjs';
import { lintWorkspaceHeroOverviews } from './lib-hero-overview-lint.mjs';
import { lintWorkspaceTheory } from './lib-math-theory-lint.mjs';
import {
  PARADIGM_ESCAPE_DEFAULTS,
  normalizeParadigmFamilySlug,
  normalizeThinkingMode,
} from './lib-epistemic-design.mjs';
import { commitAcceptedWorkspaceState } from './lib-worktree-guard.mjs';
import {
  VALID_NOVELTY_STAGES,
  VALID_NOVELTY_STATUSES,
  VALID_PROJECT_MODES,
  attachLivePortalMeta,
  baselinesFilePath,
  blackboardFilePath,
  extractRawNTest,
  extractRawTestSha,
  hasBatchLeakageMarker,
  hasNonEmptyArtifact,
  initResearchWorkspace,
  isValidOpenSourceProvenance,
  makeError,
  memoryDirPath,
  normalizeSha256Token,
  parseCsvStrings,
  parseDataManifestInvariantsStrict,
  parseStrictBoolean,
  portfolioFilePath,
  readJsonPlainOrThrow,
  readProjectManifestStrict,
  requireNonNegativeFinite,
  resolveInsideWorkspace,
  roundsFilePath,
  safeLstat,
  topicMemoryDirPath,
  validateTopicId,
} from './lib-ledger-budget.mjs';

export function normalizeCliAcceptedPaths(rootCwd, relOrAbsPaths = [], expectDir = false) {
  if (!rootCwd || !Array.isArray(relOrAbsPaths) || relOrAbsPaths.length === 0) return [];
  const resolvedRoot = path.resolve(rootCwd);
  const seen = new Set();
  const out = [];
  for (const raw of relOrAbsPaths) {
    const clean = sanitizeAcceptedWorkspaceRelPath(resolvedRoot, raw, { expectDir });
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function commitCliAcceptedPathsSafe(rootCwd, slug, relOrAbsPaths = [], relOrAbsDirs = []) {
  const onlyPaths = normalizeCliAcceptedPaths(rootCwd, relOrAbsPaths, false);
  const onlyDirs = normalizeCliAcceptedPaths(rootCwd, relOrAbsDirs, true);
  if (onlyPaths.length === 0 && onlyDirs.length === 0) return;
  try {
    commitAcceptedWorkspaceState(path.resolve(rootCwd), { slug, onlyPaths, onlyDirs });
  } catch {
    /* non-fatal if symlink guard rejects external path */
  }
}

export function buildProjectPortal(opts = {}) {
  const slug = opts?.slug || pluginSlug();
  const res = buildProjectPortalCore(opts);
  if (res && res.canonicalRoot) {
    const deliverableCandidates = [
      ...(res.deliverablePortalPath ? [res.deliverablePortalPath] : []),
      ...(Array.isArray(res.deliverableExplorerPaths) ? res.deliverableExplorerPaths : []),
    ];
    if (normalizeCliAcceptedPaths(res.canonicalRoot, deliverableCandidates).length > 0) {
      commitCliAcceptedPathsSafe(res.canonicalRoot, slug, [
        ...deliverableCandidates,
        `.${slug}/portal-config.json`,
        res.controlPortalPath,
        ...Object.values(res.controlIsolatedPaths || {}),
      ]);
    }
  }
  return res;
}

export function approveDecision(opts = {}) {
  const res = approveDecisionCore(opts);
  return attachLivePortalMeta(res, opts?.cwd || process.cwd(), res?.activatedNextTopic || '');
}

export function kickoffApprove({ cwd = process.cwd(), note = '' } = {}) {
  const canonical = resolveCanonicalProjectRoot(cwd);
  return kickoffApproveCore({
    cwd: canonical,
    note,
    extraDocCheck: (resolvedDir) =>
      checkHumanDocs({ cwd: resolvedDir, requireTopicDoc: false, checkDeliverables: false }),
  });
}

export function kickoffStatus({ cwd = process.cwd(), ...rest } = {}) {
  return kickoffStatusCore({ cwd: resolveCanonicalProjectRoot(cwd), ...rest });
}

const JUNK_FILENAME_RE = /(?:_v\d+|_final|_backup|_old|_copy|_fixed|^tmp_|\scopy)/i;
const REDUNDANT_HANDOFF_DOC_RE = /^(?:HANDOFF|HANDOVER)(?:[-_.].+)?\.md$/i;
const UNREQUESTED_ARCHIVE_EXT_RE = /\.(?:zip|tar\.gz|tgz|7z|rar)$/i;
const FORBIDDEN_TOPIC_WEIGHT_EXT_RE = /\.(?:pt|pth|ckpt|bin|safetensors|onnx|gguf)$/i;
const MAX_TOPIC_FILE_BYTES = 5 * 1024 * 1024;
const CODE_OR_CONFIG_EXT_RE = /\.(?:py|mjs|js|ts|sh|ps1|rs|cpp|cc|c|h|hpp|go|java|rb|lua|r|jl|sql|yaml|yml|json|toml)$/i;

function buildDefaultOwnershipMatrix(preset, slug) {
  const ctrlGlob = `.${slug}/**`;
  const matrix = {
    'res-lead': {
      allow: [
        'work/PORTFOLIO.md',
        'work/topics/*/TOPIC.md',
        'work/plan/**',
        ...(preset === 'lite' ? ['work/literature/**'] : []),
        ctrlGlob,
      ],
      deny: [
        'work/topics/*/methods/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/reviews/**',
        'work/repro-reports/**',
      ],
    },
    'res-librarian': {
      allow: ['work/literature/**'],
      deny: [
        'work/topics/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/reviews/**',
        ctrlGlob,
      ],
    },
    'res-methodologist': {
      allow: ['work/plan/**'],
      deny: [
        'work/topics/*/methods/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/reviews/**',
        'work/repro-reports/**',
        ctrlGlob,
      ],
    },
    'res-specialist': {
      allow: [
        'work/topics/*/methods/**',
        'work/topics/*/rounds/**',
        'work/experiments/**',
        'work/data/**',
        'work/framework/**',
        'work/baselines/**',
        ...(preset === 'lite' ? ['work/deliverables/**', 'work/drafts/**', 'work/topics/*/TOPIC.md'] : []),
      ],
      deny: [
        'work/reviews/**',
        'work/repro-reports/**',
        ...(preset === 'lite' ? [] : ['work/deliverables/**']),
        ctrlGlob,
      ],
    },
    'res-evolver': {
      allow: [
        'work/PORTFOLIO.md',
        'work/topics/*/TOPIC.md',
        'work/topics/*/rounds/**',
        'work/plan/evolution/**',
        `.${slug}/ledger.jsonl`,
        `.${slug}/memory/**`,
        `.${slug}/project.json`,
      ],
      deny: [
        'work/topics/*/methods/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/reviews/**',
        'work/repro-reports/**',
      ],
    },
    'res-scheduler': {
      allow: [
        'work/plan/schedule/**',
        `.${slug}/budget.json`,
        `.${slug}/cache-index.json`,
        `.${slug}/resource-state.json`,
      ],
      deny: [
        'work/topics/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/reviews/**',
        'work/repro-reports/**',
      ],
    },
    'res-synthesizer': {
      allow: ['work/deliverables/**', 'work/drafts/**'],
      deny: [
        'work/topics/*/methods/**',
        'work/experiments/**/raw/**',
        'work/baselines/**',
        'work/framework/**',
        'work/reviews/**',
        'work/repro-reports/**',
        ctrlGlob,
      ],
    },
    'res-reviewer': {
      allow: ['work/reviews/**'],
      deny: [
        'work/topics/**',
        'work/experiments/**',
        'work/baselines/**',
        'work/framework/**',
        'work/deliverables/**',
        'work/drafts/**',
        'work/extensions/**',
        'work/plan/**',
        ctrlGlob,
      ],
    },
    'fw-architect': {
      allow: ['work/plan/framework/**', 'work/framework/interfaces/**'],
      deny: ['work/experiments/**/raw/**', 'work/deliverables/**', 'work/reviews/**', 'work/repro-reports/**'],
    },
    'fw-developer': {
      allow: [
        'work/framework/loader/**',
        'work/framework/evaluator/**',
        'work/framework/diagnostics/**',
        'work/framework/modules/**',
      ],
      deny: ['work/reviews/**', 'work/repro-reports/**', 'work/deliverables/**', 'work/experiments/**/raw/**'],
    },
    'fw-integrator': {
      allow: ['work/framework/**', 'work/baselines/**', 'work/data/**'],
      deny: ['work/reviews/**', 'work/repro-reports/**', 'work/deliverables/**', 'work/experiments/**/raw/**'],
    },
    'fw-reproducer': {
      allow: ['work/repro-reports/**'],
      deny: [
        'work/topics/**',
        'work/framework/**',
        'work/baselines/**',
        'work/experiments/**',
        'work/deliverables/**',
        'work/drafts/**',
        'work/reviews/**',
        ctrlGlob,
      ],
    },
    'role-foundry': {
      allow: [`.${slug}/custom-skills/**`, `.${slug}/ownership.json`, 'work/plan/foundry/**'],
      deny: [
        'work/topics/*/methods/**',
        'work/experiments/**',
        'work/deliverables/**',
        'work/reviews/**',
        'work/repro-reports/**',
      ],
    },
    'res-curator': {
      allow: ['work/plan/**', `.${slug}/memory/**`],
      deny: [
        'work/deliverables/**',
        'work/drafts/**',
        'work/topics/**',
        'work/baselines/**',
        'work/framework/**',
        'work/reviews/**',
        'work/visual-reviews/**',
        'work/figures/**',
        'work/repro-reports/**',
      ],
    },
    'res-visualizer': {
      allow: ['work/figures/**'],
      deny: ['work/overview/**', 'work/theory/**', 'work/data/**', 'work/topics/**', 'work/experiments/**', 'work/baselines/**', 'work/framework/**', 'work/deliverables/**', 'work/reviews/**', 'work/visual-reviews/**', 'work/repro-reports/**', ctrlGlob],
    },
    'res-art-critic': {
      allow: ['work/visual-reviews/**'],
      deny: ['work/figures/**', 'work/overview/**', 'work/theory/**', 'work/data/**', 'work/topics/**', 'work/experiments/**', 'work/baselines/**', 'work/framework/**', 'work/deliverables/**', 'work/reviews/**', 'work/repro-reports/**', ctrlGlob],
    },
    'res-illustrator': {
      allow: ['work/overview/**'],
      deny: ['work/figures/**', 'work/theory/**', 'work/visual-reviews/**', 'work/data/**', 'work/topics/**', 'work/experiments/**', 'work/baselines/**', 'work/framework/**', 'work/deliverables/**', 'work/reviews/**', 'work/repro-reports/**', ctrlGlob],
    },
    'res-theorist': {
      allow: ['work/theory/**'],
      deny: ['work/figures/**', 'work/overview/**', 'work/visual-reviews/**', 'work/data/**', 'work/topics/**', 'work/experiments/**', 'work/baselines/**', 'work/framework/**', 'work/deliverables/**', 'work/reviews/**', 'work/repro-reports/**', ctrlGlob],
    },
  };
  return matrix;
}

function renderProjectStructureMd({ mode, csDomain, topicIds, roundsPerTopic, maxOptRoundsPerTopic = 4, paradigmStagnationTopics = 3, mountedReadOnlyPaths, slug }) {
  const mountDisplay = mountedReadOnlyPaths.length > 0 ? `\`${mountedReadOnlyPaths.join('`, `')}\`` : 'N/A';
  return [
    '# 科研项目目录导航契约（PROJECT STRUCTURE）',
    '',
    `- **项目模式**：\`${mode}\` ｜ **领域**：\`${csDomain}\``,
    `- **演进规格**：单代架构最多 **\`${paradigmStagnationTopics}\` 个课题** × 每课题最多 **\`${maxOptRoundsPerTopic}\` 轮寻优（破基线后放行补证，总轮次上限 \`${roundsPerTopic}\`）** ｜ **基线准则**：仅纳管官方开源可跑 SOTA`,
    '',
    '## 1. 核心目录速查表',
    '| 资产类别 | 固定相对路径 | 读写与防混乱硬规则 |',
    '| :--- | :--- | :--- |',
    '| **多课题全局总览** | `work/PORTFOLIO.md` | 人类可读（`<=80`行），展示架构演化世代、各候选课题进度与切换结论 |',
    '| **单课题纯干货总报告** | `work/topics/<T>/TOPIC.md` | 人类写论文直通主文档（`<=100`行，零内部机器术语） |',
    '| **单轮实验纯干货简报** | `work/topics/<T>/rounds/round-XX.md` | 每轮 1 篇纯干货（`<=100`行），记录问题、做法、对比表与原因剖析 |',
    '| **每轮新方法源码与配置** | `work/topics/<T>/methods/rXX/` | 每轮独立建夹（兼容独立新架构 `standalone-arch`）；跑通记账后永久只读封存 |',
    '| **官方开源 SOTA 基线** | `work/baselines/<slug>/` | 必须包含 `UPSTREAM_LOCK.json`（开源 URL+Commit）；校准后只读锁死 |',
    '| **跨课题公平裁判底座** | `work/framework/{loader,evaluator,diagnostics}/` | 统一数据加载与铁面裁判脚本；跨代破框时仅复用裁判，不强绑旧方法模块 |',
    '| **数据集与开发/测试切分** | `work/data/{DATA_MANIFEST.json,splits/}` | 原始数据与挂载源只读；`train / dev / test` 物理隔离，严禁偷看 `test` |',
    '| **原始指标 JSON 与图表** | `work/experiments/<T>/rXX/{raw,figures}/` | `raw/` 只增防篡改；大体积权重与构建缓存统一放入 `artifacts/` |',
    '| **最终论文与交付代码包** | `work/deliverables/` | 课题通关后合成的完整报告、论文草稿与最优方法复现包 |',
    `| **AI 结构化快查记忆** | \`.${slug}/memory/\` | 隐藏控制区，供 \`memory query brief/best/blacklist/matrix/checklist\` 检索 |`,
    '',
    '## 2. 原位挂载源只读保护清单',
    `- 只读保护路径：${mountDisplay}（探索全程严禁移动、删除、覆写或污染用户原有文件）`,
    '',
    '## 3. 工作区整洁红线',
    '1. 严禁散落独立野脚本，严禁出现 `*_v2`、`*_final`、`*_backup`、`tmp_*` 等混乱文件命名。',
    '2. 剥离消融、极端压测与超参扫描轮优先采用 `config-override` 复用最优轮源码，禁止复制十份代码。',
    '3. 模型权重与 `>5MB` 中间产物一律落入 `work/experiments/<T>/rXX/artifacts/`，严禁混入 `work/topics/`。',
    '',
  ].join('\n');
}

function renderInitialTopicMd({ topicId, title, roundsPerTopic, maxOptRoundsPerTopic = 4 }) {
  return [
    `# ${topicId}：${title}`,
    '',
    `- **当前状态**：进行中（寻优上限 ${maxOptRoundsPerTopic} 轮 / 总上限 ${roundsPerTopic} 轮，等待开源 SOTA 基线校准与开发集瓶颈诊断）`,
    '- **一句话核心结论**：待完成基线实测与首轮核心机制验证后更新。',
    '',
    '## 1. 现有方法痛点与我们的核心思路',
    '- **现有开源方法卡在哪**：待结合开发集误差分桶定量定位头号性能瓶颈。',
    '- **核心创新设计**：围绕实测瓶颈设计精简正交模块或独立计算架构（关键超参控制在 2 个以内）。',
    '',
    '## 2. 实验设置与开源 SOTA 主结果对比',
    '| 对比方法 | 发表来源与开源仓库 | 主指标 | 关键开销 | 相对最强开源 SOTA |',
    '| :--- | :--- | :---: | :---: | :---: |',
    '| 待填入开源基线 | 官方开源仓库 | - | - | `0.0%` |',
    '',
    '## 3. 与最相近工作的本质区别',
    '- 待基于底层输入统计量、计算原语与作用位点补齐同领域相近工作对比。',
    '',
    '## 4. 多轮寻优与实证验证全脉络',
    '| 轮次 | 本轮核心动作 / 验证目的 | 针对的具体问题 | 主指标 | 关键开销 | 本轮结论 | 单轮报告 |',
    '| :-: | :--- | :--- | :---: | :---: | :--- | :-: |',
    '| - | 尚无已完成轮次 | - | - | - | 待执行 | - |',
    '',
    '## 5. 消融实锤、鲁棒性边界与经验总结',
    '- 待后续轮次补齐单变量剥离消融、极端压力测试、超参缩放与多随机种子统计核验。',
    '',
  ].join('\n');
}

function renderInitialDataProfileMd({ mode, csDomain, mountedReadOnlyPaths }) {
  const srcNote =
    mountedReadOnlyPaths.length > 0 ? `\`${mountedReadOnlyPaths.join('`, `')}\`` : '`work/data/raw/`';
  return [
    '# 原始数据质量探查与防污染切分体检报告（DATA PROFILE）',
    '',
    `- **项目模式**：\`${mode}\` ｜ **所属领域**：\`${csDomain}\` ｜ **原始只读输入源**：${srcNote}`,
    '- **探查状态**：初始骨架（待地基轮对原始数据进行只读扫描后更新具体统计值并在基线校准时锁定）',
    '',
    '## 1. 数据规模与原始质量异常清单',
    '- **物理坏行与解析异常**：待扫描统计 0 字节文件、结构断裂记录及缺失监督真值样本数（仅允许切分前隔离）。',
    '- **数值与编码异常**：待扫描统计字段缺失率、`NaN/Inf` 比例、编码异常及长尾不平衡比。',
    '- **近似重复与同源泄漏风险**：待执行精确哈希与近似重复簇扫描，排查跨切分同源样本、同仓库或时间倒挂风险。',
    '',
    '## 2. 防污染物理切分与测试考卷守恒契约',
    '- **切分策略**：按同源簇 / 实体主键 / 时间单调边界执行严格物理隔离切分（`splits/{train,dev,test}` 与 `smoke/`）。',
    '- **测试考卷守恒红线**：切分落盘后标准测试集样本总数（`canonicalTestCount`）与样本主键集合永久恒定，严禁任何后续轮次删减测试难例。',
    '',
    '## 3. 基础处理管线（v0）与跨轮数据优化线索',
    '- **基础管线职责**：`work/framework/loader/base_pipeline.*` 仅在训练集拟合基础统计量，对验证/测试集剥离真值标签执行无状态转换并通过单样本防泄漏自检。',
    '- **后续跨轮探索线索**：待结合开发集误差分桶评估训练集去噪筛选、重采样配比或无泄漏表征变换空间。',
    '',
  ].join('\n');
}

function renderScientificGitignore(slug) {
  return [
    '# Eureka Research Workspace (.gitignore)',
    'node_modules/', '__pycache__/', '*.pyc', '.venv/', 'venv/', 'work/data/raw/**', 'work/experiments/**/artifacts/**',
    '*.pt', '*.pth', '*.ckpt', '*.bin', '*.safetensors', '*.onnx', '*.gguf', '*.parquet', '*.arrow', '*.feather',
    '*.npy', '*.npz', '*.h5', '*.lmdb', `.${slug}/custom-skills/`, '',
  ].join('\n');
}

function createInitialTopicMemoryFiles({
  resolvedCwd, topicId, title, roundsPerTopic, maxOptRoundsPerTopic,
  archGeneration = 'G1', paradigmFamily = 'default-shared-harness', originTrack = 'initial',
  mode, thinkingMode = 'standard', userSeed = '', force = false,
}) {
  const now = new Date().toISOString();
  const tMemDir = topicMemoryDirPath(resolvedCwd, topicId);
  fs.mkdirSync(tMemDir, { recursive: true });

  const baseFile = baselinesFilePath(resolvedCwd, topicId);
  if (force || !fs.existsSync(baseFile)) {
    atomicWriteJson(baseFile, {
      schemaVersion: '1.1',
      topicId,
      locked: false,
      oracleHeadroom: null,
      primaryMetricKey: 'primary',
      higherIsBetter: true,
      bestOpenSota: null,
      baselines: [],
      skippedBaselines: [],
      updatedAt: now,
    });
  } else {
    readJsonPlainOrThrow(baseFile, 'BASELINES_JSON', 'baselines.json');
  }

  const rFile = roundsFilePath(resolvedCwd, topicId);
  if (force || !fs.existsSync(rFile)) {
    fs.writeFileSync(rFile, '', 'utf8');
  }

  const bbFile = blackboardFilePath(resolvedCwd, topicId);
  if (force || !fs.existsSync(bbFile)) {
    atomicWriteJson(bbFile, {
      schemaVersion: '1.1',
      topicId,
      title,
      status: 'ACTIVE',
      thinkingMode,
      ...(userSeed ? { userSeed } : {}),
      roundsPerTopic,
      ...(maxOptRoundsPerTopic !== undefined ? { maxOptRoundsPerTopic } : {}),
      archGeneration,
      paradigmFamily,
      originTrack,
      completedRounds: 0,
      currentTrack: 'explore-sites',
      baselineLocked: false,
      oracleHeadroom: null,
      bestOpenSota: null,
      champion: null,
      complementaryArchive: [],
      roundMode: 'search',
      protocolRevision: 1,
      groupId: 'g1',
      stagnationCounter: 0,
      experienceRevision: 0,
      experienceSha256: null,
      livingHypothesisRevision: 0,
      activeTacticalPivot: null,
      earlyStopAuthorized: false,
      openChallenges: [],
      contributionType: null,
      siteTracker: {},
      deadEndBlacklist: [],
      evidenceChecklist: { beatSota: false, leanDown: false, ablation: false, stress: false, scaling: false, multiseed: false },
      noveltyStatus: { init: null, method: null, final: null, latest: null, latestStage: null, file: null },
      reproPassed: false,
      warnings: [],
      recommendedNextFocus: 'Calibrate open-source SOTA baselines in R0 and run memory lock-baselines.',
      updatedAt: now,
    });
  } else {
    readJsonPlainOrThrow(bbFile, 'BLACKBOARD_JSON', 'blackboard.json');
  }

  const topicWorkDir = path.join(resolvedCwd, 'work', 'topics', topicId);
  fs.mkdirSync(path.join(topicWorkDir, 'rounds'), { recursive: true });
  if (mode !== 'fast-track') {
    fs.mkdirSync(path.join(topicWorkDir, 'methods'), { recursive: true });
    fs.mkdirSync(path.join(resolvedCwd, 'work', 'experiments', topicId), { recursive: true });
  }
  const topicMdPath = path.join(topicWorkDir, 'TOPIC.md');
  if (force || !fs.existsSync(topicMdPath)) {
    fs.writeFileSync(topicMdPath, renderInitialTopicMd({ topicId, title, roundsPerTopic, maxOptRoundsPerTopic: maxOptRoundsPerTopic || 4 }), 'utf8');
  }
}

export function initProjectWorkspace({
  cwd = process.cwd(),
  mode = 'auto',
  csDomain = 'general-cs',
  preset = 'standard',
  entryType = 'C',
  roundsPerTopic = 10,
  maxOptRoundsPerTopic,
  paradigmStagnationTopics,
  incubationTopicsPerGen,
  mountPaths = '',
  mountData = '',
  mountCode = '',
  topic = 'T1',
  topics = '',
  title = 'Primary Research Topic',
  maxRounds,
  maxGpuHours = 8,
  maxWallMinutes = 240,
  maxApiUsd = 20,
  maxTokens = 2000000,
  maxActiveSlots = 2,
  minSignificantDelta = 0.005,
  diminishingReturnsLimit = 0,
  requireKickoff = false,
  kickoffGate = '',
  autoApproveKickoff = false,
  interactionMode = 'autonomous',
  retroMode = '',
  thinkingMode = 'standard',
  paradigmFamily = '',
  userSeed = '',
  force = false,
} = {}) {
  const slug = pluginSlug();
  const normThinkingMode = normalizeThinkingMode(thinkingMode, 'standard');
  const cleanParadigmFamily = normalizeParadigmFamilySlug(paradigmFamily);
  const cleanUserSeed = String(userSeed ?? '').replace(/\r?\n+/g, ' ').trim();
  const resolvedCwd = path.resolve(cwd);
  let anc = resolvedCwd;
  while (!fs.existsSync(anc) && path.dirname(anc) !== anc) anc = path.dirname(anc);
  let realCwd = resolvedCwd;
  try {
    const relTail = path.relative(anc, resolvedCwd);
    realCwd = relTail ? path.join(fs.realpathSync(anc), relTail) : fs.realpathSync(anc);
  } catch { /* fallback to lexical resolvedCwd */ }
  let wtLink = readWorktreeLink(resolvedCwd, slug);
  if (!wtLink.isWorktree && realCwd !== resolvedCwd) wtLink = readWorktreeLink(realCwd, slug);
  const stopAtWtRoot = wtLink.isWorktree === true && wtLink.worktreeRoot ? path.resolve(wtLink.worktreeRoot) : null;
  let stopAtRealWtRoot = stopAtWtRoot;
  if (stopAtWtRoot) {
    try { stopAtRealWtRoot = fs.realpathSync(stopAtWtRoot); } catch { /* ignore */ }
  }
  const ctrlSegLower = `.${slug}`.toLowerCase();
  const pathEq = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  for (const [candCwd, stopRoot] of [[resolvedCwd, stopAtWtRoot], [realCwd, stopAtRealWtRoot]]) {
    for (let cur = candCwd; !stopRoot || !pathEq(cur, stopRoot); cur = path.dirname(cur)) {
      if (path.basename(cur).toLowerCase() === ctrlSegLower) {
        throw makeError(
          'NESTED_CONTROL_PLANE_WORKSPACE_FORBIDDEN',
          `Cannot initialize a research workspace inside control-plane directory "${resolvedCwd}". Initialize at the canonical project root and add new topics T2..Tn via "research-ledger-cli.mjs memory add-topic --cwd <projectRoot> --topic <T>".`
        );
      }
      if (path.dirname(cur) === cur) break;
    }
  }
  fs.mkdirSync(resolvedCwd, { recursive: true });
  const normInteractionMode = normalizeInteractionMode(interactionMode, 'autonomous');
  const normRetroMode = normalizeRetroMode(retroMode, normInteractionMode);

  const normKickoffGate = String(kickoffGate || '').trim().toLowerCase();
  if (normKickoffGate && !['require', 'auto', 'skip'].includes(normKickoffGate)) {
    throw makeError('INVALID_KICKOFF_GATE', `--kickoff-gate must be require, auto, or skip (got "${kickoffGate}").`);
  }
  const boolRequireKickoff =
    requireKickoff !== undefined && requireKickoff !== null && requireKickoff !== ''
      ? parseStrictBoolean(requireKickoff, 'require-kickoff', false)
      : false;
  const boolAutoApproveKickoff =
    autoApproveKickoff !== undefined && autoApproveKickoff !== null && autoApproveKickoff !== ''
      ? parseStrictBoolean(autoApproveKickoff, 'auto-approve-kickoff', false)
      : false;
  const kickoffRequired =
    normKickoffGate === 'skip'
      ? false
      : Boolean(boolRequireKickoff || normKickoffGate === 'require');
  const kickoffApproved =
    normKickoffGate === 'skip' || normKickoffGate === 'auto' || boolAutoApproveKickoff
      ? true
      : !kickoffRequired;

  const normMode = String(mode || 'auto').trim().toLowerCase();
  if (!VALID_PROJECT_MODES.has(normMode)) {
    throw makeError(
      'INVALID_PROJECT_MODE',
      `mode must be auto, greenfield, mount, or fast-track (got "${mode}").`
    );
  }
  const normPreset = String(preset || 'standard').trim().toLowerCase();
  if (!['lite', 'standard', 'full'].includes(normPreset)) {
    throw makeError('INVALID_PRESET', `preset must be lite, standard, or full (got "${preset}").`);
  }
  const normDomain = String(csDomain || 'general-cs').trim() || 'general-cs';
  const rawRoundsPerTopic = requireNonNegativeFinite(roundsPerTopic, 'roundsPerTopic');
  const numRoundsPerTopic = Math.floor(rawRoundsPerTopic);
  if (numRoundsPerTopic < 1) {
    throw makeError('INVALID_NUMERIC_PARAM', `"roundsPerTopic" must be >= 1 (got "${roundsPerTopic}").`);
  }
  const hasExplicitOptCap = maxOptRoundsPerTopic !== undefined && maxOptRoundsPerTopic !== null && maxOptRoundsPerTopic !== '';
  const numMaxOptRounds = hasExplicitOptCap
    ? Math.max(1, Math.floor(requireNonNegativeFinite(maxOptRoundsPerTopic, 'maxOptRoundsPerTopic')))
    : PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic;
  const numParadigmStagnationTopics =
    paradigmStagnationTopics !== undefined && paradigmStagnationTopics !== null && paradigmStagnationTopics !== ''
      ? Math.max(2, Math.floor(requireNonNegativeFinite(paradigmStagnationTopics, 'paradigmStagnationTopics')))
      : PARADIGM_ESCAPE_DEFAULTS.paradigmStagnationTopics;
  const numIncubationTopics =
    incubationTopicsPerGen !== undefined && incubationTopicsPerGen !== null && incubationTopicsPerGen !== ''
      ? Math.max(1, Math.floor(requireNonNegativeFinite(incubationTopicsPerGen, 'incubationTopicsPerGen')))
      : PARADIGM_ESCAPE_DEFAULTS.incubationTopicsPerGen;

  const rawTopics = parseCsvStrings(topics || topic || 'T1');
  const topicIds = (rawTopics.length > 0 ? rawTopics : ['T1']).map(validateTopicId);
  const primaryTopic = topicIds[0];
  const cleanTitle = String(title || 'Primary Research Topic').replace(/\r?\n+/g, ' ').trim() || 'Primary Research Topic';

  // Collect explicit mount paths
  const explicitRawMounts = [
    ...parseCsvStrings(mountPaths),
    ...parseCsvStrings(mountData),
    ...parseCsvStrings(mountCode),
  ];
  const explicitMounts = [];
  for (const m of explicitRawMounts) {
    const resolvedMount = resolveInsideWorkspace(resolvedCwd, m, 'mount path');
    if (resolvedMount.relPosix === 'work' || resolvedMount.relPosix.startsWith('work/')) {
      throw makeError('INVALID_MOUNT_PATH', `Cannot mount internal "work/" directory as read-only ("${m}").`);
    }
    explicitMounts.push(resolvedMount.relPosix);
  }

  // Scan pre-existing user directories & source/data files in `<cwd>` BEFORE creating `work/` or `.eureka-research-swarm/`
  const ignoredTopNames = new Set([
    `.${slug}`, 'work', '.git', '.gitignore', '.DS_Store', 'Thumbs.db',
    'PROJECT_STRUCTURE.md', 'node_modules', 'opencode.json', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md',
  ]);
  const detectedUserPaths = [];
  for (const entry of fs.readdirSync(resolvedCwd, { withFileTypes: true })) {
    if (ignoredTopNames.has(entry.name) || entry.name.startsWith('.')) continue;
    detectedUserPaths.push(entry.name);
  }

  let effectiveMode = normMode;
  if (normMode === 'auto') {
    effectiveMode = explicitMounts.length > 0 || detectedUserPaths.length > 0 ? 'mount' : 'greenfield';
  }

  const mountedSet = new Set();
  for (const p of explicitMounts) mountedSet.add(p);
  if (effectiveMode === 'mount' || (effectiveMode === 'fast-track' && detectedUserPaths.length > 0)) {
    for (const p of detectedUserPaths) mountedSet.add(p);
  }
  const mountedReadOnlyPaths = [...mountedSet];

  // Create standardized 4-Quadrant workspace directories
  const baseWorkDirs = ['data', 'literature', 'plan', 'reviews', 'deliverables'];
  for (const subDir of baseWorkDirs) {
    fs.mkdirSync(path.join(resolvedCwd, 'work', subDir), { recursive: true });
  }
  if (effectiveMode !== 'fast-track') {
    for (const expDir of [
      'data/raw', 'data/splits', 'data/smoke', 'framework/interfaces', 'framework/loader',
      'framework/evaluator', 'framework/diagnostics', 'baselines', 'experiments/baselines',
      'repro-reports', 'figures', 'visual-reviews',
    ]) {
      fs.mkdirSync(path.join(resolvedCwd, 'work', expDir), { recursive: true });
    }
  }

  const now = new Date().toISOString();
  if (effectiveMode !== 'fast-track') {
    const dataProfilePath = path.join(resolvedCwd, 'work', 'data', 'DATA_PROFILE.md');
    if (force || !fs.existsSync(dataProfilePath)) {
      fs.writeFileSync(
        dataProfilePath,
        renderInitialDataProfileMd({ mode: effectiveMode, csDomain: normDomain, mountedReadOnlyPaths }),
        'utf8'
      );
    }
  }

  const dataManifestPath = path.join(resolvedCwd, 'work', 'data', 'DATA_MANIFEST.json');
  if (force || !fs.existsSync(dataManifestPath)) {
    atomicWriteJson(dataManifestPath, {
      schemaVersion: '1.2',
      mode: effectiveMode,
      csDomain: normDomain,
      mountedReadOnlySources: mountedReadOnlyPaths,
      profileDoc: effectiveMode !== 'fast-track' ? 'work/data/DATA_PROFILE.md' : null,
      splits: {
        train: 'work/data/splits/train',
        dev: 'work/data/splits/dev',
        test: 'work/data/splits/test',
        smoke: 'work/data/smoke',
      },
      invariants: {
        canonicalTestCount: null,
        canonicalTestIdsSha256: null,
        allowTestRowDrop: false,
        allowTestLabelMutation: false,
        transductiveGraphDeclared: false,
      },
      antiTestSnooping: true,
      createdAt: now,
    });
  } else {
    readJsonPlainOrThrow(dataManifestPath, 'DATA_MANIFEST', 'DATA_MANIFEST.json');
  }

  // Initialize control files (`budget.json`, `ledger.jsonl`, `cache-index.json`, `ownership.json`, `project.json`)
  const ledgerInit = initResearchWorkspace({
    cwd: resolvedCwd,
    entryType,
    preset: normPreset,
    maxRounds: maxRounds ?? numRoundsPerTopic,
    maxGpuHours,
    maxWallMinutes,
    maxApiUsd,
    maxTokens,
    maxActiveSlots,
    minSignificantDelta,
    diminishingReturnsLimit,
    overwrite: force,
  });

  const ownPath = ownershipFilePath(resolvedCwd);
  if (force || !fs.existsSync(ownPath)) {
    atomicWriteJson(ownPath, buildDefaultOwnershipMatrix(normPreset, slug));
  } else {
    readJsonPlainOrThrow(ownPath, 'OWNERSHIP_MANIFEST', 'ownership.json');
  }

  const projPath = projectFilePath(resolvedCwd);
  const projectObj = {
    schemaVersion: '2.1',
    canonicalLayoutVersion: 1,
    plugin: slug,
    mode: effectiveMode,
    csDomain: normDomain,
    preset: normPreset,
    roundsPerTopic: numRoundsPerTopic,
    ...(hasExplicitOptCap ? { maxOptRoundsPerTopic: numMaxOptRounds } : {}),
    paradigmStagnationTopics: numParadigmStagnationTopics,
    incubationTopicsPerGen: numIncubationTopics,
    activeTopic: primaryTopic,
    thinkingMode: normThinkingMode,
    ...(cleanUserSeed ? { userSeed: cleanUserSeed } : {}),
    interactionMode: normInteractionMode,
    retroMode: normRetroMode,
    pendingUserDecision: null,
    pendingRetroApproval: null,
    approvedDecisionTokens: [],
    kickoffRequired,
    kickoffApproved,
    livingHypothesisOnly: true,
    tacticsLocked: false,
    baselineLocked: false,
    lockedBaselines: [],
    mountedReadOnlyPaths,
    sealedPaths: [],
    createdAt: now,
    updatedAt: now,
  };
  if (force || !fs.existsSync(projPath)) {
    atomicWriteJson(projPath, projectObj);
  } else {
    readProjectManifestStrict(projPath, slug);
  }

  // Initialize `.eureka-research-swarm/memory/portfolio.json` & topic structures
  fs.mkdirSync(memoryDirPath(resolvedCwd), { recursive: true });
  const portPath = portfolioFilePath(resolvedCwd);
  if (force || !fs.existsSync(portPath)) {
    atomicWriteJson(portPath, {
      schemaVersion: '1.1', roundsPerTopic: numRoundsPerTopic,
      ...(hasExplicitOptCap ? { maxOptRoundsPerTopic: numMaxOptRounds } : {}),
      paradigmStagnationTopics: numParadigmStagnationTopics, incubationTopicsPerGen: numIncubationTopics,
      activeArchGeneration: 'G1',
      archGenerations: [{ generationId: 'G1', paradigmFamily: cleanParadigmFamily, originTrack: 'initial', topicIds: [...topicIds], createdAt: now }],
      exhaustedParadigms: [], activeTopic: primaryTopic, thinkingMode: normThinkingMode, sharedHarness: 'default',
      topics: topicIds.map((tId, idx) => ({
        topicId: tId, title: idx === 0 ? cleanTitle : `Candidate Topic ${tId}`, status: idx === 0 ? 'ACTIVE' : 'QUEUED',
        thinkingMode: normThinkingMode, sharedHarness: 'default', archGeneration: 'G1',
        paradigmFamily: cleanParadigmFamily, originTrack: 'initial', bottleneckTarget: '', completedRounds: 0, verdict: null,
      })),
      globalDeadEndBlacklist: [], exposedBottlenecks: [], updatedAt: now,
    });
  } else {
    readJsonPlainOrThrow(portPath, 'PORTFOLIO_MEMORY', 'portfolio.json');
  }

  for (const [idx, tId] of topicIds.entries()) {
    createInitialTopicMemoryFiles({
      resolvedCwd, topicId: tId, title: idx === 0 ? cleanTitle : `Candidate Topic ${tId}`, roundsPerTopic: numRoundsPerTopic,
      ...(hasExplicitOptCap ? { maxOptRoundsPerTopic: numMaxOptRounds } : {}),
      archGeneration: 'G1', paradigmFamily: cleanParadigmFamily, originTrack: 'initial',
      mode: effectiveMode, thinkingMode: normThinkingMode, userSeed: cleanUserSeed, force,
    });
    if (idx > 0) {
      const bbFile = blackboardFilePath(resolvedCwd, tId);
      const bb = readJsonPlainOrThrow(bbFile, 'BLACKBOARD_JSON', 'blackboard.json');
      if (bb.status === 'ACTIVE') {
        bb.status = 'QUEUED';
        atomicWriteJson(bbFile, bb);
      }
    }
  }

  if (topicIds.length > 1 && !(kickoffRequired && !kickoffApproved)) {
    const portMdPath = path.join(resolvedCwd, 'work', 'PORTFOLIO.md');
    if (force || !fs.existsSync(portMdPath)) {
      const portLines = [
        '# 多候选课题探索总览（PORTFOLIO）',
        '',
        '| 课题编号 | 课题名称 | 共享评测底座 | 当前状态 | 已完成轮次 | 裁决结论 |',
        '| :-: | :--- | :---: | :---: | :-: | :---: |',
        ...topicIds.map(
          (tId, idx) =>
            `| ${tId} | ${idx === 0 ? cleanTitle : `Candidate Topic ${tId}`} | default | ${idx === 0 ? '进行中' : '排队候选'} | 0/${numRoundsPerTopic} | - |`
        ),
        '',
      ];
      fs.writeFileSync(portMdPath, portLines.join('\n'), 'utf8');
    }
  }

  // Place `PROJECT_STRUCTURE.md` in `work/` under `mount` mode to avoid polluting user's root directory!
  const structurePath =
    effectiveMode === 'mount' || (effectiveMode === 'fast-track' && mountedReadOnlyPaths.length > 0)
      ? path.join(resolvedCwd, 'work', 'PROJECT_STRUCTURE.md')
      : path.join(resolvedCwd, 'PROJECT_STRUCTURE.md');
  if (force || !fs.existsSync(structurePath)) {
    fs.writeFileSync(
      structurePath,
      renderProjectStructureMd({
        mode: effectiveMode,
        csDomain: normDomain,
        topicIds,
        roundsPerTopic: numRoundsPerTopic,
        mountedReadOnlyPaths,
        slug,
      }),
      'utf8'
    );
  }

  let gitignorePath = null;
  if (effectiveMode === 'greenfield') {
    gitignorePath = path.join(resolvedCwd, '.gitignore');
    if (force || !fs.existsSync(gitignorePath)) {
      fs.writeFileSync(gitignorePath, renderScientificGitignore(slug), 'utf8');
    }
  }

  const activeProject = readProjectManifestStrict(projPath, slug);
  writeDecisionGovernanceSeal(resolvedCwd, activeProject, slug);
  writeRetroGovernanceSeal(resolvedCwd, activeProject, slug);
  const out = attachLivePortalMeta(
    {
      ok: true,
      mode: activeProject.mode,
      interactionMode: activeProject.interactionMode || normInteractionMode,
      retroMode: activeProject.retroMode || normRetroMode,
      thinkingMode: activeProject.thinkingMode || normThinkingMode,
      ...(activeProject.userSeed || cleanUserSeed ? { userSeed: activeProject.userSeed || cleanUserSeed } : {}),
      csDomain: activeProject.csDomain,
      preset: activeProject.preset,
      roundsPerTopic: activeProject.roundsPerTopic,
      activeTopic: activeProject.activeTopic,
      mountedReadOnlyPaths: activeProject.mountedReadOnlyPaths,
      projectPath: projPath,
      ownershipPath: ownPath,
      portfolioPath: portPath,
      structurePath,
      gitignorePath,
      budgetPath: ledgerInit.budgetPath,
      project: activeProject,
    },
    resolvedCwd,
    primaryTopic
  );

  const initAnchoredCandidates = [
    '.gitignore',
    'PROJECT_STRUCTURE.md',
    'work/PROJECT_STRUCTURE.md',
    'work/PORTFOLIO.md',
    'work/data/DATA_MANIFEST.json',
    'work/data/DATA_PROFILE.md',
    `.${slug}/project.json`,
    `.${slug}/ownership.json`,
    `.${slug}/budget.json`,
    `.${slug}/ledger.jsonl`,
    `.${slug}/cache-index.json`,
    `.${slug}/memory/portfolio.json`,
    `.${slug}/portal-config.json`,
    `.${slug}/portal/index.html`,
    out.controlPortalPath || '',
    gitignorePath || '',
    structurePath || '',
    ...(Array.isArray(ledgerInit.created) ? ledgerInit.created : []),
  ];
  const initAnchoredDirs = [
    ...baseWorkDirs.map((d) => `work/${d}`),
    ...(effectiveMode !== 'fast-track'
      ? [
          'work/data/raw',
          'work/data/splits',
          'work/data/smoke',
          'work/framework/interfaces',
          'work/framework/loader',
          'work/framework/evaluator',
          'work/framework/diagnostics',
          'work/baselines',
          'work/experiments/baselines',
          'work/repro-reports',
          'work/figures',
          'work/visual-reviews',
        ]
      : []),
  ];
  for (const tId of topicIds) {
    initAnchoredCandidates.push(
      `work/topics/${tId}/TOPIC.md`,
      `.${slug}/memory/topics/${tId}/baselines.json`,
      `.${slug}/memory/topics/${tId}/rounds.jsonl`,
      `.${slug}/memory/topics/${tId}/blackboard.json`,
      `.${slug}/portal/topics/${tId}/explore.html`
    );
    initAnchoredDirs.push(`work/topics/${tId}/rounds`, `work/topics/${tId}/methods`, `work/experiments/${tId}`);
  }
  commitCliAcceptedPathsSafe(resolvedCwd, slug, initAnchoredCandidates, initAnchoredDirs);
  return out;
}

function walkWorkspaceSubtree(absDir, relPrefix, cb) {
  const rootStat = safeLstat(absDir);
  if (!rootStat) return;
  if (rootStat.isSymbolicLink()) {
    cb(
      {
        name: path.basename(absDir),
        isSymbolicLink: () => true,
        isDirectory: () => false,
        isFile: () => false,
      },
      absDir,
      relPrefix
    );
    return;
  }
  if (!rootStat.isDirectory()) return;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = path.join(absDir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    cb(entry, full, rel);
    if (!entry.isSymbolicLink() && entry.isDirectory()) {
      walkWorkspaceSubtree(full, rel, cb);
    }
  }
}

export function checkWorkspaceLayout({ cwd = process.cwd(), strict = false } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const violations = [];
  const seenSymlinkPaths = new Set();
  const pushSymlinkViolation = (relPosix) => {
    if (seenSymlinkPaths.has(relPosix)) return;
    seenSymlinkPaths.add(relPosix);
    violations.push({
      rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE',
      path: relPosix,
      detail: `Symbolic link or directory junction "${relPosix}" is forbidden inside research workspace.`,
    });
  };

  let mountedSet = new Set();
  let parsedProjectObj = null;
  const projPath = projectFilePath(resolvedCwd);
  const projStat = safeLstat(projPath);
  if (projStat) {
    if (projStat.isSymbolicLink() || !projStat.isFile()) {
      violations.push({
        rule: 'CORRUPT_PROJECT_JSON',
        path: `.${slug}/project.json`,
        detail: `Corrupt project.json at "${projPath}": symbolic links and non-files are forbidden.`,
      });
    } else {
      try {
        const proj = JSON.parse(fs.readFileSync(projPath, 'utf8'));
        const validProj = validateProjectManifestObject(proj, projPath, slug);
        if (!validProj.ok) {
          violations.push({
            rule: 'CORRUPT_PROJECT_JSON',
            path: `.${slug}/project.json`,
            detail: validProj.reason,
          });
        } else {
          parsedProjectObj = proj;
          if (Array.isArray(proj.mountedReadOnlyPaths)) {
            mountedSet = new Set(proj.mountedReadOnlyPaths.map((p) => String(p).replace(/\\/g, '/').replace(/\/+$/g, '')));
          }
        }
      } catch {
        violations.push({
          rule: 'CORRUPT_PROJECT_JSON',
          path: `.${slug}/project.json`,
          detail: `Corrupt project.json at "${projPath}".`,
        });
      }
    }
  }

  const isInsideMounted = (relPosix) => {
    for (const m of mountedSet) {
      if (relPosix === m || relPosix.startsWith(`${m}/`)) return true;
    }
    return false;
  };

  const workStat = safeLstat(path.join(resolvedCwd, 'work'));
  if (workStat && workStat.isSymbolicLink()) {
    pushSymlinkViolation('work');
  }

  // 1. Open-source provenance check on `work/baselines/<slug>/UPSTREAM_LOCK.json`
  const baselinesDir = path.join(resolvedCwd, 'work', 'baselines');
  const baselinesStat = safeLstat(baselinesDir);
  if (baselinesStat && baselinesStat.isSymbolicLink()) {
    pushSymlinkViolation('work/baselines');
  } else if (baselinesStat && baselinesStat.isDirectory()) {
    for (const entry of fs.readdirSync(baselinesDir, { withFileTypes: true })) {
      const bSlug = entry.name;
      const relBase = `work/baselines/${bSlug}`;
      if (entry.isSymbolicLink()) {
        pushSymlinkViolation(relBase);
        continue;
      }
      if (!entry.isDirectory()) continue;
      if (!isValidBaselineSlug(bSlug)) {
        violations.push({
          rule: 'INVALID_BASELINE_SLUG',
          path: relBase,
          detail: `Baseline directory "${relBase}" has an invalid slug name.`,
        });
        continue;
      }
      const lockPath = path.join(baselinesDir, bSlug, 'UPSTREAM_LOCK.json');
      const relLock = `work/baselines/${bSlug}/UPSTREAM_LOCK.json`;
      const lockStat = safeLstat(lockPath);
      if (!lockStat) {
        violations.push({
          rule: 'MISSING_UPSTREAM_LOCK',
          path: relBase,
          detail: `Baseline "${relBase}" is missing required UPSTREAM_LOCK.json (closed-source or hand-rolled baselines without open-source provenance are forbidden).`,
        });
        continue;
      }
      if (lockStat.isSymbolicLink() || !lockStat.isFile()) {
        pushSymlinkViolation(relLock);
        continue;
      }
      try {
        const lockObj = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        const repoUrl = isPlainObject(lockObj) ? String(lockObj.repoUrl || lockObj.url || '').trim() : '';
        const commit = isPlainObject(lockObj) ? String(lockObj.commit || lockObj.commitSha || '').trim() : '';
        if (!isValidOpenSourceProvenance(repoUrl, commit)) {
          violations.push({
            rule: 'INVALID_UPSTREAM_LOCK',
            path: relLock,
            detail: `"${relLock}" must specify a valid open-source "repoUrl" and non-placeholder "commit" SHA.`,
          });
        }
      } catch {
        violations.push({
          rule: 'INVALID_UPSTREAM_LOCK',
          path: relLock,
          detail: `"${relLock}" contains invalid JSON.`,
        });
      }
    }
  }

  // 2. Junk filename sprawl & symlink check across workspace root and managed `work/` subtrees
  const hostRootExemptNames = new Set([
    `.${slug}`,
    '.git',
    'node_modules',
    'work',
    '.claude',
    '.codex',
    '.gemini',
    '.cursor',
    '.agents',
    '.agent',
    '.vscode',
    '.windsurf',
    '.opencode',
    '.roo',
    '.github',
    '.clinerules',
    '.cline',
    '.mcp.json',
    'opencode.json',
    '.roomodes',
  ]);
  if (fs.existsSync(resolvedCwd)) {
    for (const entry of fs.readdirSync(resolvedCwd, { withFileTypes: true })) {
      if (hostRootExemptNames.has(entry.name)) {
        continue;
      }
      if (isInsideMounted(entry.name)) continue;
      if (entry.isSymbolicLink()) {
        pushSymlinkViolation(entry.name);
        continue;
      }
      if (JUNK_FILENAME_RE.test(entry.name)) {
        violations.push({
          rule: 'JUNK_FILENAME_DETECTED',
          path: entry.name,
          detail: `Junk filename "${entry.name}" detected in workspace root.`,
        });
      } else if (Boolean(strict) && entry.isFile() && /\.(?:py|sh|ps1|rs|cpp|c|go|mjs|js)$/i.test(entry.name)) {
        violations.push({
          rule: 'STRAY_ROOT_SCRIPT',
          path: entry.name,
          detail: `Stray script "${entry.name}" in workspace root (move under work/framework/ or work/topics/<T>/methods/rXX/).`,
        });
      }
      if (entry.isFile() && REDUNDANT_HANDOFF_DOC_RE.test(entry.name)) {
        violations.push({
          rule: 'REDUNDANT_HANDOFF_DOC',
          path: entry.name,
          detail:
            'Redundant handoff document is forbidden; use work/PORTFOLIO.md, work/topics/<T>/TOPIC.md, and the interactive portal instead.',
        });
      }
    }
  }

  if (workStat && !workStat.isSymbolicLink() && workStat.isDirectory()) {
    for (const entry of fs.readdirSync(path.join(resolvedCwd, 'work'), { withFileTypes: true })) {
      const relWorkChild = `work/${entry.name}`;
      if (isInsideMounted(relWorkChild)) continue;
      if (!entry.isSymbolicLink() && entry.isFile() && REDUNDANT_HANDOFF_DOC_RE.test(entry.name)) {
        violations.push({
          rule: 'REDUNDANT_HANDOFF_DOC',
          path: relWorkChild,
          detail:
            'Redundant handoff document is forbidden; use work/PORTFOLIO.md, work/topics/<T>/TOPIC.md, and the interactive portal instead.',
        });
      }
    }
  }

  const handoffGuardedSubtrees = new Set([
    'work/topics', 'work/plan', 'work/deliverables', 'work/drafts',
    'work/literature', 'work/reviews', 'work/repro-reports', 'work/figures', 'work/overview', 'work/theory', 'work/visual-reviews',
  ]);
  const archiveForbiddenSubtrees = new Set([
    'work/deliverables', 'work/topics', 'work/plan', 'work/reviews',
    'work/repro-reports', 'work/figures', 'work/overview', 'work/theory', 'work/visual-reviews',
  ]);

  for (const sub of [
    'work/topics', 'work/framework', 'work/baselines', 'work/plan', 'work/deliverables',
    'work/drafts', 'work/literature', 'work/reviews', 'work/repro-reports', 'work/figures', 'work/overview', 'work/theory', 'work/visual-reviews',
  ]) {
    walkWorkspaceSubtree(path.join(resolvedCwd, sub), sub, (entry, _full, rel) => {
      if (entry.isSymbolicLink()) {
        pushSymlinkViolation(rel);
      }
      if (JUNK_FILENAME_RE.test(entry.name)) {
        violations.push({
          rule: 'JUNK_FILENAME_DETECTED',
          path: rel,
          detail: `Junk filename "${rel}" matches forbidden sprawl pattern (*_v2, *_final, *_backup, *_copy, tmp_*).`,
        });
      }
      if (isInsideMounted(rel)) return;
      if (!entry.isSymbolicLink() && entry.isFile()) {
        if (handoffGuardedSubtrees.has(sub) && REDUNDANT_HANDOFF_DOC_RE.test(entry.name)) {
          violations.push({
            rule: 'REDUNDANT_HANDOFF_DOC',
            path: rel,
            detail:
              'Redundant handoff document is forbidden; use work/PORTFOLIO.md, work/topics/<T>/TOPIC.md, and the interactive portal instead.',
          });
        }
        if (archiveForbiddenSubtrees.has(sub) && UNREQUESTED_ARCHIVE_EXT_RE.test(entry.name)) {
          violations.push({
            rule: 'UNREQUESTED_ARCHIVE_FILE',
            path: rel,
            detail:
              'Archive bundle inside managed deliverables/topics is forbidden by default to avoid duplicate disk & token waste; deliver clean directories and explore.html instead.',
          });
        }
      }
    });
  }

  // 3. Heavy files (>5MB) and model weight binaries inside `work/topics/`
  walkWorkspaceSubtree(path.join(resolvedCwd, 'work', 'topics'), 'work/topics', (entry, full, rel) => {
    if (entry.isSymbolicLink() || !entry.isFile()) return;
    if (FORBIDDEN_TOPIC_WEIGHT_EXT_RE.test(entry.name)) {
      violations.push({
        rule: 'FORBIDDEN_WEIGHT_IN_TOPICS',
        path: rel,
        detail: `Model weight / binary "${rel}" is forbidden inside work/topics/ (store heavy artifacts under work/experiments/<T>/rXX/artifacts/).`,
      });
    }
    try {
      const st = fs.statSync(full);
      if (st.size > MAX_TOPIC_FILE_BYTES) {
        violations.push({
          rule: 'OVERSIZED_FILE_IN_TOPICS',
          path: rel,
          sizeBytes: st.size,
          detail: `File "${rel}" is ${st.size} bytes (> 5MB limit for work/topics/; move to work/experiments/<T>/rXX/artifacts/).`,
        });
      }
    } catch (err) {
      violations.push({
        rule: 'UNREADABLE_WORKSPACE_FILE',
        path: rel,
        detail: `Failed to stat "${rel}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // 4. Anti-test-split snooping (`splits/test`) across `work/topics/**/methods/` and `work/framework/diagnostics/`
  const checkAntiSnoopingFile = (full, rel, isMethodFile) => {
    if (!CODE_OR_CONFIG_EXT_RE.test(rel)) return;
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || st.size > 2 * 1024 * 1024) return;
      const content = fs.readFileSync(full, 'utf8');
      if (/splits[\\/]+test(?:\b|[.\\/"'`])/i.test(content)) {
        violations.push({
          rule: 'TEST_SPLIT_SNOOPING',
          path: rel,
          detail: `Anti-test-snooping violation: "${rel}" directly references protected test split "splits/test".`,
        });
      }
      if (isMethodFile && /(?:from|import|require)\s*[^\r\n]*framework[\\/.]+diagnostics\b/i.test(content)) {
        violations.push({
          rule: 'DIAGNOSTICS_IMPORT_IN_METHOD',
          path: rel,
          detail: `Anti-snooping violation: method file "${rel}" imports dev-only "framework/diagnostics".`,
        });
      }
    } catch (err) {
      violations.push({
        rule: 'UNREADABLE_WORKSPACE_FILE',
        path: rel,
        detail: `Failed to inspect "${rel}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  const topicsRoot = path.join(resolvedCwd, 'work', 'topics');
  const topicsRootStat = safeLstat(topicsRoot);
  if (topicsRootStat && !topicsRootStat.isSymbolicLink() && topicsRootStat.isDirectory()) {
    for (const tEntry of fs.readdirSync(topicsRoot, { withFileTypes: true })) {
      if (tEntry.isSymbolicLink() || !tEntry.isDirectory()) continue;
      const mDir = path.join(topicsRoot, tEntry.name, 'methods');
      walkWorkspaceSubtree(mDir, `work/topics/${tEntry.name}/methods`, (entry, full, rel) => {
        if (!entry.isSymbolicLink() && entry.isFile()) checkAntiSnoopingFile(full, rel, true);
      });
    }
  }
  const diagDir = path.join(resolvedCwd, 'work', 'framework', 'diagnostics');
  walkWorkspaceSubtree(diagDir, 'work/framework/diagnostics', (entry, full, rel) => {
    if (!entry.isSymbolicLink() && entry.isFile()) checkAntiSnoopingFile(full, rel, false);
  });

  // 5. v1.2 Data-Centric Integrity Checks (`DATA_PROFILE.md`, `canonicalTestCount`, `test_ids_sha256`, `BATCH_STAT_LEAKAGE_DETECTED`)
  walkWorkspaceSubtree(path.join(resolvedCwd, 'work', 'data'), 'work/data', (entry, _full, rel) => {
    if (isInsideMounted(rel)) return;
    if (entry.isSymbolicLink()) {
      pushSymlinkViolation(rel);
    }
  });

  if (parsedProjectObj && parsedProjectObj.mode !== 'fast-track') {
    const dpRel = 'work/data/DATA_PROFILE.md';
    const dpAbs = path.join(resolvedCwd, 'work', 'data', 'DATA_PROFILE.md');
    const dpStat = safeLstat(dpAbs);
    if (!dpStat) {
      violations.push({
        rule: 'MISSING_DATA_PROFILE',
        path: dpRel,
        detail: `Required R0 raw data profile "${dpRel}" is missing (expected non-symlink Markdown <= 80 lines).`,
      });
    } else if (dpStat.isSymbolicLink() || !dpStat.isFile()) {
      pushSymlinkViolation(dpRel);
    } else {
      const dpViolations = inspectSingleHumanMarkdown(dpAbs, dpRel, 80, 8);
      for (const dv of dpViolations) {
        violations.push({ ...dv, path: dpRel });
      }
    }
  }

  let canonicalTestCount = null;
  let canonicalTestIdsSha256 = null;
  const dmAbs = path.join(resolvedCwd, 'work', 'data', 'DATA_MANIFEST.json');
  const dmStat = safeLstat(dmAbs);
  if (dmStat) {
    if (dmStat.isSymbolicLink() || !dmStat.isFile()) {
      pushSymlinkViolation('work/data/DATA_MANIFEST.json');
    } else {
      try {
        const dmObj = JSON.parse(fs.readFileSync(dmAbs, 'utf8'));
        const invCheck = parseDataManifestInvariantsStrict(dmObj);
        if (!invCheck.ok) {
          violations.push({
            rule: 'CORRUPT_DATA_MANIFEST',
            path: 'work/data/DATA_MANIFEST.json',
            detail: invCheck.detail,
          });
        } else {
          canonicalTestCount = invCheck.canonicalTestCount;
          canonicalTestIdsSha256 = invCheck.canonicalTestIdsSha256;
        }
      } catch {
        violations.push({
          rule: 'CORRUPT_DATA_MANIFEST',
          path: 'work/data/DATA_MANIFEST.json',
          detail: 'work/data/DATA_MANIFEST.json contains invalid JSON.',
        });
      }
    }
  }

  walkWorkspaceSubtree(path.join(resolvedCwd, 'work', 'experiments'), 'work/experiments', (entry, full, rel) => {
    if (entry.isSymbolicLink()) {
      pushSymlinkViolation(rel);
      return;
    }
    if (!entry.isFile() || !/^work\/experiments\/[^/]+\/[^/]+\/raw\/.+$/i.test(rel)) return;
    try {
      const st = fs.statSync(full);
      if (st.size > 2 * 1024 * 1024) return;
      const rawText = fs.readFileSync(full, 'utf8');
      let flaggedLeakage = false;
      if (/\bBATCH_STAT_LEAKAGE_DETECTED\b/.test(rawText)) {
        flaggedLeakage = true;
        violations.push({
          rule: 'BATCH_STAT_LEAKAGE_DETECTED',
          path: rel,
          detail: `Batch-level test statistic leakage marker detected in "${rel}".`,
        });
      }
      if (!entry.name.toLowerCase().endsWith('.json')) return;
      let parsedRaw = null;
      try {
        parsedRaw = JSON.parse(rawText);
      } catch {
        if (entry.name === 'metrics.json' && ((canonicalTestCount !== null && canonicalTestCount > 0) || canonicalTestIdsSha256)) {
          violations.push({
            rule: 'CORRUPT_RAW_METRICS',
            path: rel,
            detail: `"${rel}" contains invalid JSON under locked test invariants.`,
          });
        }
        return;
      }
      if (!isPlainObject(parsedRaw)) {
        if (entry.name === 'metrics.json' && ((canonicalTestCount !== null && canonicalTestCount > 0) || canonicalTestIdsSha256)) {
          violations.push({
            rule: 'CORRUPT_RAW_METRICS',
            path: rel,
            detail: `"${rel}" root must be a JSON object.`,
          });
        }
        return;
      }

      if (!flaggedLeakage && hasBatchLeakageMarker(parsedRaw)) {
        violations.push({
          rule: 'BATCH_STAT_LEAKAGE_DETECTED',
          path: rel,
          detail: `Batch-level test statistic leakage flag detected in "${rel}".`,
        });
      }
      if (
        !flaggedLeakage &&
        Array.isArray(parsedRaw.branches) &&
        parsedRaw.branches.some((b) => isPlainObject(b) && (hasBatchLeakageMarker(b) || hasBatchLeakageMarker(b.metrics)))
      ) {
        violations.push({
          rule: 'BATCH_STAT_LEAKAGE_DETECTED',
          path: rel,
          detail: `Batch-level test statistic leakage flag detected inside branch summary "${rel}".`,
        });
      }
      if (hasForbiddenEnvelopeFlag(parsedRaw)) {
        violations.push({
          rule: 'POST_HOC_ENVELOPE_FORBIDDEN',
          path: rel,
          detail: `Post-hoc per-sample oracle envelope flag detected in "${rel}".`,
        });
      }
      if (entry.name === 'branches-summary.json' && Array.isArray(parsedRaw.branches) && !/^work\/experiments\/baselines\//i.test(rel)) {
        for (const bEntry of parsedRaw.branches) {
          if (!isPlainObject(bEntry) || !isPlainObject(bEntry.metrics)) continue;
          if (canonicalTestCount !== null && canonicalTestCount > 0) {
            const bN = extractRawNTest(bEntry.metrics);
            if (bN !== undefined && bN !== null && (typeof bN !== 'number' || !Number.isSafeInteger(bN) || bN !== canonicalTestCount)) {
              violations.push({
                rule: 'TEST_SAMPLE_COUNT_MISMATCH',
                path: rel,
                detail: `"${rel}" branch "${bEntry.branchId || bEntry.branch}" reports mismatched n_test=${JSON.stringify(bN)} !== canonicalTestCount=${canonicalTestCount}.`,
              });
            }
          }
          if (canonicalTestIdsSha256) {
            const bSha = extractRawTestSha(bEntry.metrics);
            if (
              bSha !== undefined &&
              bSha !== null &&
              (typeof bSha !== 'string' || !bSha.trim() || normalizeSha256Token(bSha) !== normalizeSha256Token(canonicalTestIdsSha256))
            ) {
              violations.push({
                rule: 'TEST_IDS_TAMPERED',
                path: rel,
                detail: `"${rel}" branch "${bEntry.branchId || bEntry.branch}" reports mismatched test_ids_sha256.`,
              });
            }
          }
        }
      }

      if (entry.name === 'metrics.json' && !/^work\/experiments\/baselines\//i.test(rel)) {
        if (canonicalTestCount !== null && canonicalTestCount > 0) {
          const obsN = extractRawNTest(parsedRaw);
          if (obsN !== undefined && obsN !== null) {
            if (typeof obsN !== 'number' || !Number.isSafeInteger(obsN) || obsN !== canonicalTestCount) {
              violations.push({
                rule: 'TEST_SAMPLE_COUNT_MISMATCH',
                path: rel,
                detail: `"${rel}" reports invalid or mismatched n_test=${JSON.stringify(obsN)}, expected integer canonicalTestCount=${canonicalTestCount} (dropping test samples or non-integer coercion is forbidden).`,
              });
            }
          } else if (Boolean(strict)) {
            violations.push({
              rule: 'TEST_SAMPLE_COUNT_MISMATCH',
              path: rel,
              detail: `"${rel}" omits required n_test under --strict when canonicalTestCount=${canonicalTestCount}.`,
            });
          }
        }
        if (canonicalTestIdsSha256) {
          const obsSha = extractRawTestSha(parsedRaw);
          if (obsSha !== undefined && obsSha !== null) {
            if (
              typeof obsSha !== 'string' ||
              !obsSha.trim() ||
              normalizeSha256Token(obsSha) !== normalizeSha256Token(canonicalTestIdsSha256)
            ) {
              violations.push({
                rule: 'TEST_IDS_TAMPERED',
                path: rel,
                detail: `"${rel}" test_ids_sha256 (${JSON.stringify(obsSha)}) does not match locked canonicalTestIdsSha256 ("${canonicalTestIdsSha256}").`,
              });
            }
          } else if (Boolean(strict)) {
            violations.push({
              rule: 'TEST_IDS_TAMPERED',
              path: rel,
              detail: `"${rel}" omits required test_ids_sha256 under --strict when canonicalTestIdsSha256 is locked.`,
            });
          }
        }
      }
    } catch {
      /* ignore unreadable transient file */
    }
  });

  // 6. v1.3/v1.4 Sealed-Round Cleanroom & Unfair-Gain Checks (`UNPRUNED_BRANCH_DIR`, `UNPRUNED_HEAVY_ARTIFACT`, `OVERSIZED_OR_BINARY_RAW_FILE`, `UNFAIR_GAIN_REJECTED`)
  const seenViolationKeys = new Set(violations.map((v) => `${v.rule}::${v.path || v.file || ''}`));
  for (const cv of checkRoundCleanroomViolations(resolvedCwd)) {
    const vk = `${cv.rule}::${cv.path || cv.file || ''}`;
    if (!seenViolationKeys.has(vk)) {
      seenViolationKeys.add(vk);
      violations.push(cv);
    }
  }
  for (const fv of lintWorkspaceFigures(resolvedCwd, { strict: Boolean(strict) })) {
    const vk = `${fv.rule}::${fv.path || ''}`;
    if (!seenViolationKeys.has(vk)) { seenViolationKeys.add(vk); violations.push(fv); }
  }
  for (const hv of lintWorkspaceHeroOverviews(resolvedCwd, { strict: Boolean(strict) })) {
    const vk = `${hv.rule}::${hv.path || ''}`;
    if (!seenViolationKeys.has(vk)) { seenViolationKeys.add(vk); violations.push(hv); }
  }
  for (const tv of lintWorkspaceTheory(resolvedCwd, { strict: Boolean(strict) })) {
    const vk = `${tv.rule}::${tv.path || ''}`;
    if (!seenViolationKeys.has(vk)) { seenViolationKeys.add(vk); violations.push(tv); }
  }
  if (parsedProjectObj) {
    for (const cv of scanCanonicalWorkspaceViolations(resolvedCwd, {
      slug,
      project: parsedProjectObj,
      includeDocZoneScripts: Boolean(strict),
    })) {
      const vk = `${cv.rule}::${cv.path || ''}`;
      if (!seenViolationKeys.has(vk)) { seenViolationKeys.add(vk); violations.push(cv); }
    }
  }

  return {
    ok: violations.length === 0,
    checkedDir: resolvedCwd,
    violationCount: violations.length,
    violations,
  };
}

export function readOrEnsureProjectAndPortfolio(resolvedCwd, fallbackTopic = 'T1') {
  const projPath = projectFilePath(resolvedCwd);
  const portPath = portfolioFilePath(resolvedCwd);
  if (!safeLstat(projPath) || !safeLstat(portPath)) {
    initProjectWorkspace({ cwd: resolvedCwd, topic: fallbackTopic });
  }
  const project = readProjectManifestStrict(projPath, pluginSlug());
  const portfolio = readJsonPlainOrThrow(portPath, 'PORTFOLIO_MEMORY', 'portfolio.json');
  if (portfolio.topics !== undefined && !Array.isArray(portfolio.topics)) {
    throw makeError('CORRUPT_PORTFOLIO_MEMORY', `portfolio.json ("${portPath}") "topics" must be an array.`);
  }
  if (portfolio.globalDeadEndBlacklist !== undefined && !Array.isArray(portfolio.globalDeadEndBlacklist)) {
    throw makeError('CORRUPT_PORTFOLIO_MEMORY', `portfolio.json ("${portPath}") "globalDeadEndBlacklist" must be an array.`);
  }
  return { project, portfolio, projPath, portPath };
}

export function ensureTopicRegistered({
  cwd = process.cwd(), topic, title = '', sharedHarness = 'default', bottleneckTarget = '',
  thinkingMode, userSeed = '', archGeneration = '', paradigmFamily = '', originTrack = '', maxOptRoundsPerTopic,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const topicId = validateTopicId(topic);
  const { project, portfolio, portPath } = readOrEnsureProjectAndPortfolio(resolvedCwd, topicId);
  const cleanTitle = String(title || `Topic ${topicId}`).replace(/\r?\n+/g, ' ').trim();
  const cleanHarness = String(sharedHarness || 'default').trim() || 'default';
  const cleanBottleneck = String(bottleneckTarget || '').replace(/\r?\n+/g, ' ').trim();
  const cleanSeed = String(userSeed ?? '').replace(/\r?\n+/g, ' ').trim();
  const roundsPerTopic = Number(portfolio.roundsPerTopic || project.roundsPerTopic || 10);
  const effMaxOpt = maxOptRoundsPerTopic !== undefined && maxOptRoundsPerTopic !== null && maxOptRoundsPerTopic !== ''
    ? Math.max(1, Math.floor(requireNonNegativeFinite(maxOptRoundsPerTopic, 'maxOptRoundsPerTopic')))
    : portfolio.maxOptRoundsPerTopic ?? project.maxOptRoundsPerTopic;
  const topics = Array.isArray(portfolio.topics) ? portfolio.topics : [];
  const existingIdx = topics.findIndex((t) => t.topicId === topicId);
  const rawGen = String(archGeneration || (existingIdx >= 0 ? topics[existingIdx].archGeneration : '') || portfolio.activeArchGeneration || 'G1').trim().toUpperCase();
  const cleanGen = /^G\d+$/.test(rawGen) ? rawGen : 'G1';
  const cleanFamily = normalizeParadigmFamilySlug(
    paradigmFamily || (existingIdx >= 0 ? topics[existingIdx].paradigmFamily : '') || (cleanHarness !== 'default' ? cleanHarness : 'default-shared-harness')
  );
  const exhaustedList = (Array.isArray(portfolio.exhaustedParadigms) ? portfolio.exhaustedParadigms : [])
    .map((e) => normalizeParadigmFamilySlug(isPlainObject(e) ? e.paradigmFamily || e.family : e, ''))
    .filter(Boolean);
  if (existingIdx < 0 && exhaustedList.includes(cleanFamily)) {
    throw makeError(
      'PARADIGM_STILL_TRAPPED_IN_EXHAUSTED_FAMILY',
      `Cannot register topic "${topicId}" under exhausted architecture family "${cleanFamily}". Specify a new "--paradigm-family" and "--arch-generation" (e.g. G2).`
    );
  }
  const cleanOrigin = String(originTrack || (existingIdx >= 0 ? topics[existingIdx].originTrack : '') || (cleanGen === 'G1' ? 'initial' : 'paradigm_escape')).trim();
  const inheritedMode = (existingIdx >= 0 && topics[existingIdx].thinkingMode) || project.thinkingMode || portfolio.thinkingMode || 'standard';
  const normThinkingMode = normalizeThinkingMode(thinkingMode, inheritedMode);
  const initialStatus = !portfolio.activeTopic || portfolio.activeTopic === topicId ? 'ACTIVE' : 'QUEUED';
  if (existingIdx >= 0) {
    topics[existingIdx] = {
      ...topics[existingIdx], title: cleanTitle || topics[existingIdx].title, thinkingMode: normThinkingMode,
      sharedHarness: cleanHarness, archGeneration: cleanGen, paradigmFamily: cleanFamily, originTrack: cleanOrigin, bottleneckTarget: cleanBottleneck,
      ...(effMaxOpt !== undefined ? { maxOptRoundsPerTopic: effMaxOpt } : {}),
    };
  } else {
    topics.push({
      topicId, title: cleanTitle, status: initialStatus, thinkingMode: normThinkingMode, sharedHarness: cleanHarness,
      archGeneration: cleanGen, paradigmFamily: cleanFamily, originTrack: cleanOrigin, bottleneckTarget: cleanBottleneck,
      ...(effMaxOpt !== undefined ? { maxOptRoundsPerTopic: effMaxOpt } : {}), completedRounds: 0, verdict: null,
    });
  }
  const gens = Array.isArray(portfolio.archGenerations) ? [...portfolio.archGenerations] : [];
  const gIdx = gens.findIndex((g) => isPlainObject(g) && String(g.generationId || '').toUpperCase() === cleanGen);
  if (gIdx >= 0) {
    const tList = Array.isArray(gens[gIdx].topicIds) ? [...gens[gIdx].topicIds] : [];
    if (!tList.includes(topicId)) tList.push(topicId);
    gens[gIdx] = { ...gens[gIdx], topicIds: tList };
  } else {
    gens.push({ generationId: cleanGen, paradigmFamily: cleanFamily, originTrack: cleanOrigin, topicIds: [topicId], createdAt: new Date().toISOString() });
  }
  portfolio.archGenerations = gens;
  portfolio.activeArchGeneration = cleanGen;
  if (!portfolio.activeTopic) portfolio.activeTopic = topicId;
  portfolio.topics = topics;
  portfolio.updatedAt = new Date().toISOString();
  atomicWriteJson(portPath, portfolio);
  createInitialTopicMemoryFiles({
    resolvedCwd, topicId, title: cleanTitle, roundsPerTopic, ...(effMaxOpt !== undefined ? { maxOptRoundsPerTopic: effMaxOpt } : {}),
    archGeneration: cleanGen, paradigmFamily: cleanFamily, originTrack: cleanOrigin,
    mode: project.mode || 'greenfield', thinkingMode: normThinkingMode, userSeed: cleanSeed, force: false,
  });
  if (initialStatus === 'QUEUED' || thinkingMode !== undefined || cleanSeed || archGeneration || paradigmFamily || originTrack) {
    const bbFile = blackboardFilePath(resolvedCwd, topicId);
    const bb = readJsonPlainOrThrow(bbFile, 'BLACKBOARD_JSON', 'blackboard.json');
    let dirty = false;
    if (initialStatus === 'QUEUED' && bb.completedRounds === 0 && bb.status === 'ACTIVE' && portfolio.activeTopic !== topicId) { bb.status = 'QUEUED'; dirty = true; }
    if (bb.thinkingMode !== normThinkingMode) { bb.thinkingMode = normThinkingMode; dirty = true; }
    if (cleanSeed && bb.userSeed !== cleanSeed) { bb.userSeed = cleanSeed; dirty = true; }
    if (bb.archGeneration !== cleanGen) { bb.archGeneration = cleanGen; dirty = true; }
    if (bb.paradigmFamily !== cleanFamily) { bb.paradigmFamily = cleanFamily; dirty = true; }
    if (bb.originTrack !== cleanOrigin) { bb.originTrack = cleanOrigin; dirty = true; }
    if (effMaxOpt !== undefined && bb.maxOptRoundsPerTopic !== effMaxOpt) { bb.maxOptRoundsPerTopic = effMaxOpt; dirty = true; }
    if (dirty) atomicWriteJson(bbFile, bb);
  }
  const out = attachLivePortalMeta(
    { ok: true, topicId, status: existingIdx >= 0 ? topics[existingIdx].status : initialStatus, thinkingMode: normThinkingMode, ...(cleanSeed ? { userSeed: cleanSeed } : {}), sharedHarness: cleanHarness, archGeneration: cleanGen, paradigmFamily: cleanFamily, originTrack: cleanOrigin, bottleneckTarget: cleanBottleneck, portfolio },
    resolvedCwd, topicId
  );
  const slug = pluginSlug();
  commitCliAcceptedPathsSafe(
    resolvedCwd, slug,
    [portPath, `work/topics/${topicId}/TOPIC.md`, baselinesFilePath(resolvedCwd, topicId), roundsFilePath(resolvedCwd, topicId), blackboardFilePath(resolvedCwd, topicId), `.${slug}/portal/index.html`, `.${slug}/portal/topics/${topicId}/explore.html`],
    [`work/topics/${topicId}/rounds`, `work/topics/${topicId}/methods`, `work/experiments/${topicId}`]
  );
  return out;
}

export function checkNoveltyAudit({ cwd = process.cwd(), topic, stage = 'init', file, status = 'CLEAR' } = {}) {
  const resolvedCwd = path.resolve(cwd);
  const slug = pluginSlug();
  const { project, portfolio } = readOrEnsureProjectAndPortfolio(resolvedCwd, topic || 'T1');
  if (isUserDecisionPending(project)) assertUserGovernanceClear(resolvedCwd, slug);
  const topicId = validateTopicId(topic || portfolio.activeTopic || project.activeTopic || 'T1');
  const normStage = String(stage || 'init').trim().toLowerCase();
  if (!VALID_NOVELTY_STAGES.has(normStage)) throw makeError('INVALID_NOVELTY_STAGE', `--stage must be init, method, or final (got "${stage}").`);
  const normStatus = String(status || 'CLEAR').trim().toUpperCase();
  if (!VALID_NOVELTY_STATUSES.has(normStatus)) throw makeError('INVALID_NOVELTY_STATUS', `--status must be CLEAR, OVERLAP_ADDED_BASELINE, or COLLISION_SWITCH (got "${status}").`);
  const targetRel = file ? String(file).trim() : `work/literature/novelty-${topicId}.md`;
  const safeFile = resolveInsideWorkspace(resolvedCwd, targetRel, 'novelty file');
  const errors = [];
  if (!fs.existsSync(safeFile.absPath)) {
    return { ok: false, code: 'NOVELTY_FILE_MISSING', topicId, stage: normStage, status: normStatus, file: safeFile.relPosix, errors: [`Novelty synthesis file "${safeFile.relPosix}" does not exist on disk.`] };
  }

  let content = '';
  try {
    const lst = fs.lstatSync(safeFile.absPath);
    if (lst.isSymbolicLink() || !lst.isFile() || lst.size === 0) {
      errors.push(`Novelty file "${safeFile.relPosix}" is empty or a symbolic link.`);
    } else {
      content = fs.readFileSync(safeFile.absPath, 'utf8');
    }
  } catch {
    errors.push(`Unable to read novelty file "${safeFile.relPosix}".`);
  }

  if (content.trim().length < 80) {
    errors.push(`Novelty file "${safeFile.relPosix}" is too short (${content.trim().length} chars) — rubber-stamp stubs are rejected.`);
  }

  // 1. De-jargoned 4-Element Structural Decomposition check
  const missingElements = [];
  if (!/(?:输入统计|统计量|输入特征|观测信号|观测输入|input\s*stat|input\s*signal|input\s*dist|workload\s*stat|feature\s*stat)/i.test(content)) {
    missingElements.push('input-statistic (输入统计量)');
  }
  if (!/(?:原语|数据结构|数学操作|算子|计算原语|primitive|operator|data\s*structure|sketch|queue|hash|tree|matrix|kernel)/i.test(content)) {
    missingElements.push('primitive (底层原语)');
  }
  if (!/(?:位点|作用位置|挂载层|切入层|干预位置|intervention\s*site|hook\s*point|\bsite\b|\blayer\b)/i.test(content)) {
    missingElements.push('site (具体作用位点)');
  }
  if (!/(?:退化|失效边界|边界条件|极端情况|极端场景|degenerat|boundary|failure\s*mode|worst[-\s]*case|edge\s*case)/i.test(content)) {
    missingElements.push('degeneration-boundary (退化边界)');
  }
  if (missingElements.length > 0) {
    errors.push(`Missing de-jargoned 4-element decomposition fields: ${missingElements.join(', ')}.`);
  }

  // 2. Multi-channel search record including forward Citing-Graph filtering
  const hasCitingGraph =
    /(?:施引|正向引用|引用图谱|被引文献|citing\s*papers?|citation\s*graph|forward\s*cit|cited\s*by)/i.test(content);
  const channelHits = [
    /(?:标准术语|领域术语|domain\s*term|channel\s*1|通道\s*[1一①])/i,
    /(?:原语检索|数学原语|primitive\s*search|channel\s*2|通道\s*[2二②])/i,
    /(?:教材|经典理论|textbook|classic|channel\s*3|通道\s*[3三③])/i,
    /(?:arxiv|openreview|github|近半年|preprint|channel\s*4|通道\s*[4四④])/i,
    hasCitingGraph ? /.+/ : /$^/,
  ].filter((re) => re.test(content)).length;

  if (!hasCitingGraph || channelHits < 2) {
    errors.push(
      'Missing multi-channel retrieval logs or mandatory SOTA forward citing-papers graph filtering (施引图谱过滤).'
    );
  }

  // 3. Concrete literature citation identifier (`arXiv`, `DOI`, `http(s)`, or `Venue 20XX`)
  const hasRealCitation =
    /\barxiv\s*[:/]\s*\d{4}\.\d{4,5}/i.test(content) ||
    /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i.test(content) ||
    /https?:\/\/[a-z0-9.-]+\.[a-z]{2,}\/[^\s)]+/i.test(content) ||
    /\b(?:OSDI|SOSP|NSDI|SIGMOD|VLDB|FAST|EuroSys|ASPLOS|ISCA|MICRO|PLDI|POPL|OOPSLA|ICSE|FSE|ASE|CCS|USENIX|NDSS|NeurIPS|ICML|ICLR|CVPR|ACL|EMNLP|KDD|AAAI|STOC|FOCS|SODA|CHI|UIST)[\s'’-]*20\d{2}\b/i.test(
      content
    );
  const hasPlaceholderCitation = /\barxiv\s*:\s*x{4}\.x{4,5}\b/i.test(content);
  if (!hasRealCitation || hasPlaceholderCitation) {
    errors.push(
      'Missing concrete literature identifiers (must cite verifiable arXiv IDs, DOIs, URLs, or Conference+Year records).'
    );
  }

  if (errors.length > 0) {
    return {
      ok: false,
      code: 'NOVELTY_RUBBER_STAMP_REJECTED',
      topicId,
      stage: normStage,
      status: normStatus,
      file: safeFile.relPosix,
      errors,
    };
  }

  const bbPath = blackboardFilePath(resolvedCwd, topicId);
  if (!fs.existsSync(bbPath)) {
    ensureTopicRegistered({ cwd: resolvedCwd, topic: topicId });
  }
  const bb = readJsonPlainOrThrow(bbPath, 'BLACKBOARD_JSON', 'blackboard.json');
  const now = new Date().toISOString();
  const prevNov = isPlainObject(bb.noveltyStatus) ? bb.noveltyStatus : {};
  bb.noveltyStatus = {
    init: normStage === 'init' ? normStatus : prevNov.init ?? null,
    method: normStage === 'method' ? normStatus : prevNov.method ?? null,
    final: normStage === 'final' ? normStatus : prevNov.final ?? null,
    latest: normStatus,
    latestStage: normStage,
    file: safeFile.relPosix,
    updatedAt: now,
  };
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  let decRes = null;
  if (normStatus === 'COLLISION_SWITCH' || normStatus === 'OVERLAP_ADDED_BASELINE') {
    if (!consumeApprovedDecisionToken({ cwd: resolvedCwd, kind: 'NOVELTY_COLLISION', topicId, slug })) {
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'NOVELTY_COLLISION',
        topicId,
        title:
          normStatus === 'COLLISION_SWITCH'
            ? `文献查重检出路线撞车 (${topicId})`
            : `文献查重检出局部重叠需增补基线 (${topicId})`,
        originalPlan: `按课题 ${topicId} 原定核心切口与基线清单推进`,
        empiricalFinding:
          normStatus === 'COLLISION_SWITCH'
            ? '多通道查重与施引图谱检出核心思路已被近期论文覆盖，需调整切口或切换备选题'
            : '检出高相关近期开源工作存在局部机制重叠，需增补为新对比基线并明确差异',
        evidenceRefs: [safeFile.relPosix],
        allowDuringKickoff: true,
      });
    }
  }

  return {
    ok: true,
    topicId,
    stage: normStage,
    status: normStatus,
    file: safeFile.relPosix,
    noveltyStatus: bb.noveltyStatus,
    ...(decRes
      ? {
          decisionId: decRes.decisionId,
          decisionStatus: decRes.status,
          userDecisionRequired: Boolean(decRes.userDecisionRequired),
          pendingUserDecision: decRes.pendingUserDecision || null,
          briefPath: DECISION_BRIEF_REL_PATH,
        }
      : {}),
  };
}

function isForbiddenPaperKitHeadingTitle(rawTitle) {
  let s = String(rawTitle || '')
    .replace(/\s+#+\s*$/, '')
    .replace(/[*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return false;
  s = s
    .replace(
      /^(?:(?:part|section|chapter|sec\.?|第)\s*[0-9一二三四五六七八九十百IVXLCDM]+(?:\.[0-9]+)*\s*[章节部分篇.、:：)—–-]*\s*|(?:[([（【]?\s*[0-9IVXLCDM]+(?:\.[0-9]+)*\s*[)\]）】.、:：)—–-]+)\s*)/i,
      ''
    )
    .trim();
  if (!s) return false;

  if (
    /^(?:abstract|introduction|background\s+and\s+motivation|related\s+works?|literature\s+reviews?|prior\s+works?)(?:\s*$|(?:\s*(?:and|&|\+|\/|:|—|--|-|\(|\[|，|：))|\s+(?:motivation|background|overview|survey|summary|preliminaries)\b)/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^(?:摘要|引言|绪论|研究背景|相关工作|文献综述|国内外研究现状)(?:\s*$|(?:与|和|及|综述|概述|回顾|背景|[（([/|:：—–-]))/i.test(s)) {
    return true;
  }
  return false;
}

function inspectPaperKitDraftStructure(absPath, relPosix) {
  const issues = [];
  const raw = fs.readFileSync(absPath, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const nonFenceLines = [];

  let inFence = false;
  let fenceChar = '';
  let openFenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;
    const fenceInfo = parseCommonMarkFenceLine(lineText);
    if (!inFence && fenceInfo && fenceInfo.canOpen) {
      inFence = true;
      fenceChar = fenceInfo.ch;
      openFenceLen = fenceInfo.len;
      continue;
    }
    if (inFence && fenceInfo && fenceInfo.ch === fenceChar && fenceInfo.len >= openFenceLen && fenceInfo.canClose) {
      inFence = false;
      fenceChar = '';
      openFenceLen = 0;
      continue;
    }
    if (inFence) continue;

    nonFenceLines.push({ lineNo, text: lineText });

    // 1. ATX headings (`#` .. `######`)
    const atxMatch = /^\s{0,3}#{1,6}(?:\s+|$)(.*)$/.exec(lineText);
    if (atxMatch && isForbiddenPaperKitHeadingTitle(atxMatch[1])) {
      issues.push({
        file: relPosix,
        rule: 'FORBIDDEN_PAPER_KIT_SECTION',
        line: lineNo,
        heading: lineText.trim(),
        detail: `"${relPosix}:${lineNo}" contains forbidden standalone boilerplate section "${lineText.trim()}" (paper-kit draft must omit Introduction / Related Work / Abstract and write ONLY Method + Experiments & Conclusion).`,
      });
      continue;
    }

    // 2. Setext underlined headings (`Heading\n===` or `Heading\n---`)
    if (/^\s{0,3}(?:={3,}|-{3,})\s*$/.test(lineText) && nonFenceLines.length >= 2) {
      const prev = nonFenceLines[nonFenceLines.length - 2];
      if (prev.lineNo === lineNo - 1 && prev.text.trim() && !/^\s{0,3}(?:[-*+]\s|>\s|\|)/.test(prev.text)) {
        if (isForbiddenPaperKitHeadingTitle(prev.text)) {
          issues.push({
            file: relPosix,
            rule: 'FORBIDDEN_PAPER_KIT_SECTION',
            line: prev.lineNo,
            heading: prev.text.trim(),
            detail: `"${relPosix}:${prev.lineNo}" contains forbidden standalone Setext boilerplate section "${prev.text.trim()}" (paper-kit draft must omit Introduction / Related Work / Abstract and write ONLY Method + Experiments & Conclusion).`,
          });
        }
      }
    }
  }

  const prose = nonFenceLines.map((x) => x.text).join('\n');
  const hasMethodHeading = /^\s{0,3}#{1,6}\s+.*(?:方法|Method|Methodology|Proposed|Approach|形式化|核心机制|假说)/im.test(prose);
  const hasExperimentsHeading = /^\s{0,3}#{1,6}\s+.*(?:实验|Experiment|Evaluation|Empirical|结果分析|实证|Results)/im.test(prose);
  const hasConclusionAnchor = /(?:结论|Conclusion|Takeaways?)/i.test(prose);

  if (!hasMethodHeading || !hasExperimentsHeading || !hasConclusionAnchor) {
    const missingParts = [];
    if (!hasMethodHeading) missingParts.push('Method (方法描述)');
    if (!hasExperimentsHeading) missingParts.push('Experiments (实验与结果分析)');
    if (!hasConclusionAnchor) missingParts.push('Conclusion (核心结论)');
    issues.push({
      file: relPosix,
      rule: 'MISSING_DRAFT_REQUIRED_SECTION',
      line: 1,
      detail: `"${relPosix}" is missing required core sections: ${missingParts.join(', ')}.`,
    });
  }

  const missingPillars = [];
  if (!/(?:支撑依据|实证依据|证据支撑|Supporting\s+Evidence|\bEvidence\b)/i.test(prose)) {
    missingPillars.push('支撑依据 (Evidence)');
  }
  if (!/(?:适用条件|成立边界|适用边界|有效性边界|Applicable\s+Conditions|Validity\s+Threats)/i.test(prose)) {
    missingPillars.push('适用条件 (Applicable Conditions)');
  }
  if (!/(?:未决问题|开放问题|后续验证|Open\s+Questions|Open\s+Problems)/i.test(prose)) {
    missingPillars.push('未决问题 (Open Questions)');
  }
  if (missingPillars.length > 0) {
    issues.push({
      file: relPosix,
      rule: 'MISSING_CONCLUSION_PILLARS',
      line: 1,
      detail: `"${relPosix}" conclusion is missing mandatory 3-pillar elements: ${missingPillars.join(', ')}.`,
    });
  }

  return issues;
}

export function initHumanDocs({
  cwd = process.cwd(),
  topic = '',
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  fs.mkdirSync(resolvedCwd, { recursive: true });

  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  const project = projState.project || null;
  const effectiveMode = project?.mode || 'greenfield';
  const csDomain = project?.csDomain || 'general-cs';
  const mountedReadOnlyPaths = Array.isArray(project?.mountedReadOnlyPaths) ? project.mountedReadOnlyPaths : [];
  const roundsPerTopic = Number(project?.roundsPerTopic || 10);

  const createdFiles = [];
  const existingFiles = [];

  if (effectiveMode !== 'fast-track') {
    const dpRel = 'work/data/DATA_PROFILE.md';
    const dpAbs = path.join(resolvedCwd, 'work', 'data', 'DATA_PROFILE.md');
    const dpStat = safeLstat(dpAbs);
    if (dpStat) {
      if (dpStat.isSymbolicLink() || !dpStat.isFile()) {
        throw makeError('SYMLINK_FORBIDDEN_IN_DOCS', `Human report "${dpRel}" cannot be a symbolic link or non-file.`);
      }
      existingFiles.push(dpRel);
    } else {
      fs.mkdirSync(path.dirname(dpAbs), { recursive: true });
      fs.writeFileSync(
        dpAbs,
        renderInitialDataProfileMd({ mode: effectiveMode, csDomain, mountedReadOnlyPaths }),
        'utf8'
      );
      createdFiles.push(dpRel);
    }
  }

  const targetTopics = [];
  if (topic && String(topic).trim()) {
    targetTopics.push(validateTopicId(topic));
  } else if (project?.activeTopic) {
    targetTopics.push(validateTopicId(project.activeTopic));
  }

  for (const tId of targetTopics) {
    const relTopicMd = `work/topics/${tId}/TOPIC.md`;
    const absTopicMd = path.join(resolvedCwd, 'work', 'topics', tId, 'TOPIC.md');
    const tStat = safeLstat(absTopicMd);
    if (tStat) {
      if (tStat.isSymbolicLink() || !tStat.isFile()) {
        throw makeError('SYMLINK_FORBIDDEN_IN_DOCS', `Human report "${relTopicMd}" cannot be a symbolic link or non-file.`);
      }
      existingFiles.push(relTopicMd);
    } else {
      fs.mkdirSync(path.join(resolvedCwd, 'work', 'topics', tId, 'rounds'), { recursive: true });
      fs.writeFileSync(
        absTopicMd,
        renderInitialTopicMd({ topicId: tId, title: `Topic ${tId}`, roundsPerTopic }),
        'utf8'
      );
      createdFiles.push(relTopicMd);
    }
  }

  commitCliAcceptedPathsSafe(
    resolvedCwd,
    slug,
    [
      'work/PORTFOLIO.md',
      ...createdFiles,
      ...existingFiles,
      ...targetTopics.map((tId) => `work/topics/${tId}/TOPIC.md`),
    ],
    targetTopics.map((tId) => `work/topics/${tId}/rounds`)
  );

  return {
    ok: true,
    mode: effectiveMode,
    createdFiles,
    existingFiles,
  };
}

export function checkHumanDocs({
  cwd = process.cwd(),
  topic = '',
  requireTopicDoc = true,
  checkDeliverables = true,
  requirePaperKit = false,
  requirePaperDraft = false,
  requireDataProfile = false,
  requireRetroReport = false,
  targetFile = '',
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const violations = [];
  const checkedFiles = [];
  const pushDocSymlink = (relPosix) => {
    if (violations.some((v) => v.file === relPosix && v.rule === 'SYMLINK_FORBIDDEN_IN_DOCS')) {
      return;
    }
    violations.push({
      file: relPosix,
      rule: 'SYMLINK_FORBIDDEN_IN_DOCS',
      line: 1,
      detail: `Human report path "${relPosix}" cannot be a symbolic link or directory junction.`,
    });
  };

  const workStat = safeLstat(path.join(resolvedCwd, 'work'));
  if (workStat && workStat.isSymbolicLink()) {
    pushDocSymlink('work');
    return { ok: false, checkedFiles, violationCount: violations.length, violations };
  }

  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    violations.push({
      file: `.${slug}/project.json`,
      rule: 'CORRUPT_PROJECT_JSON',
      line: 1,
      detail: projState.reason,
    });
  }
  const isFastTrack = projState.exists && !projState.corrupt && projState.project?.mode === 'fast-track';

  // v1.2 `work/data/DATA_PROFILE.md` <=80-line, <=8-line code block, zero-jargon & anti-symlink check
  if (!isFastTrack || Boolean(requireDataProfile)) {
    const dataDirStat = safeLstat(path.join(resolvedCwd, 'work', 'data'));
    if (dataDirStat && dataDirStat.isSymbolicLink()) {
      pushDocSymlink('work/data');
    } else {
      const dpRel = 'work/data/DATA_PROFILE.md';
      const dpAbs = path.join(resolvedCwd, 'work', 'data', 'DATA_PROFILE.md');
      const dpStat = safeLstat(dpAbs);
      if (dpStat) {
        if (dpStat.isSymbolicLink()) {
          pushDocSymlink(dpRel);
        } else if (dpStat.isFile()) {
          checkedFiles.push(dpRel);
          violations.push(...inspectSingleHumanMarkdown(dpAbs, dpRel, 80, 8));
        }
      } else if (Boolean(requireDataProfile)) {
        violations.push({
          file: dpRel,
          rule: 'MISSING_DATA_PROFILE',
          line: 1,
          detail: `Required human data profile "${dpRel}" was not found on disk.`,
        });
      }
    }
  }

  const portfolioMd = path.join(resolvedCwd, 'work', 'PORTFOLIO.md');
  const portStat = safeLstat(portfolioMd);
  if (portStat) {
    if (portStat.isSymbolicLink()) {
      pushDocSymlink('work/PORTFOLIO.md');
    } else if (portStat.isFile()) {
      checkedFiles.push('work/PORTFOLIO.md');
      violations.push(...inspectSingleHumanMarkdown(portfolioMd, 'work/PORTFOLIO.md', 80, 8));
    }
  }

  let canonicalDocRoot = resolvedCwd;
  try {
    canonicalDocRoot = resolveCanonicalProjectRoot(resolvedCwd, slug);
  } catch {
    canonicalDocRoot = resolvedCwd;
  }
  const localBriefMd = path.join(resolvedCwd, 'work', 'plan', 'DECISION_BRIEF.md');
  const mainBriefMd = path.join(canonicalDocRoot, 'work', 'plan', 'DECISION_BRIEF.md');
  const localBriefStat = safeLstat(localBriefMd);
  const decisionBriefMd = localBriefStat ? localBriefMd : mainBriefMd;
  const decisionBriefStat = localBriefStat || (canonicalDocRoot !== resolvedCwd ? safeLstat(mainBriefMd) : null);
  if (decisionBriefStat) {
    if (decisionBriefStat.isSymbolicLink()) {
      pushDocSymlink(DECISION_BRIEF_REL_PATH);
    } else if (decisionBriefStat.isFile()) {
      checkedFiles.push(DECISION_BRIEF_REL_PATH);
      violations.push(
        ...inspectSingleHumanMarkdown(
          decisionBriefMd,
          DECISION_BRIEF_REL_PATH,
          DECISION_BRIEF_MAX_LINES,
          DECISION_BRIEF_MAX_CODE_LINES
        )
      );
    }
  }

  const normTargetFile = String(targetFile || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '');
  const mustHaveRetroReport = Boolean(requireRetroReport) || normTargetFile === RETRO_REPORT_REL_PATH;
  const localRetroMd = path.join(resolvedCwd, 'work', 'plan', 'RETRO_REPORT.md');
  const mainRetroMd = path.join(canonicalDocRoot, 'work', 'plan', 'RETRO_REPORT.md');
  const localRetroStat = safeLstat(localRetroMd);
  const retroReportMd = localRetroStat ? localRetroMd : mainRetroMd;
  const retroReportStat = localRetroStat || (canonicalDocRoot !== resolvedCwd ? safeLstat(mainRetroMd) : null);
  if (retroReportStat) {
    if (retroReportStat.isSymbolicLink()) {
      pushDocSymlink(RETRO_REPORT_REL_PATH);
    } else if (retroReportStat.isFile()) {
      checkedFiles.push(RETRO_REPORT_REL_PATH);
      violations.push(
        ...inspectSingleHumanMarkdown(
          retroReportMd,
          RETRO_REPORT_REL_PATH,
          RETRO_REPORT_MAX_LINES,
          RETRO_REPORT_MAX_CODE_LINES
        )
      );
      const retroLines = fs.readFileSync(retroReportMd, 'utf8').replace(/\r\n/g, '\n').split('\n');
      for (let i = 0; i < retroLines.length; i++) {
        for (const re of RETRO_EXTRA_JARGON_PATTERNS) {
          const jm = re.exec(retroLines[i]);
          if (jm) {
            violations.push({
              file: RETRO_REPORT_REL_PATH,
              rule: 'MACHINE_JARGON_FORBIDDEN',
              term: jm[0],
              line: i + 1,
              detail: `"${RETRO_REPORT_REL_PATH}:${i + 1}" contains forbidden internal retro jargon "${jm[0]}".`,
            });
          }
        }
      }
    }
  } else if (mustHaveRetroReport) {
    violations.push({
      file: RETRO_REPORT_REL_PATH,
      rule: 'MISSING_RETRO_REPORT',
      line: 1,
      detail: `Required experience retro report "${RETRO_REPORT_REL_PATH}" was not found on disk.`,
    });
  }

  const topicsRoot = path.join(resolvedCwd, 'work', 'topics');
  const topicsRootStat = safeLstat(topicsRoot);
  if (topicsRootStat && topicsRootStat.isSymbolicLink()) {
    pushDocSymlink('work/topics');
    return { ok: false, checkedFiles, violationCount: violations.length, violations };
  }

  const topicIds = [];
  if (topic && String(topic).trim()) {
    topicIds.push(validateTopicId(topic));
  } else if (topicsRootStat && topicsRootStat.isDirectory()) {
    for (const entry of fs.readdirSync(topicsRoot, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) {
        pushDocSymlink(`work/topics/${entry.name}`);
      } else if (entry.isDirectory()) {
        topicIds.push(entry.name);
      }
    }
  }

  for (const tId of topicIds) {
    const topicDir = path.join(resolvedCwd, 'work', 'topics', tId);
    const topicDirStat = safeLstat(topicDir);
    if (topicDirStat && topicDirStat.isSymbolicLink()) {
      pushDocSymlink(`work/topics/${tId}`);
      continue;
    }

    const topicMd = path.join(topicDir, 'TOPIC.md');
    const relTopicMd = `work/topics/${tId}/TOPIC.md`;
    const topicMdStat = safeLstat(topicMd);
    if (topicMdStat) {
      if (topicMdStat.isSymbolicLink()) {
        pushDocSymlink(relTopicMd);
      } else if (topicMdStat.isFile()) {
        checkedFiles.push(relTopicMd);
        violations.push(...inspectSingleHumanMarkdown(topicMd, relTopicMd, 100, 8));
      }
    } else if (Boolean(requireTopicDoc) && topic && String(topic).trim()) {
      violations.push({
        file: relTopicMd,
        rule: 'MISSING_TOPIC_DOC',
        line: 1,
        detail: `Required human report "${relTopicMd}" was not found on disk.`,
      });
    }

    const roundsDir = path.join(topicDir, 'rounds');
    const roundsDirStat = safeLstat(roundsDir);
    if (roundsDirStat) {
      if (roundsDirStat.isSymbolicLink()) {
        pushDocSymlink(`work/topics/${tId}/rounds`);
      } else if (roundsDirStat.isDirectory()) {
        const roundEntries = fs
          .readdirSync(roundsDir, { withFileTypes: true })
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const rf of roundEntries) {
          const absRf = path.join(roundsDir, rf.name);
          const relRf = `work/topics/${tId}/rounds/${rf.name}`;
          if (rf.isSymbolicLink()) {
            pushDocSymlink(relRf);
          } else if (rf.isFile() && /^round-.*\.md$/i.test(rf.name)) {
            checkedFiles.push(relRf);
            violations.push(...inspectSingleHumanMarkdown(absRf, relRf, 100, 8));
          }
        }
      }
    }
  }

  // v1.2 Deliverables & `work/deliverables/paper-kit/` 4-Component + Focused 2-Chapter Draft Gate
  if (checkDeliverables !== false) {
    const delivRoot = path.join(resolvedCwd, 'work', 'deliverables');
    const delivStat = safeLstat(delivRoot);
    if (delivStat && delivStat.isSymbolicLink()) {
      pushDocSymlink('work/deliverables');
    } else if (delivStat && delivStat.isDirectory()) {
      walkWorkspaceSubtree(delivRoot, 'work/deliverables', (entry, full, rel) => {
        if (entry.isSymbolicLink()) {
          pushDocSymlink(rel);
          return;
        }
        if (entry.isFile() && /\.md$/i.test(entry.name)) {
          checkedFiles.push(rel);
          // Lift 100-line & 8-line code block caps on deliverables while enforcing zero machine jargon & closed fences
          violations.push(...inspectSingleHumanMarkdown(full, rel, Infinity, Infinity));
        }
      });
    }

    const pkRel = 'work/deliverables/paper-kit';
    const pkAbs = path.join(resolvedCwd, 'work', 'deliverables', 'paper-kit');
    const pkStat = safeLstat(pkAbs);
    const pkEntries = pkStat && !pkStat.isSymbolicLink() && pkStat.isDirectory() ? fs.readdirSync(pkAbs) : [];
    const isLineageStagingOnly =
      !Boolean(requirePaperKit) &&
      !Boolean(requirePaperDraft) &&
      pkEntries.length === 1 &&
      pkEntries[0] === 'results' &&
      fs.existsSync(path.join(pkAbs, 'results', 'evolution_series.json'));
    if (pkStat && pkStat.isSymbolicLink()) {
      pushDocSymlink(pkRel);
    } else if (Boolean(requirePaperKit) || Boolean(requirePaperDraft) || (pkStat && pkStat.isDirectory() && !isLineageStagingOnly)) {
      if (!pkStat || !pkStat.isDirectory()) {
        violations.push({
          file: pkRel,
          rule: 'MISSING_PAPER_KIT_COMPONENT',
          line: 1,
          detail: `Required paper-kit directory "${pkRel}/" does not exist on disk.`,
        });
      } else {
        for (const reqDir of ['code', 'results']) {
          const subAbs = path.join(pkAbs, reqDir);
          const subRel = `${pkRel}/${reqDir}`;
          const subStat = safeLstat(subAbs);
          if (!subStat) {
            violations.push({
              file: subRel,
              rule: 'MISSING_PAPER_KIT_COMPONENT',
              line: 1,
              detail: `Missing required paper-kit directory "${subRel}/".`,
            });
          } else if (subStat.isSymbolicLink()) {
            pushDocSymlink(subRel);
          } else if (!subStat.isDirectory() || !hasNonEmptyArtifact(subAbs)) {
            violations.push({
              file: subRel,
              rule: 'MISSING_PAPER_KIT_COMPONENT',
              line: 1,
              detail: `Required paper-kit directory "${subRel}/" must contain at least one non-empty file.`,
            });
          }
        }

        const resultsDirAbs = path.join(pkAbs, 'results');
        const resultsDirStat = safeLstat(resultsDirAbs);
        if (Boolean(requirePaperKit) && resultsDirStat && !resultsDirStat.isSymbolicLink() && resultsDirStat.isDirectory()) {
          const exploreAbs = path.join(resultsDirAbs, 'explore.html');
          const exploreRel = `${pkRel}/results/explore.html`;
          let exploreStat = safeLstat(exploreAbs);
          const rawCallerRole =
            typeof process.env.EUREKA_SWARM_ROLE === 'string'
              ? process.env.EUREKA_SWARM_ROLE.trim().replace(/^@+/, '').replace(/-\d+$/, '')
              : '';
          const canSynthesizeDeliverables =
            !rawCallerRole || /^(?:res-synthesizer|res-specialist|coordinator|user-liaison)$/i.test(rawCallerRole);
          if (!exploreStat && canSynthesizeDeliverables) {
            try {
              buildProjectPortal({
                cwd: resolvedCwd,
                includeDeliverables: true,
                focusTopic: topic ? String(topic).trim() : '',
              });
            } catch {
              /* fall through to strict exploreStat enforcement below */
            }
            exploreStat = safeLstat(exploreAbs);
          }
          if (!exploreStat) {
            violations.push({
              file: exploreRel,
              rule: 'MISSING_PAPER_KIT_COMPONENT',
              line: 1,
              detail: `Missing required offline interactive experiment explorer "${exploreRel}".`,
            });
          } else if (exploreStat.isSymbolicLink()) {
            pushDocSymlink(exploreRel);
          } else if (!exploreStat.isFile() || exploreStat.size === 0) {
            violations.push({
              file: exploreRel,
              rule: 'MISSING_PAPER_KIT_COMPONENT',
              line: 1,
              detail: `"${exploreRel}" must be a non-empty regular file.`,
            });
          }
        }

        const manifestAbs = path.join(pkAbs, 'MANIFEST.md');
        const manifestRel = `${pkRel}/MANIFEST.md`;
        const manifestStat = safeLstat(manifestAbs);
        if (!manifestStat) {
          violations.push({
            file: manifestRel,
            rule: 'MISSING_PAPER_KIT_COMPONENT',
            line: 1,
            detail: `Missing required evidence mapping manifest "${manifestRel}".`,
          });
        } else if (manifestStat.isSymbolicLink()) {
          pushDocSymlink(manifestRel);
        } else if (!manifestStat.isFile() || manifestStat.size === 0) {
          violations.push({
            file: manifestRel,
            rule: 'MISSING_PAPER_KIT_COMPONENT',
            line: 1,
            detail: `"${manifestRel}" must be a non-empty regular file.`,
          });
        }

        const refsAbs = path.join(pkAbs, 'refs.bib');
        const refsRel = `${pkRel}/refs.bib`;
        const refsStat = safeLstat(refsAbs);
        if (!refsStat) {
          violations.push({
            file: refsRel,
            rule: 'MISSING_PAPER_KIT_COMPONENT',
            line: 1,
            detail: `Missing required bibliography file "${refsRel}".`,
          });
        } else if (refsStat.isSymbolicLink()) {
          pushDocSymlink(refsRel);
        } else if (!refsStat.isFile() || refsStat.size === 0) {
          violations.push({
            file: refsRel,
            rule: 'MISSING_PAPER_KIT_COMPONENT',
            line: 1,
            detail: `"${refsRel}" must be a non-empty regular file.`,
          });
        }

        const draftAbs = path.join(pkAbs, 'method_and_experiments_draft.md');
        const draftRel = `${pkRel}/method_and_experiments_draft.md`;
        const draftStat = safeLstat(draftAbs);
        if (!draftStat) {
          if (Boolean(requirePaperDraft)) {
            violations.push({
              file: draftRel,
              rule: 'MISSING_PAPER_KIT_COMPONENT',
              line: 1,
              detail: `Missing required core draft "${draftRel}".`,
            });
          }
        } else if (draftStat.isSymbolicLink()) {
          pushDocSymlink(draftRel);
        } else if (!draftStat.isFile() || draftStat.size === 0) {
          violations.push({
            file: draftRel,
            rule: 'MISSING_PAPER_KIT_COMPONENT',
            line: 1,
            detail: `"${draftRel}" must be a non-empty regular file.`,
          });
        } else {
          violations.push(...inspectPaperKitDraftStructure(draftAbs, draftRel));
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    checkedFiles,
    violationCount: violations.length,
    violations,
  };
}
