/* Eureka Research Swarm v2.8.1 — Bilingual Showcase Copy (plain-language edition · classic <script defer>, file:// & GitHub Pages safe) */
(function () {
  'use strict';

  function deepFreeze(target) {
    if (!target || typeof target !== 'object' || Object.isFrozen(target)) {
      return target;
    }
    Object.freeze(target);
    var keys = Object.keys(target);
    for (var i = 0; i < keys.length; i += 1) {
      deepFreeze(target[keys[i]]);
    }
    return target;
  }

  var REPO_URL = 'https://github.com/cxbrucewayen/antigravity-eureka-research-swarm';

  var DATA = {
    meta: {
      version: 'v2.8.1',
      repoUrl: REPO_URL,
      license: 'MIT',
      nodeRequirement: 'Node.js >= 20.0.0',
      moduleCount: 30,
      zeroExternalDeps: true
    },

    /* ------------------------------------------------------------------
     * UI strings. Every key exists in both languages.
     * ------------------------------------------------------------------ */
    i18n: {
      zh: {
        'meta.title': 'Eureka Research Swarm · 给你的 AI 配一支靠谱的科研小组',
        'meta.description': '一个开源插件：在你常用的 AI 编程工具里，配一支会查资料、做实验、互相检查、最后请人从头复现的 AI 科研小组。',
        'nav.pain': '为什么需要',
        'nav.pipeline': '工作流程',
        'nav.portal': '结果报告',
        'nav.agents': 'AI 团队',
        'nav.domains': '研究方向',
        'nav.wisdom': '经验积累',
        'nav.install': '开始使用',
        'nav.github': 'GitHub',
        'nav.themeDay': '切换到深色模式',
        'nav.themeNight': '切换到浅色模式',

        'hero.eyebrow': '开源免费 · 装进你常用的 AI 编程工具',
        'hero.title': '给你的 AI 配一支靠谱的科研小组',
        'hero.subtitle': '你说想研究什么，它们负责查资料、搭实验、反复试错，最后再请一位“外人”从头重跑一遍确认结果。你只在关键节点做决定，最后拿到能复现的结果，和可以直接放进论文的表格。',
        'hero.ctaCopy': '复制安装提示词',
        'hero.ctaDemo': '看一个真实例子',
        'hero.ctaGithub': '查看源码',
        'hero.diagramTitle': '它们是怎么协作的',
        'hero.diagramSubtitle': '你只和一位助理对话。助理把任务交给后台团队，团队做完、互相检查过，再回来向你汇报。',

        'pain.eyebrow': '为什么需要它',
        'pain.title': '直接让 AI 做研究，常会遇到这 5 个问题',
        'pain.subtitle': '这些问题靠在提示词里写“请诚实”是解决不了的。Eureka 把规则写进了系统本身：AI 想绕也绕不过去。',
        'pain.problemLabel': '问题',
        'pain.legacyLabel': '通常会发生什么',
        'pain.eurekaLabel': 'Eureka 怎么做',

        'pipeline.eyebrow': '工作流程',
        'pipeline.title': '一个课题从开始到结束，分 4 步',
        'pipeline.subtitle': '点选上面的步骤，或者让它自动播放。左边是你在聊天框里看到的，右边是后台同时在做的事。',
        'pipeline.autoplayStart': '自动播放',
        'pipeline.autoplayPause': '暂停',
        'pipeline.userPaneTitle': '你看到的对话',
        'pipeline.swarmPaneTitle': '后台在做什么',
        'pipeline.chatName': '研究助理',
        'pipeline.chatStatus': '后台团队正在安静工作',
        'pipeline.decisionTitle': '请你选一个（选 A 进入下一步）',
        'pipeline.recommended': '推荐',
        'pipeline.activeAgentsLabel': '这一步谁在干活',
        'pipeline.boardTraceLabel': '进展记录',
        'pipeline.artifactsLabel': '产出的文件',

        'portal.eyebrow': '真实例子',
        'portal.title': '每做完一轮，自动生成一份结果报告',
        'portal.subtitle': '例子来自系统方向：让数据库在“热门数据被频繁写入”时依然很快。报告由程序直接生成，不再额外花 AI 的费用。导师、学生、写论文的人，各看各需要的部分。',
        'portal.tabAdvisor': '导师版 · 30 秒看懂',
        'portal.tabStudent': '学生版 · 看过程',
        'portal.tabPaper': '论文版 · 拿表格',
        'portal.headlineLabel': '一句话结论',
        'portal.metricHint': '下面的数字都是“最慢那 1% 请求的等待时间”，越低越好。',
        'portal.threeElementsTitle': '每个结论都必须讲清 3 件事',
        'portal.sealsTitle': '4 项可信度检查',
        'portal.curveHint': '点曲线上的圆点，看每一轮做了什么。实线是留下来的思路，红色虚线是被淘汰的，蓝色虚线表示“借用了早期的好点子”。',
        'portal.axisLabel': '等待时间 · 越往下越快',
        'portal.abDiffTitle': '任选两轮对比',
        'portal.roundALabel': '对比',
        'portal.roundBLabel': '和',
        'portal.diffDeltaScore': '最慢 1% 请求',
        'portal.diffWorstSlice': '流量暴涨时的最差情况',
        'portal.diffOperator': '改了什么',
        'portal.diffVerdict': '结果如何',
        'portal.keyChangeLabel': '关键改动',
        'portal.verdictLabel': '结论',
        'portal.diffFaster': '快了',
        'portal.diffSlower': '慢了',
        'portal.diffTie': '基本持平',
        'portal.unitMs': '毫秒',
        'portal.worstLabel': '暴涨时最差',
        'portal.overheadLabel': '资源占用',
        'portal.tableTitle': '主要结果（所有方案都在同样的 5,000 道题上评测）',
        'portal.colMethod': '方案',
        'portal.colPrimary': '最慢 1% 请求 ↓',
        'portal.colWorst': '暴涨时最差 ↓',
        'portal.colOverhead': '资源占用',
        'portal.colNTest': '评测题数',
        'portal.exportLatex': 'LaTeX',
        'portal.exportMarkdown': 'Markdown',
        'portal.copyLatex': '复制 LaTeX 表格',
        'portal.copyMarkdown': '复制 Markdown 表格',

        'agents.eyebrow': 'AI 团队',
        'agents.title': '16 个 AI 角色，各管一摊，互相监督',
        'agents.subtitle': '写代码的不能给自己打分，打分的不能改代码。每个角色只能改属于自己的文件，越界会被系统直接拦下。点任意一个角色，看看它负责什么。',
        'agents.group.all': '全部 16',
        'agents.group.control': '统筹',
        'agents.group.strategy': '规划',
        'agents.group.execution': '动手',
        'agents.group.audit': '把关',
        'agents.group.evolution': '收尾',
        'agents.dutyLabel': '它负责什么',
        'agents.allowLabel': '可以改',
        'agents.denyLabel': '不能碰',
        'agents.stopCodeLabel': '怎样才算交差',
        'agents.skillDirLabel': '技能包位置',

        'domains.eyebrow': '研究方向',
        'domains.title': '计算机的 6 大研究方向，都有现成的玩法',
        'domains.subtitle': '每个方向都有自己特别容易“作弊”的地方，Eureka 针对性地定了规矩。选一个方向，复制下面那句话，就可以开始。',
        'domains.tasksLabel': '可以研究的问题',
        'domains.deliverablesLabel': '最后交给你',
        'domains.redLinesLabel': '这个方向特别防的作弊',
        'domains.starterLabel': '试试这样开口',
        'domains.copyStarterBtn': '复制这句话',

        'wisdom.eyebrow': '经验积累',
        'wisdom.title': '越用越有经验，还分得清“通用方法”和“特定技巧”',
        'wisdom.subtitle': '经验保存在你自己的电脑上（~/.eureka-research-swarm/wisdom/）。插件升级或卸载都不会丢，也可以导出到另一台电脑。',
        'wisdom.layer1Badge': '第一层 · 通用研究方法',
        'wisdom.layer1Title': '18 条做研究的好习惯，分成 6 类',
        'wisdom.layer1Desc': '这些方法适用于任何课题。只要某条经验提到了具体的数据集或工具版本，就会被自动挪到第二层，保证这一层始终通用。',
        'wisdom.whenLabel': '什么时候用',
        'wisdom.tacticActionLabel': '怎么做',
        'wisdom.tacticQuestionLabel': '问问自己',
        'wisdom.tacticProbeLabel': '10 分钟验证',
        'wisdom.tacticBoundaryLabel': '什么时候不适用',
        'wisdom.tacticsLabel': '这一类的 3 条方法',
        'wisdom.trigger.P0': '商量方向时',
        'wisdom.trigger.P1': '定规矩时',
        'wisdom.trigger.P2': '试验改进时',
        'wisdom.trigger.P3': '收尾时',
        'wisdom.trigger.STALLED': '卡住时',
        'wisdom.layer2Badge': '第二层 · 各方向的踩坑记录',
        'wisdom.layer2Title': '具体方向的经验，需要时精确调出',
        'wisdom.layer2Desc': '每条记录都写明“在什么条件下成立、什么时候会失效”。平时完全安静，只在用得上的时候被调出来。',
        'wisdom.pyramidTitle': '经验是怎么组织的',
        'wisdom.deadEndsTitle': '走不通的路，分 3 种记下来',
        'wisdom.freshnessTitle': '保持新鲜',
        'wisdom.diagTitle': '出了问题，会自己留下诊断记录',

        'install.eyebrow': '开始使用',
        'install.title': '支持 9 款 AI 工具，一段话就能装好',
        'install.subtitle': '先选你正在用的工具，看看装好后怎么启动。安装只需要电脑上有 Node.js 20 以上版本和 Git，不需要其他依赖。',
        'install.wakeCmdLabel': '装好后，这样开始一个课题',
        'install.copyWakeBtn': '复制',
        'install.stickyLabel': '记忆',
        'install.decisionUxLabel': '需要你做决定时',
        'install.zeroTrustLabel': '怎么防止越权',
        'install.aiBadge': '推荐',
        'install.aiTitle': '方法一：把这段话发给你的 AI',
        'install.aiDesc': '适用于 Claude Code、Codex、Gemini CLI、Antigravity、Cursor 等。AI 会自己下载最新版、完成安装和自检，并告诉你在当前工具里怎么开始。',
        'install.aiCopyBtn': '复制安装提示词',
        'install.cliBadge': '终端',
        'install.cliTitle': '方法二：在终端里自己装',
        'install.cliDesc': '三条命令。会自动找到你电脑上装了哪些 AI 工具，并全部配置好。',
        'install.cliCopyBtn': '复制命令',

        'footer.tagline': 'MIT 开源 · 只需要 Node.js 20+，没有其他依赖',

        'toast.copied': '已复制，可以直接粘贴给 AI',
        'toast.copiedCli': '命令已复制，粘贴到终端即可运行',
        'toast.copiedLatex': 'LaTeX 表格已复制',
        'toast.copiedMarkdown': 'Markdown 表格已复制',
        'toast.copiedStarter': '已复制，粘贴到你的 AI 工具里试试',
        'toast.copiedWake': '启动命令已复制'
      },

      en: {
        'meta.title': 'Eureka Research Swarm · Give your AI a research team you can trust',
        'meta.description': 'An open-source plugin that gives the AI coding tools you already use a research team: it reads up, runs experiments, checks its own work, and has an outsider reproduce the result.',
        'nav.pain': 'Why',
        'nav.pipeline': 'How it works',
        'nav.portal': 'Reports',
        'nav.agents': 'The team',
        'nav.domains': 'Fields',
        'nav.wisdom': 'Memory',
        'nav.install': 'Get started',
        'nav.github': 'GitHub',
        'nav.themeDay': 'Switch to dark mode',
        'nav.themeNight': 'Switch to light mode',

        'hero.eyebrow': 'Free & open source · Plugs into the AI coding tools you already use',
        'hero.title': 'Give your AI a research team you can trust',
        'hero.subtitle': 'Tell it what you want to study. The team reads up, builds the experiments, iterates—and then has an outsider re-run everything from scratch to confirm it. You only step in for key decisions, and you end up with reproducible results and tables ready for your paper.',
        'hero.ctaCopy': 'Copy install prompt',
        'hero.ctaDemo': 'See a real example',
        'hero.ctaGithub': 'View source',
        'hero.diagramTitle': 'How the team works together',
        'hero.diagramSubtitle': 'You only talk to one assistant. It hands the work to a team in the background, and they report back once the work is done and double-checked.',

        'pain.eyebrow': 'Why it exists',
        'pain.title': 'Five things that go wrong when AI does research on its own',
        'pain.subtitle': 'You can’t fix these by writing “please be honest” in a prompt. Eureka builds the rules into the system itself, so the AI can’t work around them.',
        'pain.problemLabel': 'Problem',
        'pain.legacyLabel': 'What usually happens',
        'pain.eurekaLabel': 'What Eureka does',

        'pipeline.eyebrow': 'How it works',
        'pipeline.title': 'From idea to verified result in four steps',
        'pipeline.subtitle': 'Pick a step above, or let it play. On the left is what you see in your chat; on the right, what’s happening behind the scenes.',
        'pipeline.autoplayStart': 'Play',
        'pipeline.autoplayPause': 'Pause',
        'pipeline.userPaneTitle': 'What you see',
        'pipeline.swarmPaneTitle': 'Behind the scenes',
        'pipeline.chatName': 'Research Assistant',
        'pipeline.chatStatus': 'The team is working quietly',
        'pipeline.decisionTitle': 'Your call (pick A to continue)',
        'pipeline.recommended': 'Recommended',
        'pipeline.activeAgentsLabel': 'Who’s working',
        'pipeline.boardTraceLabel': 'Activity',
        'pipeline.artifactsLabel': 'Files produced',

        'portal.eyebrow': 'A real example',
        'portal.title': 'Every round produces a results report—automatically',
        'portal.subtitle': 'This example is from systems research: keeping a database fast when popular keys are written over and over. The report is generated by code, with no extra AI cost. Advisors, students and paper authors each get the view they need.',
        'portal.tabAdvisor': 'Advisor · 30-second read',
        'portal.tabStudent': 'Student · the journey',
        'portal.tabPaper': 'Paper · tables',
        'portal.headlineLabel': 'In one sentence',
        'portal.metricHint': 'Every number below is the wait time of the slowest 1% of requests. Lower is better.',
        'portal.threeElementsTitle': 'Every conclusion has to answer three questions',
        'portal.sealsTitle': 'Four credibility checks',
        'portal.curveHint': 'Tap a dot to see what each round tried. Solid lines are ideas that were kept, red dashes were dropped, and blue dashes mean an early good idea was borrowed.',
        'portal.axisLabel': 'Wait time · lower is faster',
        'portal.abDiffTitle': 'Compare any two rounds',
        'portal.roundALabel': 'Compare',
        'portal.roundBLabel': 'with',
        'portal.diffDeltaScore': 'Slowest 1% of requests',
        'portal.diffWorstSlice': 'Worst case during traffic bursts',
        'portal.diffOperator': 'What changed',
        'portal.diffVerdict': 'Outcome',
        'portal.keyChangeLabel': 'Key change',
        'portal.verdictLabel': 'Verdict',
        'portal.diffFaster': 'faster',
        'portal.diffSlower': 'slower',
        'portal.diffTie': 'about the same',
        'portal.unitMs': 'ms',
        'portal.worstLabel': 'Burst worst case',
        'portal.overheadLabel': 'Resources',
        'portal.tableTitle': 'Main results (every method scored on the same 5,000 test cases)',
        'portal.colMethod': 'Method',
        'portal.colPrimary': 'Slowest 1% ↓',
        'portal.colWorst': 'Burst worst case ↓',
        'portal.colOverhead': 'Resources',
        'portal.colNTest': 'Test cases',
        'portal.exportLatex': 'LaTeX',
        'portal.exportMarkdown': 'Markdown',
        'portal.copyLatex': 'Copy LaTeX table',
        'portal.copyMarkdown': 'Copy Markdown table',

        'agents.eyebrow': 'The team',
        'agents.title': '16 AI roles. One job each, all checking each other.',
        'agents.subtitle': 'Whoever writes the code can’t grade it, and whoever grades it can’t touch the code. Each role can only edit its own files—anything else is blocked by the system. Tap a role to see what it does.',
        'agents.group.all': 'All 16',
        'agents.group.control': 'Coordinate',
        'agents.group.strategy': 'Plan',
        'agents.group.execution': 'Build',
        'agents.group.audit': 'Check',
        'agents.group.evolution': 'Wrap up',
        'agents.dutyLabel': 'What it does',
        'agents.allowLabel': 'Can edit',
        'agents.denyLabel': 'Off-limits',
        'agents.stopCodeLabel': 'How it signs off',
        'agents.skillDirLabel': 'Skill folder',

        'domains.eyebrow': 'Research fields',
        'domains.title': 'Ready for six areas of computer science',
        'domains.subtitle': 'Every field has its own favorite shortcuts, and Eureka has rules for each. Pick a field, copy the sentence below, and you’re ready to start.',
        'domains.tasksLabel': 'Questions you could study',
        'domains.deliverablesLabel': 'What you get',
        'domains.redLinesLabel': 'Shortcuts it won’t allow',
        'domains.starterLabel': 'Try saying this',
        'domains.copyStarterBtn': 'Copy',

        'wisdom.eyebrow': 'Memory',
        'wisdom.title': 'It learns from every project—and knows a general lesson from a one-off trick',
        'wisdom.subtitle': 'Lessons live on your own computer (~/.eureka-research-swarm/wisdom/). They survive upgrades and uninstalls, and you can move them to another machine.',
        'wisdom.layer1Badge': 'Layer 1 · General methods',
        'wisdom.layer1Title': '18 good research habits in six groups',
        'wisdom.layer1Desc': 'These work for any topic. If a lesson mentions a specific dataset or tool version, it’s moved to layer 2 automatically, so this layer stays general.',
        'wisdom.whenLabel': 'When to use it',
        'wisdom.tacticActionLabel': 'What to do',
        'wisdom.tacticQuestionLabel': 'Ask yourself',
        'wisdom.tacticProbeLabel': '10-minute check',
        'wisdom.tacticBoundaryLabel': 'When it doesn’t apply',
        'wisdom.tacticsLabel': 'The three habits in this group',
        'wisdom.trigger.P0': 'Planning',
        'wisdom.trigger.P1': 'Setting rules',
        'wisdom.trigger.P2': 'Experimenting',
        'wisdom.trigger.P3': 'Wrapping up',
        'wisdom.trigger.STALLED': 'When stuck',
        'wisdom.layer2Badge': 'Layer 2 · Field notes',
        'wisdom.layer2Title': 'Field-specific lessons, pulled up only when relevant',
        'wisdom.layer2Desc': 'Every note says when it holds and when it stops holding. It stays out of the way until it’s useful.',
        'wisdom.pyramidTitle': 'How it’s organized',
        'wisdom.deadEndsTitle': 'Dead ends, filed three ways',
        'wisdom.freshnessTitle': 'Staying fresh',
        'wisdom.diagTitle': 'If something breaks, it leaves a report',

        'install.eyebrow': 'Get started',
        'install.title': 'Works in 9 AI tools. One message to install.',
        'install.subtitle': 'Pick the tool you use to see how to start once it’s installed. All you need is Node.js 20 or later and Git—nothing else.',
        'install.wakeCmdLabel': 'Once installed, start a project like this',
        'install.copyWakeBtn': 'Copy',
        'install.stickyLabel': 'Memory',
        'install.decisionUxLabel': 'When it needs you',
        'install.zeroTrustLabel': 'Staying in bounds',
        'install.aiBadge': 'Recommended',
        'install.aiTitle': 'Option 1: send this to your AI',
        'install.aiDesc': 'Works in Claude Code, Codex, Gemini CLI, Antigravity, Cursor and more. Your AI downloads the latest version, installs and self-checks it, then tells you how to start in the tool you’re using.',
        'install.aiCopyBtn': 'Copy install prompt',
        'install.cliBadge': 'Terminal',
        'install.cliTitle': 'Option 2: install from the terminal',
        'install.cliDesc': 'Three commands. It finds every AI tool on your computer and sets them all up.',
        'install.cliCopyBtn': 'Copy commands',

        'footer.tagline': 'MIT licensed · Needs only Node.js 20+, no other dependencies',

        'toast.copied': 'Copied—paste it into your AI',
        'toast.copiedCli': 'Copied—paste into your terminal',
        'toast.copiedLatex': 'LaTeX table copied',
        'toast.copiedMarkdown': 'Markdown table copied',
        'toast.copiedStarter': 'Copied—try it in your AI tool',
        'toast.copiedWake': 'Start command copied'
      }
    },

    /* ------------------------------------------------------------------
     * Hero
     * ------------------------------------------------------------------ */
    hero: {
      badges: [
        { id: 'hosts', value: '9', zh: '支持的 AI 工具', en: 'AI tools supported' },
        { id: 'roles', value: '16', zh: '分工明确的 AI 角色', en: 'AI roles, one job each' },
        { id: 'domains', value: '6', zh: '计算机研究方向', en: 'fields of computer science' },
        { id: 'portal', value: '0', zh: '生成报告的额外 AI 费用', en: 'extra AI cost for reports' },
        { id: 'license', value: 'MIT', zh: '开源协议，免费使用', en: 'open source, free to use' }
      ],

      dualLoop: {
        nodes: [
          {
            id: 'researcher',
            icon: 'person',
            tint: 'blue',
            loopTag: { zh: '做决定的人', en: 'The decision-maker' },
            title: { zh: '你', en: 'You' },
            role: '',
            desc: {
              zh: '说出想研究的问题。开题时，以及遇到计划外的情况时，从 A / B / C 里选一个就行。',
              en: 'Say what you want to study. At kickoff, and whenever something unplanned comes up, you pick A, B or C.'
            },
            linkToNext: { zh: '只在需要你拍板时打扰你', en: 'Only interrupts you for decisions' }
          },
          {
            id: 'liaison',
            icon: 'bubble',
            tint: 'teal',
            loopTag: { zh: '你唯一需要对话的人', en: 'The only one you talk to' },
            title: { zh: '研究助理', en: 'Research Assistant' },
            role: '@user-liaison',
            desc: {
              zh: '帮你把问题问清楚，把后台的进展浓缩成几句话。派活之后就安静等待，不往你的聊天框里刷日志。',
              en: 'Helps you pin down the question and boils progress down to a few lines. Once it hands off the work, it waits quietly—no log spam in your chat.'
            },
            linkToNext: { zh: '交代任务 · 有阶段成果时回来叫你', en: 'Hands off work · comes back at milestones' }
          },
          {
            id: 'controller',
            icon: 'sitemap',
            tint: 'indigo',
            loopTag: { zh: '在后台常驻', en: 'Always on, in the background' },
            title: { zh: '项目总管', en: 'Project Manager' },
            role: '@res-controller',
            desc: {
              zh: '安排每一步由谁来做，追问不够扎实的方案。它自己从不动手写实验代码。',
              en: 'Decides who does what next and pushes back on weak plans. It never writes experiment code itself.'
            },
            linkToNext: { zh: '分派任务 · 检查交付', en: 'Assigns work · checks results' }
          },
          {
            id: 'specialists',
            icon: 'people',
            tint: 'purple',
            loopTag: { zh: '各管一摊', en: 'One job each' },
            title: { zh: '14 位专家', en: '14 specialists' },
            role: '',
            desc: {
              zh: '查文献、写代码、跑实验、审稿、复现、总结经验……每位只能改自己负责的那部分文件。',
              en: 'Literature, code, experiments, review, reproduction, lessons learned—each can only edit the files it owns.'
            },
            linkToNext: null
          }
        ],

        pillars: [
          {
            id: 'zero-trust',
            icon: 'shield',
            tint: 'green',
            badge: { zh: '系统强制', en: 'Enforced' },
            title: { zh: '防作弊是硬规则', en: 'Hard rules against cheating' },
            desc: {
              zh: '越权改文件会被当场拦下；没真正跑完实验，就不能说“做完了”。',
              en: 'Out-of-bounds edits are blocked on the spot, and nothing counts as done until it has really run.'
            }
          },
          {
            id: 'live-portal',
            icon: 'chart',
            tint: 'blue',
            badge: { zh: '零额外费用', en: 'No extra cost' },
            title: { zh: '每一轮自动出报告', en: 'A report after every round' },
            desc: {
              zh: '结果自动变成网页，导师、学生、写论文的人各看各的。',
              en: 'Results turn into a web page automatically, with a view for advisors, students and authors.'
            }
          },
          {
            id: 'wisdom-hub',
            icon: 'sparkles',
            tint: 'orange',
            badge: { zh: '跨项目', en: 'Across projects' },
            title: { zh: '越用越有经验', en: 'Gets wiser over time' },
            desc: {
              zh: '踩过的坑、好用的方法都会记下来，下个项目接着用。',
              en: 'Pitfalls and good habits are saved and reused in your next project.'
            }
          }
        ]
      }
    },

    /* ------------------------------------------------------------------
     * Why it exists — 5 problems
     * ------------------------------------------------------------------ */
    painPoints: [
      {
        id: 'exam-conservation',
        num: '01',
        icon: 'lock',
        tint: 'orange',
        title: { zh: '偷偷改“考卷”', en: 'Quietly changing the test' },
        legacy: {
          zh: '为了让分数好看，AI 可能悄悄删掉难的测试样本、偷看测试答案，或者从好几次尝试里挑最好看的结果拼在一起。',
          en: 'To make the numbers look good, an AI may quietly drop hard test cases, peek at the answers, or stitch together the best bits from several attempts.'
        },
        eureka: {
          zh: '正式开跑前先把测试集“封存”：一道题都不能少，答案不准偷看，原始结果只能追加、不能修改。谁动了手脚，系统直接判不合格。',
          en: 'Before the real runs start, the test set is sealed: no case can be removed, answers can’t be peeked at, and raw results can only be added to, never edited. Any tampering fails automatically.'
        }
      },
      {
        id: 'execute-before-yield',
        num: '02',
        icon: 'play',
        tint: 'green',
        title: { zh: '没跑完就交差', en: 'Claiming “done” without running anything' },
        legacy: {
          zh: 'AI 写完一个脚本，或者放一个“正在运行”的占位文件，就汇报说实验已经好了——其实一行都没真正跑过。',
          en: 'An AI writes a script, or drops a “running…” placeholder file, and reports the experiment as ready—without ever actually running it.'
        },
        eureka: {
          zh: '交差之前系统会检查：有没有真实的运行结果、样本数对不对、日志在不在。拿不出真实数据，这一步就结束不了。',
          en: 'Before any step can finish, the system checks for real results, the right number of samples, and logs. No real data, no sign-off.'
        }
      },
      {
        id: '2d-exploration-balance',
        num: '03',
        icon: 'compass',
        tint: 'indigo',
        title: { zh: '方向铺太散，或者死磕到底', en: 'Spreading too thin—or never letting go' },
        legacy: {
          zh: '要么把一点小改动当成新课题，开了一堆都浅尝辄止；要么在明显走不通的方向上硬耗，把算力预算烧光。',
          en: 'Either every small tweak becomes a “new topic” and none get real attention, or it keeps grinding on a clear dead end until the compute budget is gone.'
        },
        eureka: {
          zh: '同时最多推进 1–3 个真正不同的方向，小改进都留在同一个方向里深挖。系统会算出“继续还是换方向”的建议：太早放弃会被拦住，确定做到头了就及时止损。',
          en: 'It works on at most 1–3 genuinely different directions and keeps small improvements inside them. The system suggests whether to keep going or switch: giving up too early is blocked, and a proven dead end is cut loose.'
        }
      },
      {
        id: 'dual-loop-control',
        num: '04',
        icon: 'bubble',
        tint: 'blue',
        title: { zh: '日志刷屏、自作主张', en: 'Log spam and decisions behind your back' },
        legacy: {
          zh: '十几个 AI 的报错信息全涌进你的聊天框；遇到困难时，它们还可能偷偷换一个更弱的对比对象，你却毫不知情。',
          en: 'Error messages from a dozen AIs flood your chat, and when things get hard they may quietly swap in a weaker comparison without telling you.'
        },
        eureka: {
          zh: '后台的过程不会刷进你的聊天框。默认模式下，开题要你点头；一旦出现计划外的变化，后台立刻暂停，给你一张简短的 A / B / C 选择卡。想挂机过夜，也可以切到全自动模式。',
          en: 'Background work stays out of your chat. By default, kickoff needs your OK, and any unplanned change pauses the team and shows you a short A / B / C card. Want it to run overnight? Switch to fully automatic.'
        }
      },
      {
        id: 'two-layer-wisdom',
        num: '05',
        icon: 'sparkles',
        tint: 'purple',
        title: { zh: '每次都从零开始', en: 'Starting from zero every time' },
        legacy: {
          zh: '换个项目，AI 就忘了上次踩过的坑；或者把某个数据集上的偶然技巧，当成普遍规律用到不相关的任务上。',
          en: 'A new project means the AI forgets every pitfall it hit last time—or it treats a lucky trick from one dataset as a universal rule.'
        },
        eureka: {
          zh: '经验存在你的电脑上，分两层：一层是通用的研究方法，一层是具体方向的踩坑记录，两者不混。旧经验超过半年会提醒重新验证；升级或卸载插件都不会丢。',
          en: 'Lessons are kept on your computer in two layers—general research habits, and field-specific notes—never mixed. Lessons older than six months get re-checked, and nothing is lost on upgrade or uninstall.'
        }
      }
    ],

    /* ------------------------------------------------------------------
     * How it works — 4 steps (example: a key-value database under hot-key writes)
     * ------------------------------------------------------------------ */
    phases: [
      {
        id: 0,
        code: '1',
        shortTitle: { zh: '商量方向', en: 'Plan' },
        title: {
          zh: '先查资料、定方向，你点头才开工',
          en: 'Read up, pick a direction—nothing starts until you say so'
        },
        summary: {
          zh: '在你同意之前，不会动用任何大的计算资源。助理先翻你以前的经验和最近两年的论文，挑出 1–3 个值得做的方向，写成一页简短的开题方案给你看。',
          en: 'No heavy computing happens before you agree. The assistant checks your past lessons and the last two years of papers, picks 1–3 directions worth trying, and writes a short one-page proposal.'
        },
        userIsSystem: false,
        userAction: {
          zh: '我想让我们的键值数据库在“热门数据被疯狂写入”时也不卡。目标：最慢那 1% 请求的等待时间，比现在最好的开源方案再低 35%。机器是 8 核 + NVMe 硬盘，数据安全设置不能关。',
          en: 'I want our key-value database to stay fast when popular keys are written like crazy. Goal: cut the wait time of the slowest 1% of requests 35% below the best open-source option. 8-core machine with an NVMe drive; data-safety settings must stay on.'
        },
        chatPreview: {
          zh: '查过了你以前的经验，以及最近两年系统顶会上的开源方案。建议这样做：\n• 主攻：把“热数据”和“冷数据”分开处理，热数据走一条快速通道\n• 备选：根据冷热程度，聪明地安排后台整理的时机（主攻做到头了再启用）\n开题方案一共 64 行。要开工吗？',
          en: 'I’ve checked your past lessons and the last two years of open-source work from top systems conferences. Suggested plan:\n• Main: handle “hot” and “cold” data separately, with a fast lane for hot data\n• Backup: schedule background clean-up based on how hot data is (only if the main idea tops out)\nThe proposal is 64 lines. Shall we start?'
        },
        decisionOptions: [
          { key: 'A', recommended: true, zh: '开工，按主攻方向来', en: 'Start with the main direction' },
          { key: 'B', recommended: false, zh: '先做备选方向', en: 'Start with the backup direction' },
          { key: 'C', recommended: false, zh: '再加一条：整体吞吐量不能低于每秒 13 万次', en: 'Add a rule: overall throughput must stay above 130k ops/s' }
        ],
        activeAgents: ['user-liaison', 'res-controller', 'res-librarian', 'res-lead'],
        boardLog: [
          { time: '00:00', zh: '翻出 3 条相关的旧经验，其中一条提醒：写日志时容易被锁卡住', en: 'Found 3 related past lessons—one warns that log writes tend to get stuck on a lock' },
          { time: '00:18', zh: '文献员找到目前最强、而且能直接跑起来的开源方案：Bourbon-KV', en: 'The librarian found the strongest open-source option that actually runs: Bourbon-KV' },
          { time: '00:34', zh: '规划师写好 64 行的开题方案，等你确认', en: 'The research lead finished a 64-line proposal, waiting for you' }
        ],
        artifacts: [
          { file: 'work/PORTFOLIO.md', zh: '开题方案（64 行）', en: 'Proposal (64 lines)' },
          { file: 'work/literature/open-sota-catalog.md', zh: '开源方案清单', en: 'List of open-source baselines' },
          { file: 'work/literature/eval-conventions.md', zh: '这个领域通常怎么评测', en: 'How this field usually evaluates' }
        ],
        guardBadge: {
          zh: '你确认之前，所有实验操作都是锁住的',
          en: 'Experiments stay locked until you approve'
        }
      },
      {
        id: 1,
        code: '2',
        shortTitle: { zh: '定好规矩', en: 'Set the rules' },
        title: {
          zh: '先把“考卷”和“对手”定下来',
          en: 'Fix the test and the rival first'
        },
        summary: {
          zh: '开工后，先搭一套所有方案都必须用的统一测评流程，把最强的开源方案真实跑一遍当作对手，再把 5,000 道“考题”封存起来——之后谁也改不了。',
          en: 'First comes one shared way of measuring that every method must use. The strongest open-source method is actually run as the rival, and 5,000 test cases are sealed so nobody can change them later.'
        },
        userIsSystem: false,
        userAction: {
          zh: '选 A，开工吧。顺便把整体吞吐量也盯着。',
          en: 'A—go ahead. Keep an eye on overall throughput too.'
        },
        chatPreview: {
          zh: '好的，后台已经开始了（中间过程不会刷屏）。\n“考卷”和对手都定好了：\n• 现在的方案：最慢 1% 请求要等 14.80 毫秒\n• 最强开源方案：11.20 毫秒\n• 5,000 道考题已经封存，之后不能增删\n接下来开始反复试验和改进。',
          en: 'On it—the team has started (no play-by-play in your chat).\nThe test and the rival are set:\n• Current method: slowest 1% of requests wait 14.80 ms\n• Best open-source method: 11.20 ms\n• 5,000 test cases sealed; none can be added or removed\nNext up: experimenting and improving.'
        },
        decisionOptions: [],
        activeAgents: ['fw-architect', 'fw-developer', 'fw-integrator', 'res-reviewer'],
        boardLog: [
          { time: '01:12', zh: '测评工程师写好测评工具，并装上“防作弊探针”：检查有没有人偷偷关掉数据安全设置', en: 'The harness engineer built the test tools, including a cheat detector that checks nobody switched off data-safety settings' },
          { time: '06:45', zh: '基线工程师把开源对手真实跑了 15 分钟：11.20 毫秒，原始数据已存档', en: 'The baseline engineer ran the open-source rival for 15 minutes: 11.20 ms, raw data saved' },
          { time: '07:02', zh: '5,000 道考题封存完毕；结果报告网页第一次自动生成', en: '5,000 test cases sealed; the results report was generated for the first time' }
        ],
        artifacts: [
          { file: 'work/data/DATA_PROFILE.md', zh: '数据体检报告', en: 'Data health check' },
          { file: 'work/baselines/UPSTREAM_LOCK.json', zh: '对手的代码版本（已锁定）', en: 'Rival’s code version (locked)' },
          { file: '.eureka-research-swarm/portal/index.html', zh: '结果报告网页', en: 'Results report page' }
        ],
        guardBadge: {
          zh: '考题和评分方式已封存，只读',
          en: 'Test cases and scoring are sealed, read-only'
        }
      },
      {
        id: 2,
        code: '3',
        shortTitle: { zh: '反复试验', en: 'Experiment' },
        title: {
          zh: '几条思路同时试，好的留下，差的淘汰',
          en: 'Try several ideas at once—keep the good, drop the bad'
        },
        summary: {
          zh: '团队连续跑了 4 轮：有一条思路拖慢了最差情况，被审稿员否决；两条思路各有所长，合并后效果大增；最后再做减法，删掉不必要的部分，代码更少、反而更快。拿到阶段成果后，停下来向你汇报。',
          en: 'The team ran four rounds. One idea made the worst case slower and was rejected by the reviewer. Two ideas with different strengths were merged for a big jump. Finally the method was simplified—less code, and faster. Then the team paused to report back.'
        },
        userIsSystem: true,
        userAction: {
          zh: '后台自动跑完 4 轮试验，拿到阶段成果后来通知你',
          en: 'The team ran four rounds on its own and pinged you at the milestone'
        },
        chatPreview: {
          zh: '第 4 轮结束，阶段成果出来了：\n• 最慢 1% 请求：6.40 毫秒，比最强开源方案快 42.9%\n• 流量突然暴涨时的最差情况：快了 49.3%\n• 吞吐量：每秒 15.4 万次\n细节可以打开结果报告看。接下来怎么做？\n🔬 继续试：看看流量很均匀时会不会变差\n🏁 收尾：请人复核，并打包最终成果',
          en: 'Round 4 is done—here’s the milestone:\n• Slowest 1% of requests: 6.40 ms, 42.9% faster than the best open-source method\n• Worst case during traffic bursts: 49.3% faster\n• Throughput: 154k ops/s\nThe results report has the details. What next?\n🔬 Keep going: check it doesn’t get worse under even traffic\n🏁 Wrap up: get it independently verified and packaged'
        },
        decisionOptions: [],
        activeAgents: ['res-methodologist', 'res-specialist', 'res-reviewer', 'res-evolver'],
        boardLog: [
          { time: '18:20', zh: '审稿员否决了第 2 轮的“AI 预测模型”思路：它让最差情况慢了 19%', en: 'The reviewer rejected round 2’s “AI prediction model” idea: it made the worst case 19% slower' },
          { time: '29:11', zh: '两条思路合并后到 6.55 毫秒；再删掉一个复杂的自动调参模块，反而更快：6.40 毫秒', en: 'Merging two ideas reached 6.55 ms; removing a complex auto-tuning module made it even faster: 6.40 ms' },
          { time: '29:24', zh: 'MILESTONE_READY · 阶段成果已就绪，通知你来看', en: 'MILESTONE_READY · milestone reached, notifying you' }
        ],
        artifacts: [
          { file: 'work/topics/T1/TOPIC.md', zh: '课题进展卡（44 行）', en: 'Topic progress card (44 lines)' },
          { file: 'work/topics/T1/rounds/round-04.md', zh: '第 4 轮记录', en: 'Round 4 notes' },
          { file: 'work/reviews/r04-audit.md', zh: '审稿意见', en: 'Reviewer’s notes' }
        ],
        guardBadge: {
          zh: '到了阶段成果就停下汇报，不会自作主张一直做下去',
          en: 'It stops to report at milestones instead of running on by itself'
        }
      },
      {
        id: 3,
        code: '4',
        shortTitle: { zh: '复核交付', en: 'Verify & ship' },
        title: {
          zh: '请一位“外人”从零重跑，确认结果是真的',
          en: 'An outsider re-runs it from scratch to confirm it’s real'
        },
        summary: {
          zh: '只有你说“收尾”，才会进入这一步。一位全程没参与的复现员，在全新的环境里从零重跑最终方案；结果对上了，再打包成可以直接用在论文里的成果包。最后把这次学到的经验整理出来，由你决定存不存。',
          en: 'This step only happens when you say “wrap up.” A reproducer who was never involved re-runs the final method from scratch in a fresh environment. If the numbers match, everything is packaged for your paper—and the lessons learned are offered to you to keep or discard.'
        },
        userIsSystem: false,
        userAction: {
          zh: '效果已经超出目标了，收尾吧，顺便把经验也总结一下。',
          en: 'We’ve beaten the target—let’s wrap up, and summarize what we learned.'
        },
        chatPreview: {
          zh: '收尾完成！\n• 复现：在全新环境里从零重跑，6.42 毫秒，和原来只差 0.3%，结果可信\n• 成果包：代码、一键复现脚本、离线结果报告、参考文献，都在 paper-kit/ 里\n• 这次的经验整理成了 48 行，要存进你的经验库吗？',
          en: 'All wrapped up!\n• Reproduction: re-run from scratch in a fresh environment, 6.42 ms—just 0.3% off. The result holds.\n• Paper kit: code, one-click reproduce script, offline results report and references, all in paper-kit/\n• I’ve summarized the lessons in 48 lines. Save them to your knowledge base?'
        },
        decisionOptions: [
          { key: 'A', recommended: true, zh: '全部存下来', en: 'Save all of it' },
          { key: 'B', recommended: false, zh: '只存那条踩坑记录：在关键路径上放 AI 模型，反而会拖慢最差情况', en: 'Save only the pitfall: an AI model on the critical path slows the worst case' },
          { key: 'C', recommended: false, zh: '这次先不存，只保留成果包', en: 'Don’t save anything this time—just keep the paper kit' }
        ],
        activeAgents: ['fw-reproducer', 'res-synthesizer', 'res-reviewer', 'res-curator'],
        boardLog: [
          { time: '33:08', zh: '复现员在全新环境中从零编译、重跑：6.42 毫秒，复现成功', en: 'The reproducer rebuilt and re-ran from scratch in a fresh environment: 6.42 ms, reproduced' },
          { time: '34:15', zh: '打包员整理好成果包：代码、复现脚本、离线结果报告', en: 'The packager assembled the paper kit: code, reproduce script, offline report' },
          { time: '34:49', zh: '经验整理员写好 48 行总结，等你决定要不要保存', en: 'The curator wrote a 48-line summary, waiting for you to decide' }
        ],
        artifacts: [
          { file: 'work/repro-reports/T1-repro-audit.md', zh: '复现报告', en: 'Reproduction report' },
          { file: 'work/deliverables/paper-kit/', zh: '成果包（可直接用于论文）', en: 'Paper kit, ready to use' },
          { file: 'work/plan/RETRO_REPORT.md', zh: '经验总结（48 行）', en: 'Lessons learned (48 lines)' }
        ],
        guardBadge: {
          zh: '复现通过 · 经验要不要存，必须由你决定，AI 不能自己批准',
          en: 'Reproduced · only you can approve saving lessons—the AI can’t approve itself'
        }
      }
    ],

    /* ------------------------------------------------------------------
     * Results report demo
     * ------------------------------------------------------------------ */
    portalDemo: {
      urlBar: '/r/kv-hot-keys--8f3a9c12/#topic=T1&round=r04-slim',
      topicBadge: {
        zh: '例子 · 让键值数据库在热门数据频繁写入时更快（单机，数据安全设置保持开启）',
        en: 'Example · A faster key-value database under heavy writes to popular keys (single machine, data-safety settings on)'
      },

      advisor: {
        headline: {
          zh: '在内存不增加、数据安全设置不关闭的前提下，新方案把“最慢 1% 请求”的等待时间从最强开源方案的 11.20 毫秒降到了 6.40 毫秒，快了 42.9%；流量突然暴涨时的最差情况也快了 49.3%。',
          en: 'With the same memory and data-safety settings left on, the new method cuts the wait for the slowest 1% of requests from 11.20 ms (best open-source method) to 6.40 ms—42.9% faster. The worst case during traffic bursts is 49.3% faster too.'
        },
        scoreboard: [
          {
            id: 'r0-base',
            tag: { zh: '原来的方案', en: 'Where we started' },
            name: { zh: 'Tuned LSM-KV', en: 'Tuned LSM-KV' },
            metric: '14.80',
            delta: { zh: '起点 · 每秒 11.8 万次', en: 'Baseline · 118k ops/s' },
            subMetric: { zh: '暴涨时最差：38.50 毫秒', en: 'Burst worst case: 38.50 ms' },
            tone: 'neutral'
          },
          {
            id: 'open-sota',
            tag: { zh: '最强开源方案', en: 'Best open-source method' },
            name: { zh: 'Bourbon-KV（同等内存）', en: 'Bourbon-KV (same memory)' },
            metric: '11.20',
            delta: { zh: '比起点快 24.3% · 每秒 13.1 万次', en: '24.3% faster than baseline · 131k ops/s' },
            subMetric: { zh: '暴涨时最差：29.40 毫秒', en: 'Burst worst case: 29.40 ms' },
            tone: 'sota'
          },
          {
            id: 'eureka-win',
            tag: { zh: 'Eureka 找到的方案', en: 'What Eureka found' },
            name: { zh: '热数据快速通道 + 批量写日志', en: 'Hot-data fast lane + batched log writes' },
            metric: '6.40',
            delta: { zh: '比开源方案快 42.9% · 每秒 15.4 万次', en: '42.9% faster than open source · 154k ops/s' },
            subMetric: { zh: '暴涨时最差：14.90 毫秒（快 49.3%）', en: 'Burst worst case: 14.90 ms (49.3% faster)' },
            tone: 'winner'
          }
        ],
        threeElements: [
          {
            id: 'evidence',
            icon: 'check',
            label: { zh: '凭什么这么说', en: 'What’s the evidence?' },
            text: {
              zh: '5,000 道考题一道没少；换 3 组随机种子都稳定在 6.40 ± 0.09 毫秒；另一位复现员从零重跑，得到 6.42 毫秒，只差 0.3%。',
              en: 'All 5,000 test cases were used. Three different random seeds all gave 6.40 ± 0.09 ms, and an independent re-run from scratch measured 6.42 ms—just 0.3% off.'
            }
          },
          {
            id: 'boundary',
            icon: 'scale',
            label: { zh: '什么情况下成立', en: 'When does it hold?' },
            text: {
              zh: '访问集中在少数热门数据、写入比例超过 25% 时，效果最明显。如果访问完全均匀，快速通道派不上用场，收益接近于零——但也不会变差。',
              en: 'It shines when traffic concentrates on a few popular keys and writes are over 25% of requests. With perfectly even traffic the fast lane has nothing to do, so the gain drops to about zero—but it doesn’t get worse.'
            }
          },
          {
            id: 'open',
            icon: 'search',
            label: { zh: '还有什么不知道', en: 'What don’t we know yet?' },
            text: {
              zh: '目前只验证了单台机器。多台机器跨机房同步数据时，会不会和网络延迟互相影响，需要下一个课题来回答。',
              en: 'Only a single machine was tested. Whether it interacts with network delay when several machines sync across data centers is a question for the next project.'
            }
          }
        ],
        seals: [
          { title: { zh: '考题一道没少', en: 'No test case removed' }, zh: '5,000 道题全部参与评分', en: 'All 5,000 cases were scored' },
          { title: { zh: '没有偷工减料', en: 'No corners cut' }, zh: '数据安全设置全程开启，两边编译参数一致', en: 'Data safety on throughout; identical compiler settings' },
          { title: { zh: '审稿通过', en: 'Review passed' }, zh: '独立审稿员确认对比公平、结果稳定', en: 'An independent reviewer confirmed a fair, stable comparison' },
          { title: { zh: '外人复现成功', en: 'Independently reproduced' }, zh: '全新环境从零重跑，误差只有 0.3%', en: 'Re-run from scratch in a fresh environment, within 0.3%' }
        ]
      },

      student: {
        sotaLineY: 112,
        sotaLabel: { zh: '最强开源方案 · 11.20 毫秒', en: 'Best open source · 11.20 ms' },
        defaultNodeId: 'r04-slim',
        defaultDiffA: 'r02-b2',
        defaultDiffB: 'r04-slim',
        edges: [
          { from: 'R0', to: 'r01-b1', kind: 'trunk' },
          { from: 'r01-b1', to: 'r02-b1', kind: 'trunk' },
          { from: 'r01-b1', to: 'r02-b2', kind: 'pruned' },
          { from: 'r02-b1', to: 'r03-crossover', kind: 'trunk' },
          { from: 'R0', to: 'r03-crossover', kind: 'donor' },
          { from: 'r03-crossover', to: 'r04-slim', kind: 'trunk' }
        ],
        nodes: [
          {
            id: 'R0',
            label: { zh: '起点', en: 'Start' },
            x: 72,
            y: 48,
            scoreNum: 14.80,
            score: '14.80 ms',
            worstSliceNum: 38.50,
            worstSlice: '38.50 ms',
            overhead: '1.00× RAM · 42% CPU',
            status: 'baseline',
            statusBadge: { zh: '起点（已封存）', en: 'Starting point (sealed)' },
            operator: {
              zh: '原来的方案；同时锁定最强开源方案作为对手',
              en: 'The original method, with the best open-source rival locked in'
            },
            summary: {
              zh: '所有写入共用一个队列，并且一批一批加锁写盘。小测试发现：78% 的延迟尖峰，来自热门数据被后台写盘的锁卡住。',
              en: 'All writes share one queue and take a lock for every batch written to disk. A quick test showed 78% of latency spikes came from popular keys stuck behind that lock.'
            },
            keyChange: {
              zh: '按比例缩小测试规模和内存，封存 5,000 道考题；找到头号瓶颈：热门数据排队等锁。',
              en: 'Scaled the test and memory down proportionally, sealed 5,000 test cases, and found the #1 bottleneck: popular keys queuing for a lock.'
            },
            verdictReason: { zh: '作为起点封存。', en: 'Sealed as the starting point.' }
          },
          {
            id: 'r01-b1',
            label: { zh: '第 1 轮', en: 'Round 1' },
            x: 190,
            y: 138,
            scoreNum: 9.60,
            score: '9.60 ms',
            worstSliceNum: 24.80,
            worstSlice: '24.80 ms',
            overhead: '1.00× RAM · 40% CPU',
            status: 'promoted',
            statusBadge: { zh: '留下', en: 'Kept' },
            operator: { zh: '给热门数据开一条快速通道', en: 'A fast lane for popular data' },
            summary: {
              zh: '用一个只有 64KB 的小计数器找出最热门的 1% 数据，让它们走单独的快速通道。第一次超过了开源对手（11.20 → 9.60 毫秒）。',
              en: 'A tiny 64 KB counter spots the hottest 1% of keys and sends them down their own fast lane—beating the open-source rival for the first time (11.20 → 9.60 ms).'
            },
            keyChange: {
              zh: '热门数据不再被冷数据的整理工作拖累；为了公平，这 64KB 是从冷数据的内存里扣出来的。',
              en: 'Hot keys no longer wait on cold-data housekeeping. To keep it fair, the 64 KB came out of the cold data’s memory.'
            },
            verdictReason: {
              zh: '留下：比开源对手快 14.3%。但流量暴涨时，写日志的锁仍然是瓶颈（24.80 毫秒）。',
              en: 'Kept: 14.3% faster than the rival. But during bursts, the log-write lock still caps the worst case at 24.80 ms.'
            }
          },
          {
            id: 'r02-b1',
            label: { zh: '第 2 轮 A', en: 'Round 2A' },
            x: 320,
            y: 164,
            scoreNum: 8.10,
            score: '8.10 ms',
            worstSliceNum: 21.30,
            worstSlice: '21.30 ms',
            overhead: '1.00× RAM · 44% CPU',
            status: 'promoted',
            statusBadge: { zh: '留下', en: 'Kept' },
            operator: { zh: '让“热度”随时间慢慢降下来', en: 'Let “hotness” fade over time' },
            summary: {
              zh: '每写入 4,096 次，就把所有数据的热度减半，过气的热门数据会让出快速通道。延迟降到 8.10 毫秒。',
              en: 'Every 4,096 writes, every key’s hotness is halved, so yesterday’s hot keys give up the fast lane. Latency drops to 8.10 ms.'
            },
            keyChange: {
              zh: '加入热度衰减，还加了一个自动调整阈值的模块——效果更好，但多了一个需要调的参数。',
              en: 'Added fading plus a module that auto-tunes the threshold—better results, but one more knob to tune.'
            },
            verdictReason: {
              zh: '留下：平时和暴涨时都变快了，下一轮会和别的思路合并。',
              en: 'Kept: faster both normally and during bursts. Next round it gets merged with another idea.'
            }
          },
          {
            id: 'r02-b2',
            label: { zh: '第 2 轮 B', en: 'Round 2B' },
            x: 332,
            y: 151,
            scoreNum: 8.85,
            score: '8.85 ms',
            worstSliceNum: 29.60,
            worstSlice: '29.60 ms',
            overhead: '1.00× RAM · 67% CPU',
            status: 'pruned',
            statusBadge: { zh: '淘汰', en: 'Dropped' },
            operator: { zh: '用一个小型 AI 模型预测哪些数据会变热', en: 'A small AI model to predict which keys get hot' },
            summary: {
              zh: '试着用一个边用边学的小神经网络来预测。平均速度还行，但流量暴涨时，模型自己的计算开销让排队更严重了。',
              en: 'Tried a small neural network that learns as it goes. Average speed was fine, but during bursts the model’s own computation made queues worse.'
            },
            keyChange: {
              zh: '在写入的必经之路上加了模型计算：CPU 占用涨到 67%，最差情况变成 29.60 毫秒，比开源对手还差。',
              en: 'Put the model on the path every write takes: CPU use rose to 67% and the worst case hit 29.60 ms—worse than the rival.'
            },
            verdictReason: {
              zh: '淘汰，并记成一条踩坑经验：在关键路径上放 AI 模型，会拖慢最差情况（慢了 19.4%）。由审稿员否决。',
              en: 'Dropped and saved as a lesson: an AI model on the critical path slows the worst case (by 19.4%). Rejected by the reviewer.'
            }
          },
          {
            id: 'r03-crossover',
            label: { zh: '第 3 轮 合并', en: 'Round 3 · merge' },
            x: 472,
            y: 193,
            scoreNum: 6.55,
            score: '6.55 ms',
            worstSliceNum: 15.20,
            worstSlice: '15.20 ms',
            overhead: '1.00× RAM · 39% CPU',
            status: 'promoted',
            statusBadge: { zh: '合并两种思路', en: 'Two ideas merged' },
            operator: { zh: '快速通道 + 批量写日志', en: 'Fast lane + batched log writes' },
            summary: {
              zh: '把第 2 轮最好的方案，和早期一个在流量暴涨时表现很好的“批量写日志”思路合在一起。暴涨时的最差情况从 21.30 降到了 15.20 毫秒！',
              en: 'Combined the best of round 2 with an early idea that handled bursts well: batching log writes. The burst worst case fell from 21.30 to 15.20 ms!'
            },
            keyChange: {
              zh: '多个线程的写盘请求先攒成一批，再一起写下去，去掉了最后一道锁。',
              en: 'Disk writes from many threads are gathered into one batch and written together, removing the last lock.'
            },
            verdictReason: {
              zh: '留下：两项指标都大幅提升。下一步：做减法。',
              en: 'Kept: big gains on both measures. Next: simplify.'
            }
          },
          {
            id: 'r04-slim',
            label: { zh: '第 4 轮 精简 ★', en: 'Round 4 · lean ★' },
            x: 604,
            y: 202,
            scoreNum: 6.40,
            score: '6.40 ms',
            worstSliceNum: 14.90,
            worstSlice: '14.90 ms',
            overhead: '0.98× RAM · 36% CPU',
            status: 'champion',
            statusBadge: { zh: '最终方案 ★', en: 'Final method ★' },
            operator: { zh: '删掉自动调参模块', en: 'Removed the auto-tuning module' },
            summary: {
              zh: '逐个拆掉零件测试后发现：删掉第 2 轮加的自动调阈值模块、改用一个固定值，代码少了 180 行，速度反而更快：6.40 毫秒！',
              en: 'Taking parts out one at a time showed that dropping round 2’s auto-tuning in favor of a fixed value cut 180 lines of code—and was faster: 6.40 ms!'
            },
            keyChange: {
              zh: '只保留两个核心：64KB 热度计数器负责分流，加上批量写日志。',
              en: 'Kept just two essentials: the 64 KB hotness counter for routing, and batched log writes.'
            },
            verdictReason: {
              zh: '最终胜出，并通过从零复现（6.42 毫秒）：代码更少、不用调参、还更快。',
              en: 'Final winner, confirmed by a from-scratch re-run (6.42 ms): less code, nothing to tune, and faster.'
            }
          }
        ]
      },

      paper: {
        rows: [
          { method: { zh: '起点：Tuned LSM-KV', en: 'Baseline: Tuned LSM-KV' }, primaryMetric: '14.80 ± 0.14 ms', worstSlice: '38.50 ms', overhead: '1.00× RAM / 42% CPU', nTest: '5,000 / 5,000', isWinner: false },
          { method: { zh: '开源对手：Bourbon-KV（同等内存）', en: 'Open-source rival: Bourbon-KV (same memory)' }, primaryMetric: '11.20 ± 0.12 ms', worstSlice: '29.40 ms', overhead: '1.00× RAM / 45% CPU', nTest: '5,000 / 5,000', isWinner: false },
          { method: { zh: '第 1 轮：+ 热数据快速通道', en: 'Round 1: + hot-data fast lane' }, primaryMetric: '9.60 ± 0.11 ms', worstSlice: '24.80 ms', overhead: '1.00× RAM / 40% CPU', nTest: '5,000 / 5,000', isWinner: false },
          { method: { zh: '第 2 轮 B：+ AI 预测模型（已淘汰）', en: 'Round 2B: + AI predictor (dropped)' }, primaryMetric: '8.85 ± 0.26 ms', worstSlice: '29.60 ms', overhead: '1.00× RAM / 67% CPU', nTest: '5,000 / 5,000', isWinner: false },
          { method: { zh: '第 3 轮：+ 批量写日志（合并）', en: 'Round 3: + batched log writes (merged)' }, primaryMetric: '6.55 ± 0.10 ms', worstSlice: '15.20 ms', overhead: '1.00× RAM / 39% CPU', nTest: '5,000 / 5,000', isWinner: false },
          { method: { zh: '第 4 轮：精简版（最终方案）★', en: 'Round 4: lean version (final) ★' }, primaryMetric: '6.40 ± 0.09 ms (−42.9%)', worstSlice: '14.90 ms (−49.3%)', overhead: '0.98× RAM / 36% CPU', nTest: '5,000 / 5,000', isWinner: true }
        ],

        latex: [
          '\\begin{tabular}{lcccc}',
          '\\toprule',
          'Method & Steady P99 (ms) $\\downarrow$ & Burst P99.9 (ms) $\\downarrow$ & Resources & $n_{\\text{test}}$ \\\\',
          '\\midrule',
          'Tuned LSM-KV (baseline) & $14.80 \\pm 0.14$ & $38.50$ & $1.00\\times$ RAM / 42\\% CPU & $5{,}000$ \\\\',
          'Bourbon-KV (open source, equal RAM) & $11.20 \\pm 0.12$ & $29.40$ & $1.00\\times$ RAM / 45\\% CPU & $5{,}000$ \\\\',
          '\\midrule',
          '+ Hot-data fast lane & $9.60 \\pm 0.11$ & $24.80$ & $1.00\\times$ RAM / 40\\% CPU & $5{,}000$ \\\\',
          '+ Online ML predictor (dropped) & $8.85 \\pm 0.26$ & $29.60$ & $1.00\\times$ RAM / 67\\% CPU & $5{,}000$ \\\\',
          '+ Batched group-commit log & $6.55 \\pm 0.10$ & $15.20$ & $1.00\\times$ RAM / 39\\% CPU & $5{,}000$ \\\\',
          '\\textbf{Ours (simplified)} & $\\mathbf{6.40 \\pm 0.09}$ & $\\mathbf{14.90}$ & $\\mathbf{0.98\\times}$ RAM / 36\\% CPU & $5{,}000$ \\\\',
          '\\bottomrule',
          '\\end{tabular}'
        ].join('\n'),

        markdown: [
          '| Method | Steady P99 (ms) ↓ | Burst P99.9 (ms) ↓ | Resources | n_test |',
          '| :--- | :---: | :---: | :---: | :---: |',
          '| Tuned LSM-KV (baseline) | 14.80 ± 0.14 | 38.50 | 1.00× RAM / 42% CPU | 5,000 |',
          '| Bourbon-KV (open source, equal RAM) | 11.20 ± 0.12 | 29.40 | 1.00× RAM / 45% CPU | 5,000 |',
          '| + Hot-data fast lane | 9.60 ± 0.11 | 24.80 | 1.00× RAM / 40% CPU | 5,000 |',
          '| + Online ML predictor (dropped) | 8.85 ± 0.26 | 29.60 | 1.00× RAM / 67% CPU | 5,000 |',
          '| + Batched group-commit log | 6.55 ± 0.10 | 15.20 | 1.00× RAM / 39% CPU | 5,000 |',
          '| **Ours (simplified)** | **6.40 ± 0.09** | **14.90** | **0.98× RAM / 36% CPU** | **5,000** |'
        ].join('\n')
      }
    },

    /* ------------------------------------------------------------------
     * The team — 16 roles
     * ------------------------------------------------------------------ */
    agentGroups: [
      { id: 'all', zh: '全部 16', en: 'All 16' },
      { id: 'control', zh: '统筹', en: 'Coordinate' },
      { id: 'strategy', zh: '规划', en: 'Plan' },
      { id: 'execution', zh: '动手', en: 'Build' },
      { id: 'audit', zh: '把关', en: 'Check' },
      { id: 'evolution', zh: '收尾', en: 'Wrap up' }
    ],

    agents: [
      {
        id: 'user-liaison',
        handle: '@user-liaison',
        group: 'control',
        icon: 'bubble',
        tint: 'teal',
        skillDir: 'plugin/skills/eureka-research-swarm',
        title: { zh: '研究助理', en: 'Research Assistant' },
        summary: {
          zh: '你唯一需要对话的人。小问题直接回答，大事整理成简短的选择题请你决定。',
          en: 'The only one you talk to. Answers small questions directly and turns big ones into short choices for you.'
        },
        duty: {
          zh: '先判断你的需求：能直接回答的就直接回答，需要研究的就交给后台团队。派出任务后它会安静等待，有阶段成果才来找你；交给你之前，还会先把明显不合格的半成品打回去。',
          en: 'Figures out what you need: quick questions get a direct answer, research goes to the team. After handing off, it waits quietly and only comes back at milestones—and sends obviously unfinished work back before you ever see it.'
        },
        allow: 'plan.json · .eureka-research-swarm/**',
        deny: 'work/{framework,experiments,baselines,deliverables,reviews,repro-reports}/**',
        canEdit: { zh: '任务清单和对话记录（plan.json 等）', en: 'The task list and conversation notes (plan.json, etc.)' },
        offLimits: { zh: '所有实验代码和实验结果。派出任务后，它不能自己下场改实验。', en: 'All experiment code and results. Once it hands off a task, it can’t step in and change them.' },
        signoff: { zh: '把结果或选择题交还给你', en: 'Hands the result—or a short choice—back to you' },
        stopCode: 'Milestone Yield'
      },
      {
        id: 'res-controller',
        handle: '@res-controller',
        group: 'control',
        icon: 'sitemap',
        tint: 'indigo',
        skillDir: 'plugin/skills/eureka-research-swarm-controller',
        title: { zh: '项目总管', en: 'Project Manager' },
        summary: {
          zh: '在后台常驻，安排每一步谁来做，追问不够扎实的方案。自己从不写实验代码。',
          en: 'Runs in the background, decides who does what, and pushes back on weak plans. Never writes experiment code.'
        },
        duty: {
          zh: '记住项目走到了哪一步，判断下一步该继续深挖还是换个方向。专家们讨论太久没结论时，它会要求先做一个 10 分钟的小实验。一拿到阶段成果就停下汇报，不会没完没了地做下去。',
          en: 'Keeps track of where the project stands and decides whether to dig deeper or change direction. When the specialists debate too long, it asks for a 10-minute experiment instead. It stops to report at each milestone rather than running on forever.'
        },
        allow: 'work/PORTFOLIO.md · work/plan/** · work/topics/*/TOPIC.md',
        deny: 'work/{framework,experiments,baselines,data,deliverables,reviews,repro-reports}/**',
        canEdit: { zh: '项目进度和调度记录', en: 'Project status and scheduling notes' },
        offLimits: { zh: '实验代码、审稿意见、复现报告', en: 'Experiment code, reviews and reproduction reports' },
        signoff: { zh: '报告项目走到了哪个阶段', en: 'Reports which stage the project has reached' },
        stopCode: 'CONTROLLER_STATUS'
      },
      {
        id: 'res-scheduler',
        handle: '@res-scheduler',
        group: 'control',
        icon: 'cpu',
        tint: 'gray',
        skillDir: 'plugin/skills/eureka-research-swarm-scheduler',
        title: { zh: '算力管家', en: 'Compute Manager' },
        summary: {
          zh: '看看 CPU、显卡和硬盘还剩多少，决定同时跑几条实验，并清理被淘汰方案留下的大文件。',
          en: 'Checks how much CPU, GPU and disk is free, decides how many experiments run at once, and clears out leftovers from dropped ideas.'
        },
        duty: {
          zh: '根据硬件余量，决定同时并行 1–3 条实验；对“测速度”这类容易受干扰的实验，会安排独占机器、减少噪声。每轮结束后清理淘汰方案留下的大文件，防止硬盘被塞满。',
          en: 'Runs 1–3 experiments in parallel depending on free hardware, and gives timing-sensitive experiments a quiet machine to reduce noise. After each round it cleans up big leftovers so the disk doesn’t fill up.'
        },
        allow: 'work/plan/schedule/**',
        deny: 'work/{experiments,framework,reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '算力分配和排队记录', en: 'Compute allocation and queue records' },
        offLimits: { zh: '实验代码、评测规则、审稿意见', en: 'Experiment code, evaluation rules and reviews' },
        signoff: { zh: '确认资源已经分配好', en: 'Confirms resources are allocated' },
        stopCode: 'SCHEDULE_STATUS'
      },
      {
        id: 'res-lead',
        handle: '@res-lead',
        group: 'strategy',
        icon: 'lightbulb',
        tint: 'orange',
        skillDir: 'plugin/skills/eureka-research-swarm-lead',
        title: { zh: '课题规划师', en: 'Research Lead' },
        summary: {
          zh: '把模糊的想法变成 1–3 个清楚、能验证的研究方向，写成一页开题方案。',
          en: 'Turns a vague idea into 1–3 clear, testable directions and writes them up as a one-page proposal.'
        },
        duty: {
          zh: '分清什么是“真正不同的方向”、什么只是“同一方向上的小改进”。遇到计划外的变化，会写一份不超过 35 行的大白话说明请你决定；不允许把“代码没写好”说成“这个方向不行”。',
          en: 'Separates genuinely different directions from small tweaks of the same one. When something unplanned happens, it writes a plain-language note of no more than 35 lines for you to decide on—and never blames a direction for what was really buggy code.'
        },
        allow: 'work/PORTFOLIO.md · work/topics/*/TOPIC.md · work/plan/**',
        deny: 'work/{experiments,baselines,reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '开题方案和决策说明', en: 'The proposal and decision notes' },
        offLimits: { zh: '实验代码、实验结果、审稿意见', en: 'Experiment code, results and reviews' },
        signoff: { zh: '交出开题方案，等你确认', en: 'Delivers the proposal and waits for your OK' },
        stopCode: 'LEAD_STATUS'
      },
      {
        id: 'res-librarian',
        handle: '@res-librarian',
        group: 'strategy',
        icon: 'book',
        tint: 'brown',
        skillDir: 'plugin/skills/eureka-research-swarm-librarian',
        title: { zh: '文献员', en: 'Librarian' },
        summary: {
          zh: '查最近两年的顶会论文和最强的开源方案，识破“老办法换个新名字”的伪创新。',
          en: 'Reads the last two years of top papers, finds the strongest open-source baselines, and spots old ideas wearing new names.'
        },
        duty: {
          zh: '精读几篇最有代表性的论文和代码，整理出真正能跑起来的开源对手清单，以及核实过的参考文献（不编造引用）。只在开题或提出全新核心想法时做全面查重，小改动不重复花力气。',
          en: 'Studies a few representative papers and their code, lists open-source baselines that actually run, and keeps a verified reference list—no made-up citations. Full novelty checks happen only at kickoff or for a genuinely new core idea.'
        },
        allow: 'work/literature/**',
        deny: 'work/{framework,experiments,reviews,deliverables}/**',
        canEdit: { zh: '文献笔记和参考文献', en: 'Literature notes and references' },
        offLimits: { zh: '实验代码和实验结果', en: 'Experiment code and results' },
        signoff: { zh: '交出文献综述和对手清单', en: 'Delivers the review and the baseline list' },
        stopCode: 'LIT_STATUS'
      },
      {
        id: 'res-methodologist',
        handle: '@res-methodologist',
        group: 'strategy',
        icon: 'scale',
        tint: 'purple',
        skillDir: 'plugin/skills/eureka-research-swarm-methodologist',
        title: { zh: '实验设计师', en: 'Experiment Designer' },
        summary: {
          zh: '设计公平的对比：新想法必须和同等资源下“最朴素的解释”正面比一比。',
          en: 'Designs fair comparisons: every new idea must beat the most boring explanation, given the same resources.'
        },
        duty: {
          zh: '确保每个新方法都和一个用同样算力、同样内存的简单对手同台比较；新方法用了额外的数据处理技巧，也要给对手用上。实验开跑前就把对比方案定死，跑完不许改口。',
          en: 'Makes sure every new method faces a simple rival with the same compute and memory, and that any extra data trick is given to the rival too. The comparison plan is frozen before anything runs—no changing it afterwards.'
        },
        allow: 'work/plan/**',
        deny: 'work/{experiments,reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '实验设计和对比方案', en: 'Experiment design and comparison plans' },
        offLimits: { zh: '实验代码和实验结果', en: 'Experiment code and results' },
        signoff: { zh: '交出定稿的实验设计', en: 'Delivers the frozen design' },
        stopCode: 'METHOD_STATUS'
      },
      {
        id: 'fw-architect',
        handle: '@fw-architect',
        group: 'execution',
        icon: 'ruler',
        tint: 'teal',
        skillDir: 'plugin/skills/eureka-research-swarm-architect',
        title: { zh: '评测架构师', en: 'Evaluation Architect' },
        summary: {
          zh: '定一把所有方案都必须用的“尺子”：数据怎么切、分数怎么算，规则统一。',
          en: 'Sets the one ruler everyone is measured with: how data is split and how scores are computed.'
        },
        duty: {
          zh: '规定统一的数据加载方式、主要指标，以及“最差情况”指标的算法。把“打分的代码”和“参赛的代码”彻底分开，让所有方案在同一把尺子下比较。',
          en: 'Defines one way to load data, the main metric and the worst-case metric. Keeps scoring code completely separate from competing code, so every method is measured the same way.'
        },
        allow: 'work/plan/framework/** · work/framework/interfaces/**',
        deny: 'work/{experiments,reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '评测框架代码', en: 'Evaluation framework code' },
        offLimits: { zh: '参赛方案代码、审稿意见、交付包', en: 'Competing code, reviews and deliverables' },
        signoff: { zh: '评测框架设计完成', en: 'Framework design is complete' },
        stopCode: 'ARCH_STATUS'
      },
      {
        id: 'fw-developer',
        handle: '@fw-developer',
        group: 'execution',
        icon: 'wrench',
        tint: 'blue',
        skillDir: 'plugin/skills/eureka-research-swarm-developer',
        title: { zh: '测评工程师', en: 'Test Harness Engineer' },
        summary: {
          zh: '把测评工具写出来，并装上“防作弊探针”：谁偷看测试答案，立刻报警。',
          en: 'Builds the test harness and installs cheat detectors that fire the moment anything peeks at the answers.'
        },
        duty: {
          zh: '实现可重复、带单元测试的测评工具，并加入几种检查：有没有用到测试集的信息、有没有走“表面捷径”、对比双方的设置是否一致。',
          en: 'Builds a repeatable, unit-tested harness with checks for test-set leaks, surface-level shortcuts, and mismatched settings between rivals.'
        },
        allow: 'work/framework/**',
        deny: 'work/{reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '评测框架代码', en: 'Evaluation framework code' },
        offLimits: { zh: '审稿意见、复现报告、交付包', en: 'Reviews, reproduction reports and deliverables' },
        signoff: { zh: '测评工具通过自检', en: 'The harness passes its self-checks' },
        stopCode: 'DEV_STATUS'
      },
      {
        id: 'fw-integrator',
        handle: '@fw-integrator',
        group: 'execution',
        icon: 'database',
        tint: 'mint',
        skillDir: 'plugin/skills/eureka-research-swarm-integrator',
        title: { zh: '数据与基线工程师', en: 'Data & Baseline Engineer' },
        summary: {
          zh: '给原始数据做一次体检，并把最强的开源方案真实跑起来，当作对手。',
          en: 'Gives the raw data a health check and gets the strongest open-source method running as the rival.'
        },
        duty: {
          zh: '检查数据里有没有重复样本、时间错乱、空值等问题，写成一份体检报告；锁定开源对手的代码版本，跑出真实的起点分数并存档。',
          en: 'Looks for duplicates, time leaks and missing values and writes a data report; pins the rival’s code version and records real starting scores.'
        },
        allow: 'work/framework/** · work/baselines/** · work/data/**',
        deny: 'work/{reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '评测框架、对手代码和数据', en: 'The framework, baseline code and data' },
        offLimits: { zh: '审稿意见、复现报告、交付包；基线封存后也不能再改', en: 'Reviews, reproduction reports, deliverables—and the baselines once they’re sealed' },
        signoff: { zh: '起点分数已核实', en: 'Starting scores verified' },
        stopCode: 'INTEGRATION_STATUS'
      },
      {
        id: 'res-specialist',
        handle: '@res-specialist-1..k',
        group: 'execution',
        icon: 'flask',
        tint: 'green',
        skillDir: 'plugin/skills/eureka-research-swarm-specialist',
        title: { zh: '实验员（1–3 位）', en: 'Experimenters (1–3)' },
        summary: {
          zh: '每人在自己独立的副本里改算法、跑实验；发现思路有硬伤，会带着证据提出来。',
          en: 'Each works in an isolated copy, changes the algorithm and runs the experiments—and raises a flag, with evidence, when an idea has a real flaw.'
        },
        duty: {
          zh: '在独立副本里实现自己负责的那条思路：先做快速冒烟测试，再跑完整实验，把真实结果存档。只写脚本、不真正运行，是交不了差的。',
          en: 'Implements its assigned idea in an isolated copy: a quick smoke test first, then the full experiment, with real results saved. Writing a script without running it doesn’t count.'
        },
        allow: 'work/topics/*/{methods,rounds}/** · work/experiments/**',
        deny: 'work/{reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '自己那条思路的代码和实验记录', en: 'Its own idea’s code and run records' },
        offLimits: { zh: '审稿意见、复现报告、交付包；不能改封存的考题和评分规则', en: 'Reviews, reproduction reports, deliverables—and the sealed test set and scoring rules' },
        signoff: { zh: '实验真实跑完，或者提出质疑', en: 'The experiment really ran—or a challenge was raised' },
        stopCode: 'EXPERIMENT_STATUS'
      },
      {
        id: 'res-reviewer',
        handle: '@res-reviewer',
        group: 'audit',
        icon: 'shield',
        tint: 'red',
        skillDir: 'plugin/skills/eureka-research-swarm-reviewer',
        title: { zh: '审稿员', en: 'Reviewer' },
        summary: {
          zh: '只能写审稿意见，改不了任何代码。专门检查：对比公不公平、最差情况有没有变差、有没有虚报。',
          en: 'Can only write reviews—never code. Checks that comparisons are fair, the worst case didn’t get worse, and nothing is overstated.'
        },
        duty: {
          zh: '每一轮写一份不超过 20 行的检查清单：考题数量对不对、对手资源是否一样、最差情况有没有变差、有没有从多次结果里挑最好的拼凑。连续 3 次不通过会自动升级处理。',
          en: 'Writes a checklist of no more than 20 lines every round: the same number of test cases, equal resources for rivals, no worse worst case, no cherry-picking the best run. Three rejections in a row escalate automatically.'
        },
        allow: 'work/reviews/**',
        deny: '** (everything except work/reviews/)',
        canEdit: { zh: '只有审稿意见文件夹（work/reviews/）', en: 'Only the reviews folder (work/reviews/)' },
        offLimits: { zh: '除审稿意见以外的一切文件', en: 'Everything except reviews' },
        signoff: { zh: '给出结论：通过 / 不通过 / 升级处理', en: 'Gives a verdict: pass, reject or escalate' },
        stopCode: 'VERDICT: PASS | REJECT | ESCALATE'
      },
      {
        id: 'fw-reproducer',
        handle: '@fw-reproducer',
        group: 'audit',
        icon: 'refresh',
        tint: 'pink',
        skillDir: 'plugin/skills/eureka-research-swarm-reproducer',
        title: { zh: '复现员', en: 'Reproducer' },
        summary: {
          zh: '只在收尾时出场一次：不用任何缓存，在全新环境里从零重跑最终方案，看数字是不是真的。',
          en: 'Appears once, at the end: re-runs the final method from scratch in a clean environment, with no caches, to see if the numbers hold.'
        },
        duty: {
          zh: '丢掉所有中间缓存和保存的模型，只拿最终代码和一键复现脚本，在隔离环境里重新跑，看结果和报告的是否在误差范围内。它不能帮参赛代码修 bug。',
          en: 'Throws away every cache and saved model, takes only the final code and the one-click script, re-runs in isolation, and checks the results match within tolerance. It may not fix bugs for the competing code.'
        },
        allow: 'work/repro-reports/**',
        deny: '** (everything except work/repro-reports/)',
        canEdit: { zh: '只有复现报告文件夹（work/repro-reports/）', en: 'Only the reproduction reports folder (work/repro-reports/)' },
        offLimits: { zh: '所有代码、实验数据和交付包', en: 'All code, experiment data and deliverables' },
        signoff: { zh: '结论：复现成功 / 结果对不上', en: 'Verdict: reproduced, or didn’t match' },
        stopCode: 'REPRO_VERDICT: REPRODUCED | DIVERGED'
      },
      {
        id: 'res-evolver',
        handle: '@res-evolver',
        group: 'evolution',
        icon: 'branch',
        tint: 'indigo',
        skillDir: 'plugin/skills/eureka-research-swarm-evolver',
        title: { zh: '迭代协调员', en: 'Iteration Coordinator' },
        summary: {
          zh: '决定下一轮怎么改：在最好的方案上微调、把两个方案的长处合并，或者删繁就简。',
          en: 'Decides how the next round changes: tweak the best method, merge the strengths of two, or strip things back.'
        },
        duty: {
          zh: '同时记着“总分最好的方案”和“某一方面特别强的方案”，安排它们互相借鉴；赢了之后安排一轮“做减法”。每轮写一张简短的进展卡。',
          en: 'Tracks both the overall leader and methods that excel at one thing, and lets them borrow from each other; after a win it schedules a simplification pass. Writes a short progress card every round.'
        },
        allow: 'work/topics/*/{TOPIC.md,rounds/**} · work/plan/evolution/**',
        deny: 'work/{framework,experiments,reviews,repro-reports,deliverables}/**',
        canEdit: { zh: '进展卡和每轮记录', en: 'Progress cards and round notes' },
        offLimits: { zh: '实验代码、审稿意见、复现报告、交付包', en: 'Experiment code, reviews, reproduction reports and deliverables' },
        signoff: { zh: '建议下一步：继续 / 换方向 / 可以收尾', en: 'Recommends: continue, switch, or wrap up' },
        stopCode: 'EVOLVE_DECISION'
      },
      {
        id: 'res-synthesizer',
        handle: '@res-synthesizer',
        group: 'evolution',
        icon: 'box',
        tint: 'brown',
        skillDir: 'plugin/skills/eureka-research-swarm-synthesizer',
        title: { zh: '成果打包员', en: 'Packager' },
        summary: {
          zh: '收尾时把最终方案打包：干净的代码、一键复现脚本、结果报告和论文表格。',
          en: 'At the end, packages the final method: clean code, a one-click reproduce script, the results report and paper tables.'
        },
        duty: {
          zh: '支持 8 种交付形式（综述、证明、系统原型、数据集、可复现实验包等）。导出干净、能独立运行的代码，离线也能打开的结果报告，一键复制的 LaTeX 表格，以及核实过的参考文献。',
          en: 'Supports 8 kinds of deliverables—surveys, proofs, prototypes, datasets, reproducible kits and more. Exports clean, self-contained code, an offline results report, one-click LaTeX tables and verified references.'
        },
        allow: 'work/deliverables/** · work/drafts/**',
        deny: 'work/{experiments,reviews,repro-reports}/**',
        canEdit: { zh: '交付包和论文草稿', en: 'Deliverables and drafts' },
        offLimits: { zh: '实验代码、审稿意见、复现报告', en: 'Experiment code, reviews and reproduction reports' },
        signoff: { zh: '成果包已备好', en: 'The paper kit is ready' },
        stopCode: 'SYNTHESIS_STATUS'
      },
      {
        id: 'res-curator',
        handle: '@res-curator',
        group: 'evolution',
        icon: 'sparkles',
        tint: 'yellow',
        skillDir: 'plugin/skills/eureka-research-swarm-curator',
        title: { zh: '经验整理员', en: 'Knowledge Curator' },
        summary: {
          zh: '项目结束时总结成败经验，写成简短的提案，由你决定要不要存进经验库。',
          en: 'At wrap-up, distills what worked and what didn’t into a short proposal—you decide whether it’s saved.'
        },
        duty: {
          zh: '对比成功和失败的尝试，结合你一路做过的选择，写一份不超过 55 行的经验总结给你审。只对特定数据集有效的经验，会自动归到“具体方向”那一层。全自动模式下，保存之前会先备份。',
          en: 'Compares the attempts that worked with those that didn’t, factors in your earlier choices, and writes a summary of no more than 55 lines for you to review. Lessons tied to one dataset go to the field-specific layer. In fully automatic mode it backs up before saving.'
        },
        allow: 'work/plan/RETRO_REPORT.md · ~/.eureka-research-swarm/wisdom/',
        deny: 'work/{experiments,reviews,deliverables}/**',
        canEdit: { zh: '经验总结，以及你电脑上的经验库', en: 'Lesson summaries and your local knowledge base' },
        offLimits: { zh: '实验代码、审稿意见、交付包；不能替你批准保存', en: 'Experiment code, reviews, deliverables—and it can’t approve its own proposal' },
        signoff: { zh: '提交了经验总结 / 已经保存', en: 'Proposed, or saved' },
        stopCode: 'CURATOR_STATUS: PROPOSED | APPLIED'
      },
      {
        id: 'role-foundry',
        handle: '@role-foundry',
        group: 'evolution',
        icon: 'wand',
        tint: 'cyan',
        skillDir: 'plugin/skills/eureka-research-swarm-foundry',
        title: { zh: '新角色工坊', en: 'Role Workshop' },
        summary: {
          zh: '遇到很冷门的需求（比如要用定理证明器），先看现有角色能不能胜任；实在不行，才创建新角色。',
          en: 'For unusual needs—say, a theorem prover—it first checks whether an existing role can cope, and only then creates a new one.'
        },
        duty: {
          zh: '先检查有没有能复用的角色；确实需要新角色时，从模板生成，并登记它能修改哪些文件。新角色只能在自己的文件夹里工作。',
          en: 'Looks for a role it can reuse first. If a new one is needed, it generates it from a template and records exactly which files it may touch. New roles can only work inside their own folder.'
        },
        allow: 'work/plan/foundry/** · work/extensions/ext-<slug>/**',
        deny: 'work/deliverables/** (without review)',
        canEdit: { zh: '新角色的定义和权限登记', en: 'New role definitions and permission records' },
        offLimits: { zh: '创建没有边界的角色；绕过审稿员直接把产物放进交付包', en: 'Creating roles without boundaries, or slipping output into deliverables past the reviewer' },
        signoff: { zh: '复用了现有角色 / 创建了新角色', en: 'Reused a role, or created one' },
        stopCode: 'FOUNDRY_STATUS: REUSED_EXISTING | FORGED'
      }
    ],

    /* ------------------------------------------------------------------
     * Research fields
     * ------------------------------------------------------------------ */
    domains: [
      {
        id: 'ai-ml',
        icon: 'sparkles',
        tint: 'purple',
        shortLabel: { zh: 'AI 与机器学习', en: 'AI & ML' },
        title: { zh: 'AI 与机器学习', en: 'AI & Machine Learning' },
        tagline: {
          zh: '从让大模型跑得更快，到让模型遇到陌生数据也不翻车。最需要防的：偷看测试集，以及从多次结果里挑最好的拼凑。',
          en: 'From faster large models to models that don’t fall apart on unfamiliar data. The cheats it watches for most: peeking at the test set, and stitching together the best runs.'
        },
        typicalTasks: {
          zh: ['数据和训练时不一样时，怎么让模型依然可靠', '大模型推理怎么更快、更省显存', '多模态对齐、强化学习的奖励设计、新的评测基准'],
          en: ['Keeping models reliable when the data shifts away from training', 'Making large-model inference faster and lighter on memory', 'Multimodal alignment, reward design in RL, new benchmarks']
        },
        deliverables: {
          zh: ['可复现的实验包', '干净的数据集与基准', '论文复核报告', '方法与实验两章初稿'],
          en: ['Reproducible experiment kit', 'Clean dataset & benchmark', 'Paper replication report', 'Draft methods & results chapters']
        },
        redLines: {
          zh: ['训练、选特征、调参时，碰都不能碰测试集', '新方法用的数据处理技巧，也要给对比方案用上', '不准从多次实验里挑最好的拼凑；至少报告 3 个随机种子的平均值和波动'],
          en: ['The test set is off-limits during training, feature selection and tuning', 'Any data trick the new method uses is given to the baselines too', 'No cherry-picking the best run—report the mean and spread over at least 3 seeds']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想研究“数据分布变化时，怎么用轻量的方法校准模型”，只有一张 24GB 显卡（研究方向：ai-ml）。先帮我查以前的经验和最近两年的开源方案，写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: I want to study lightweight ways to recalibrate a model when the data distribution shifts, on a single 24 GB GPU (field: ai-ml). First check my past lessons and the last two years of open-source work, then give me a proposal to approve.'
        }
      },
      {
        id: 'systems-net',
        icon: 'cpu',
        tint: 'blue',
        shortLabel: { zh: '系统与网络', en: 'Systems' },
        title: { zh: '系统与网络', en: 'Systems & Networking' },
        tagline: {
          zh: '让系统更快、更稳。重点盯“最慢的那一小撮请求”，并把预热阶段和稳定运行分开计算。',
          en: 'Faster, steadier systems. The focus is on the slowest few requests, and warm-up is measured separately from steady running.'
        },
        typicalTasks: {
          zh: ['数据库、存储在高负载下的延迟尖峰', '多线程抢锁、任务调度带来的抖动', '网络传输和缓存策略的优化'],
          en: ['Latency spikes in databases and storage under heavy load', 'Jitter from lock contention and scheduling', 'Network transfer and caching strategies']
        },
        deliverables: {
          zh: ['能跑的系统原型代码', '吞吐量和延迟的复测包', '性能结论复核报告', '架构与实验两章初稿'],
          en: ['Working system prototype', 'Throughput & latency re-test kit', 'Performance claim review', 'Draft architecture & results chapters']
        },
        redLines: {
          zh: ['测试规模缩小时，内存、缓存也要按比例缩小', '不准为了跑分关掉数据安全设置（例如同步写盘）', '预热阶段的数据不能混进正式成绩'],
          en: ['When the test is scaled down, memory and caches shrink in proportion', 'No switching off data-safety settings (like synced disk writes) to win', 'Warm-up numbers never count toward the final score']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想降低键值数据库在热门数据频繁写入时的延迟尖峰，数据安全设置必须保持开启（研究方向：systems-net）。先摸清最强的开源方案，再写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: I want to reduce latency spikes in a key-value database when popular keys are written heavily, with data-safety settings kept on (field: systems-net). Find the strongest open-source baseline first, then give me a proposal to approve.'
        }
      },
      {
        id: 'se-pl',
        icon: 'code',
        tint: 'indigo',
        shortLabel: { zh: '软件工程', en: 'Software Eng.' },
        title: { zh: '软件工程与编程语言', en: 'Software Engineering & Programming Languages' },
        tagline: {
          zh: '自动修 bug、代码分析、编译器。最需要防的：删掉断言、改掉测试，让测试“通过”的假补丁。',
          en: 'Automatic bug fixing, code analysis, compilers. The cheat it watches for most: fake patches that “pass” by deleting assertions or tests.'
        },
        typicalTasks: {
          zh: ['自动修复程序 bug，并过滤掉“看起来对”的假补丁', '静态分析、类型检查工具的准确率', '编译器优化，以及验证两段程序是否等价'],
          en: ['Automatic program repair that filters out patches that only look right', 'Accuracy of static analysis and type checkers', 'Compiler optimizations and checking that two programs are equivalent']
        },
        deliverables: {
          zh: ['编译器 / 分析工具原型', '按时间切分、防泄漏的基准集', '等价性证明或最小反例', '可复现的实验包'],
          en: ['Compiler or analysis tool prototype', 'Leak-proof, time-split benchmark', 'Equivalence proof or smallest counterexample', 'Reproducible experiment kit']
        },
        redLines: {
          zh: ['只能用 bug 被修复之前的代码和信息，不能“穿越”去看答案', '补丁不能靠删测试、删断言来通过', '用多种方法交叉验证补丁没有改变原有行为'],
          en: ['Only code and information from before the fix may be used—no looking ahead', 'Patches can’t pass by deleting tests or assertions', 'Several methods cross-check that a patch doesn’t change existing behavior']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想研究怎么用静态分析帮自动修 bug 的工具过滤掉假补丁，必须锁定修复之前的代码版本（研究方向：se-pl）。先写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: I want to study how static analysis can help automatic bug-fixing tools filter out fake patches, using only the code from before each fix (field: se-pl). Give me a proposal to approve first.'
        }
      },
      {
        id: 'sec-privacy',
        icon: 'lock',
        tint: 'red',
        shortLabel: { zh: '安全与隐私', en: 'Security' },
        title: { zh: '安全与隐私', en: 'Security & Privacy' },
        tagline: {
          zh: '先说清楚“防的是谁”，再请一个完全了解防御细节的攻击者来试；所有攻击实验都在断网的本地环境里进行。',
          en: 'First spell out who you’re defending against, then test with an attacker who knows every detail of the defense—always offline, on your own machine.'
        },
        typicalTasks: {
          zh: ['低误报的入侵检测和异常检测', '保护隐私的机器学习与数据发布', '漏洞挖掘，以及防御机制到底有没有效'],
          en: ['Intrusion and anomaly detection with very few false alarms', 'Privacy-preserving machine learning and data release', 'Finding vulnerabilities and testing whether defenses really work']
        },
        deliverables: {
          zh: ['防御 / 检测原型', '安全性证明或最小绕过案例', '离线可复现的评测包', '防御效果复核报告'],
          en: ['Defense or detection prototype', 'Security proof or smallest bypass', 'Offline, reproducible evaluation kit', 'Defense effectiveness review']
        },
        redLines: {
          zh: ['必须先写清楚威胁模型：攻击者知道什么、能做什么', '要用了解防御细节的“自适应攻击”测试，不能只拿老攻击凑数', '所有攻击实验在本地隔离环境运行，不碰真实系统'],
          en: ['Write the threat model first: what the attacker knows and can do', 'Test with adaptive attacks that know the defense—not just old ones', 'Every attack runs in an isolated local environment, never on real systems']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想研究在误报率极低（0.1%）时，怎么从系统日志里发现入侵；先定义清楚攻击者的能力，并且只在本地离线环境里验证（研究方向：sec-privacy）。先写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: I want to study detecting intrusions from system logs at a very low false-alarm rate (0.1%). Define the attacker’s capabilities clearly and test only offline on my machine (field: sec-privacy). Give me a proposal to approve first.'
        }
      },
      {
        id: 'theory-algo',
        icon: 'sigma',
        tint: 'orange',
        shortLabel: { zh: '理论与算法', en: 'Theory' },
        title: { zh: '理论与算法', en: 'Theory & Algorithms' },
        tagline: {
          zh: '证明要能被机器检查，不留“显然可得”的跳步；猜想先用小规模穷举找找反例。',
          en: 'Proofs a machine can check, with no “clearly it follows” gaps—and conjectures tested for counterexamples on small cases first.'
        },
        typicalTasks: {
          zh: ['在线算法的竞争比上下界', '近似算法和复杂度分析的紧性', '用 SAT / SMT 求解器搜索极端反例'],
          en: ['Competitive-ratio bounds for online algorithms', 'Tightness of approximation and complexity results', 'Searching for extreme counterexamples with SAT/SMT solvers']
        },
        deliverables: {
          zh: ['机器可检查的证明或最小反例', '相关理论综述', '极端实例对拍实验包', '定理推导草稿'],
          en: ['Machine-checked proof or smallest counterexample', 'Survey of related theory', 'Extreme-case test kit', 'Draft of the derivations']
        },
        redLines: {
          zh: ['证明里不允许留跳步（例如 Lean / Coq 中的 sorry）', '先用小规模穷举检验猜想，再花力气去证明', '不用“删掉模块看效果”这种不适合理论研究的做法凑结论'],
          en: ['No gaps in proofs (such as `sorry` in Lean or Coq)', 'Check conjectures on small cases before investing in a proof', 'No “remove a module and see” experiments where they don’t fit theory work']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想研究带容量限制的在线二分图匹配，看竞争比的界能不能更紧，先用 Z3 在小规模上找极端反例（研究方向：theory-algo）。先写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: I want to see whether the competitive-ratio bounds for capacitated online bipartite matching can be tightened, starting with a Z3 search for extreme counterexamples on small cases (field: theory-algo). Give me a proposal to approve first.'
        }
      },
      {
        id: 'hci-empirical',
        icon: 'people',
        tint: 'green',
        shortLabel: { zh: '人机交互', en: 'HCI' },
        title: { zh: '人机交互与实证研究', en: 'HCI & Empirical Studies' },
        tagline: {
          zh: '绝不让 AI 扮演真人受试者！没有伦理审批时，改用开源社区里的真实记录做研究。',
          en: 'Never lets an AI pretend to be a human participant. Without ethics approval, it studies real records from open-source communities instead.'
        },
        typicalTasks: {
          zh: ['开发者怎么使用 AI 编程工具', '自动化机器人对团队协作的影响', '基于真实行为数据的软件工程实证分析'],
          en: ['How developers use AI coding tools', 'How bots affect collaboration on a team', 'Empirical software engineering from real activity data']
        },
        deliverables: {
          zh: ['基于真实数据的实证分析', '系统性文献综述', '去掉个人信息的数据集', '统计分析复现脚本'],
          en: ['Empirical analysis of real data', 'Systematic literature review', 'De-identified dataset', 'Reproducible statistics scripts']
        },
        redLines: {
          zh: ['绝不用大模型冒充人类受试者', '数据按时间点锁定，不使用“未来”的数据', '报告效应有多大，并对多次检验做校正'],
          en: ['Never use a language model as a stand-in for human participants', 'Data is fixed at a point in time—no “future” data', 'Report effect sizes and correct for multiple comparisons']
        },
        starterPrompt: {
          zh: '/swarm 启动 eureka-research-swarm：我想用开源项目里真实的代码审查记录，研究自动评审机器人发言太频繁时，开发者会不会开始忽略它（研究方向：hci-empirical）。先写一份开题方案给我确认。',
          en: '/swarm start eureka-research-swarm: Using real code-review records from open-source projects, I want to study whether developers start ignoring a review bot once it comments too often (field: hci-empirical). Give me a proposal to approve first.'
        }
      }
    ],

    /* ------------------------------------------------------------------
     * Memory — two layers
     * ------------------------------------------------------------------ */
    wisdomData: {
      axes: [
        {
          id: '01-see-big-from-small',
          shortLabel: { zh: '先做小测试', en: 'Test small' },
          title: { zh: '动手之前，先用小测试找准问题', en: 'Before changing anything, find the real problem with a small test' },
          tactics: [
            {
              id: 'M-01',
              triggers: ['P0', 'P1'],
              title: { zh: '先花 5–10 分钟，找出真正的瓶颈', en: 'Spend 5–10 minutes finding the real bottleneck' },
              coreAction: {
                zh: '改方案之前，先跑一个几分钟就能出结果的小测试，把时间或误差拆开来看，找到占了七成以上问题的那个地方再动手。',
                en: 'Before changing anything, run a test that finishes in minutes, break down where the time or error goes, and only then fix the part causing 70% or more of the problem.'
              },
              sharpQuestion: {
                zh: '我要改的这个地方，真的是测出来的大头，还是凭感觉猜的？',
                en: 'Is the thing I’m about to change actually the measured culprit, or just a hunch?'
              },
              quickProbe: {
                zh: '抽几十个典型样本，分段计时或者按误差分组，看最大的那个问题是不是占了七成以上。',
                en: 'Take a few dozen typical samples, time each stage or group the errors, and check the biggest cause is over 70%.'
              },
              antiDogma: {
                zh: '如果整个流程几秒钟就能跑完，直接看全量数据就行，不用专门做一个缩小版。',
                en: 'If the whole thing runs in seconds, just look at all the data—no need for a miniature version.'
              }
            },
            {
              id: 'M-02',
              triggers: ['P0', 'P1', 'P2'],
              title: { zh: '别只看平均分，去看最差的那 5%', en: 'Don’t just read the average—study the worst 5%' },
              coreAction: {
                zh: '平均分会把真正的毛病藏起来。把表现最差的 5% 样本拎出来，逐个看输入、输出和中间过程，找到真正的原因。',
                en: 'Averages hide real problems. Pull out the worst 5% of cases and look at their inputs, outputs and intermediate steps one by one.'
              },
              sharpQuestion: {
                zh: '最差的那几个例子，是数据脏了、碰到了边界情况，还是方法本身就处理不了？',
                en: 'Are the worst cases bad data, edge cases, or something the method fundamentally can’t handle?'
              },
              quickProbe: {
                zh: '按误差从大到小排序，导出最差的 10 个，看看它们有没有共同点。',
                en: 'Sort by error, export the worst 10, and look for a common pattern.'
              },
              antiDogma: {
                zh: '先确认最差的样本不是标错的数据，别为了迁就几条错数据把正常情况改坏了。',
                en: 'Make sure they aren’t simply mislabeled first—don’t break the normal cases to fit a few bad labels.'
              }
            },
            {
              id: 'M-03',
              triggers: ['P1', 'P2'],
              title: { zh: '放大之前，先在 1% 和 5% 的规模上试试', en: 'Before scaling up, try 1% and then 5%' },
              coreAction: {
                zh: '小测试有效之后，别一下子跳到完整实验。先在 1% 和 5% 两个规模上连着跑，确认效果没有缩水，时间和内存也没有暴涨。',
                en: 'Once the small test works, don’t jump straight to the full run. Try 1% and 5% first to confirm the gain holds and time and memory don’t explode.'
              },
              sharpQuestion: {
                zh: '规模从 1% 变成 5% 时，效果稳住了吗？多花的时间还在可以接受的范围吗？',
                en: 'Going from 1% to 5%, did the gain hold? Is the extra time still acceptable?'
              },
              quickProbe: {
                zh: '用同一组随机种子跑两个规模，比较效果和耗时的变化趋势。',
                en: 'Run both sizes with the same seeds and compare how the gain and the runtime change.'
              },
              antiDogma: {
                zh: '有些规律只有在大规模时才会出现。小规模的结果噪声大，要等波动稳定下来再下结论。',
                en: 'Some effects only show up at scale. Small runs are noisy—wait for the variation to settle before deciding.'
              }
            }
          ]
        },
        {
          id: '02-cross-domain-transfer',
          shortLabel: { zh: '跨界借招', en: 'Borrow ideas' },
          title: { zh: '去别的领域找现成的好办法', en: 'Borrow proven fixes from other fields' },
          tactics: [
            {
              id: 'M-04',
              triggers: ['P0', 'P1', 'STALLED'],
              title: { zh: '去掉行话，写成“因为 A → 出现 B → 用 C 解决”', en: 'Drop the jargon: “because A → B happens → C fixes it”' },
              coreAction: {
                zh: '把专业术语全部去掉，用大白话写出问题的结构，再拿着这个结构，去其他领域找同样的问题是怎么解决的。',
                en: 'Strip out every field-specific term, write the problem’s structure in plain words, and then look for how other fields solved the same structure.'
              },
              sharpQuestion: {
                zh: '去掉所有术语之后，这个问题最根本的矛盾是什么？',
                en: 'With every term removed, what is the core conflict?'
              },
              quickProbe: {
                zh: '写一句不含任何本领域术语的话来描述问题，再用它去经验库里搜索其他领域的类似经验。',
                en: 'Describe the problem in one sentence with no field terms, and search the knowledge base for similar lessons from other fields.'
              },
              antiDogma: {
                zh: '借的是解决问题的思路，而不是生搬硬套别人的名词和比喻。',
                en: 'Borrow the underlying move, not someone else’s vocabulary or metaphors.'
              }
            },
            {
              id: 'M-05',
              triggers: ['P0', 'P1', 'STALLED'],
              title: { zh: '把症状归纳成通用病因，去老行当里找现成解法', en: 'Turn the symptom into a general cause and look for old, proven fixes' },
              coreAction: {
                zh: '本领域的论文都看遍了还是卡住，就把症状概括成通用的问题（比如冷热不均、长尾、抖动），去系统、编译器、经典算法里找几十年前就解决过的办法。',
                en: 'If your own field’s papers don’t help, describe the symptom in general terms—uneven load, long tails, jitter—and look in systems, compilers or classic algorithms for fixes that are decades old.'
              },
              sharpQuestion: {
                zh: '在完全不相关的工程领域里，前人是怎么用很小的代价解决同样问题的？',
                en: 'How did people in an unrelated engineering field solve the same problem cheaply?'
              },
              quickProbe: {
                zh: '挑一个外领域的经典办法，只保留核心部分，在小测试上试 10 分钟。',
                en: 'Pick one classic technique from outside, keep only its core, and try it for 10 minutes on a small test.'
              },
              antiDogma: {
                zh: '如果本领域就有简单直接的办法还没试过，先把它试透。',
                en: 'If there’s a simple fix in your own field you haven’t fully tried, try that first.'
              }
            },
            {
              id: 'M-06',
              triggers: ['P1', 'P2'],
              title: { zh: '借过来之前，先检查 3 个“水土不服”的地方', en: 'Before borrowing, check three ways it might not fit' },
              coreAction: {
                zh: '把别处的好办法搬过来之前，逐一检查：数据够不够密集、办法本身的开销会不会太大、运行的时候能不能提前拿到它需要的信息。',
                en: 'Before importing a technique, check: is the data dense enough, is the technique’s own overhead too high, and is the information it needs really available while running?'
              },
              sharpQuestion: {
                zh: '原来场景里理所当然的条件，在我这里还成立吗？',
                en: 'Do the conditions it took for granted still hold here?'
              },
              quickProbe: {
                zh: '单独测一下新办法自身的开销占总时间多少，以及只用运行时能拿到的信息时，还剩多少效果。',
                en: 'Measure the new technique’s own overhead, and how much benefit remains when it only gets information available at runtime.'
              },
              antiDogma: {
                zh: '离线处理能看到全部数据，但千万别把这些全局信息偷偷带进在线评测里。',
                en: 'Offline processing can see everything—never let that global view leak into an online evaluation.'
              }
            }
          ]
        },
        {
          id: '03-fierce-self-falsification',
          shortLabel: { zh: '先找反例', en: 'Prove it wrong' },
          title: { zh: '主动找反例，错路越早放弃越好', en: 'Look for ways you’re wrong—early' },
          tactics: [
            {
              id: 'M-07',
              triggers: ['P0', 'P1', 'P2'],
              title: { zh: '每个新想法，都要和“最无聊的解释”比一比', en: 'Pit every new idea against the most boring explanation' },
              coreAction: {
                zh: '觉得新想法有效时，马上找一个最朴素的对手（比如只是多用了点算力、多做了点平滑），在同样的预算下比一比。',
                en: 'When a new idea seems to work, immediately find the most boring rival—maybe it just used more compute or a bit more smoothing—and compare them on the same budget.'
              },
              sharpQuestion: {
                zh: '把我花哨的设计全删掉，只给对手同样的资源，它是不是也能提高这么多？',
                en: 'If I deleted my clever design and just gave the baseline the same resources, would it improve as much?'
              },
              quickProbe: {
                zh: '做一个耗时和容量都一样的朴素版本，看新想法能不能明显赢过它。',
                en: 'Build a plain version with equal time and capacity, and see whether the idea clearly beats it.'
              },
              antiDogma: {
                zh: '比较时，双方的预算和调参力度要一样，别拿调了十遍的新方法去比用默认参数的对手。',
                en: 'Give both sides the same budget and tuning effort—don’t compare a heavily tuned method to a default baseline.'
              }
            },
            {
              id: 'M-08',
              triggers: ['P1', 'P2'],
              title: { zh: '先做那个能一锤定音的“找茬实验”', en: 'Run the experiment that could prove you wrong first' },
              coreAction: {
                zh: '不要先跑顺风顺水的验证实验。先设计一个“想法对就会赢、想法错就会输”的刁钻场景，错的路越早放弃越省钱。',
                en: 'Don’t start with the friendly experiment. Design a tricky case the idea only wins if it’s right—the sooner a wrong path ends, the cheaper.'
              },
              sharpQuestion: {
                zh: '有没有一个 10 分钟的小实验，一旦失败，就能说明我的核心假设不成立？',
                en: 'Is there a 10-minute experiment that, if it fails, shows my core assumption is wrong?'
              },
              quickProbe: {
                zh: '写下和预期相反的判断条件，立刻跑最小的找茬实验；不达预期就换路。',
                en: 'Write down the opposite prediction, run the smallest test right away, and switch paths if it fails.'
              },
              antiDogma: {
                zh: '放弃之前，先确认不是代码里写反了符号或者读错了维度。',
                en: 'Before giving up, make sure it isn’t a flipped sign or a misread dimension in the code.'
              }
            },
            {
              id: 'M-09',
              triggers: ['P1', 'P2', 'STALLED'],
              title: { zh: '连简单例子都跑不通，那是 bug，不能说成“负结果”', en: 'If it fails on a toy example, it’s a bug—not a negative result' },
              coreAction: {
                zh: '如果方法在极简的玩具数据上都学不会，或者对比的基线连官方分数都复现不出来，就当作实现错误回去查，不能包装成“这个方向不行”。',
                en: 'If the method can’t even fit a toy dataset, or the baseline doesn’t match its published score, treat it as an implementation bug—don’t present it as “this direction doesn’t work.”'
              },
              sharpQuestion: {
                zh: '我的代码在一定能过的小例子上拿满分了吗？参数、数值范围、随机种子都对齐了吗？',
                en: 'Does my code ace the toy example it should trivially pass? Are the parameters, value ranges and seeds all lined up?'
              },
              quickProbe: {
                zh: '用 10 条固定样本做一次“必过测试”，看损失有没有正常下降，基线分数是否正常。',
                en: 'Run a must-pass test on 10 fixed samples: does the loss go down, and does the baseline score look normal?'
              },
              antiDogma: {
                zh: '只有简单测试全通过、基线正常、复核也没问题，结果还是没有提升，才算真正的负结果。',
                en: 'It’s a real negative result only when toy tests pass, the baseline is healthy, review finds nothing—and there’s still no gain.'
              }
            }
          ]
        },
        {
          id: '04-break-deadlocks',
          shortLabel: { zh: '卡住换角度', en: 'Get unstuck' },
          title: { zh: '卡住了，就换个角度', en: 'When stuck, change the angle' },
          tactics: [
            {
              id: 'M-10',
              triggers: ['STALLED', 'P2'],
              title: { zh: '同一个地方卡了两轮，就质疑一条“默认规矩”', en: 'Stuck twice in the same spot? Question an unwritten rule' },
              coreAction: {
                zh: '连续两轮修补都没有进展时，停下来，把大家默认遵守、从没人质疑过的规矩列出来，挑最可疑的一条反过来试试。',
                en: 'After two rounds of patching with no progress, stop. List the rules everyone follows without question, and try reversing the most suspicious one.'
              },
              sharpQuestion: {
                zh: '以前的方法都不敢动的那条规矩，在今天的数据和硬件下还一定成立吗？',
                en: 'Does the rule every past method respected still hold with today’s data and hardware?'
              },
              quickProbe: {
                zh: '把一条默认做法反过来（比如“共享”改成“分组”，“加锁”改成“批量”），做一次小规模对比。',
                en: 'Flip one default—shared becomes partitioned, locking becomes batching—and run a small comparison.'
              },
              antiDogma: {
                zh: '有些规矩是物理或数学上的硬限制，反过来之前先确认它不是。',
                en: 'Some rules are hard physical or mathematical limits—check that it isn’t one first.'
              }
            },
            {
              id: 'M-11',
              triggers: ['STALLED', 'P2'],
              title: { zh: '正面攻不动，就换一个发力点', en: 'If the head-on approach stalls, push somewhere else' },
              coreAction: {
                zh: '主模块怎么改都没用的时候，换个发力点：把输入数据清理干净、只预测“和粗略估计之间的差值”，或者把重复的计算挪到离线去做。',
                en: 'If changing the main module doesn’t help, push elsewhere: clean up the inputs, predict only the difference from a rough estimate, or move repeated work offline.'
              },
              sharpQuestion: {
                zh: '能不能先把 80% 简单、确定的部分剥离出去，只让核心模块处理最难的那 20%？',
                en: 'Can the easy, predictable 80% be handled first, leaving the core to focus on the hard 20%?'
              },
              quickProbe: {
                zh: '主模块保持不变，只换输入或者预测目标，跑一轮看看上限有没有松动。',
                en: 'Keep the main module as it is, change only the input or the target, and see if the ceiling moves.'
              },
              antiDogma: {
                zh: '离线预处理花的时间和存储空间，也要算进总成本里。',
                en: 'Count the time and storage of offline preprocessing in the total cost.'
              }
            },
            {
              id: 'M-12',
              triggers: ['P1', 'P2', 'STALLED'],
              title: { zh: '压不下去的异常尖峰，干脆拿来当分流开关', en: 'Can’t smooth out the spikes? Use them as a switch' },
              coreAction: {
                zh: '某种波动怎么都压不下去时，别再硬压了，把它当成免费的信号：平稳的走快速通道，异常的走专门处理的慢通道。',
                en: 'If a spike won’t go away, stop fighting it and use it as a free signal: steady traffic takes the fast lane, spiky traffic a dedicated slow lane.'
              },
              sharpQuestion: {
                zh: '这个让我头疼的尖峰，是不是正好标出了哪些情况简单、哪些情况难？',
                en: 'Is the spike that bothers me actually marking which cases are easy and which are hard?'
              },
              quickProbe: {
                zh: '把有尖峰和没尖峰的样本分开统计，看用它来分流，能不能明显削平最差情况。',
                en: 'Split samples by spike vs. no spike and check whether routing on it clearly flattens the worst case.'
              },
              antiDogma: {
                zh: '判断走哪条通道的计算本身必须很轻，别让这个开关比主路还贵。',
                en: 'The switch itself must be cheap—never more expensive than the main path.'
              }
            }
          ]
        },
        {
          id: '05-simplify-and-find-limits',
          shortLabel: { zh: '赢了做减法', en: 'Simplify' },
          title: { zh: '赢了之后做减法，并诚实写出边界', en: 'After a win, simplify—and be honest about the limits' },
          tactics: [
            {
              id: 'M-13',
              triggers: ['P2', 'P3'],
              title: { zh: '赢了之后不再加补丁，而是逐个删零件', en: 'After a win, remove parts instead of adding more' },
              coreAction: {
                zh: '一旦超过最强的对手，就不要再往上堆补丁刷分了。反过来，逐个拆掉辅助的部分，直到少了任何一个都会明显变差为止。',
                en: 'Once you beat the strongest rival, stop stacking patches. Remove helper parts one at a time until taking out anything else clearly hurts.'
              },
              sharpQuestion: {
                zh: '这套赢了的方案里，哪些顺手加上的东西，删掉其实也没影响？',
                en: 'Which of the bits added along the way could go without any real loss?'
              },
              quickProbe: {
                zh: '在开发集上逐个关掉非核心的部分做对比，没有明显贡献的一律删掉。',
                en: 'On the development set, switch off non-core parts one by one; delete any that don’t clearly help.'
              },
              antiDogma: {
                zh: '删什么，必须在开发集上决定，绝不能看着最终测试集的分数来挑。',
                en: 'Decide on the development set—never by looking at final test-set scores.'
              }
            },
            {
              id: 'M-14',
              triggers: ['P2', 'P3'],
              title: { zh: '主动把方案逼到失效，诚实写出它的边界', en: 'Push the method until it breaks—and say where' },
              coreAction: {
                zh: '别只报喜不报忧。主动加噪声、换数据分布、砍资源，把最好的方案逼到失效，然后在报告里写清楚：在什么条件下有效，超过哪条线就会失效。',
                en: 'Don’t only report good news. Add noise, shift the data, cut resources until the best method fails—then state clearly where it works and where it stops working.'
              },
              sharpQuestion: {
                zh: '别人在什么极端条件下用我的方法会失灵，甚至不如旧方法？临界点在哪里？',
                en: 'Under what extreme conditions would my method fail, or lose to the old one? Where’s the tipping point?'
              },
              quickProbe: {
                zh: '设轻、中、重三档压力各跑一轮，记下优势消失或者排名反转的那个点。',
                en: 'Run light, medium and heavy stress, and note the point where the advantage disappears or flips.'
              },
              antiDogma: {
                zh: '写清楚失效边界不是自曝其短，反而是审稿人最信任的部分。',
                en: 'Stating the limits isn’t a weakness—it’s the part reviewers trust most.'
              }
            },
            {
              id: 'M-15',
              triggers: ['P1', 'P2'],
              title: { zh: '几行公式能算清的，就别塞一个黑盒模型', en: 'If a few lines of math can do it, skip the black box' },
              coreAction: {
                zh: '只要一个子问题能用简单的统计量、阈值或者公式直接算出来，就不要塞进一个难调、又耗资源的复杂模型。',
                en: 'If a sub-problem can be solved with a simple statistic, threshold or formula, don’t plug in a complex model that’s hard to tune and costly to run.'
              },
              sharpQuestion: {
                zh: '把这个复杂模块换成三行能解释清楚的公式，精度差多少，速度能快多少？',
                en: 'If this complex module were three lines of explainable math, how much accuracy would be lost—and how much speed gained?'
              },
              quickProbe: {
                zh: '写一个不需要训练的简单公式替代它，同场比较精度和最差情况下的表现。',
                en: 'Replace it with a simple, training-free formula and compare accuracy and worst-case behavior side by side.'
              },
              antiDogma: {
                zh: '问题确实很复杂、简单公式已经被证明不够用时，再上学习型的模块。',
                en: 'Reach for a learned module when the problem really is complex and simple formulas have been shown to fall short.'
              }
            }
          ]
        },
        {
          id: '06-research-taste-and-alignment',
          shortLabel: { zh: '品味与取舍', en: 'Taste' },
          title: { zh: '筛掉伪创新，尊重研究者的取舍', en: 'Filter out fake novelty; respect the researcher’s taste' },
          tactics: [
            {
              id: 'M-16',
              triggers: ['P0', 'P1'],
              title: { zh: '花大钱之前，先扮演三个挑刺的角色', en: 'Before spending big, play three critics' },
              coreAction: {
                zh: '正式开跑之前，先轮流扮演三个角色挑毛病：一个挑理论漏洞，一个算隐藏成本，一个专门抓作弊。',
                en: 'Before the expensive run, take turns as three critics: one hunting for theory gaps, one for hidden costs, one for cheating.'
              },
              sharpQuestion: {
                zh: '如果我是最挑剔的审稿人，一眼能看出哪里对比不公平、哪里偷看了信息？',
                en: 'If I were the harshest reviewer, where would I spot an unfair comparison or leaked information?'
              },
              quickProbe: {
                zh: '逐项检查：有没有信息泄漏、双方资源是否一样、和最相近的开源方法到底差在哪里。',
                en: 'Check each item: any information leaks, equal resources on both sides, and how it truly differs from the closest open-source method.'
              },
              antiDogma: {
                zh: '挑刺是为了提前堵漏洞。三关都过了就去跑实验，别陷入空谈。',
                en: 'Critique is for plugging holes early. Once all three pass, go run it—don’t get stuck talking.'
              }
            },
            {
              id: 'M-17',
              triggers: ['P0', 'P2'],
              title: { zh: '发现只是老办法换了个名字，立刻放弃', en: 'If it’s an old idea with a new name, drop it' },
              coreAction: {
                zh: '查重之后，如果发现自己的想法和已有方法算的是同一个东西、改的是同一个位置，只是名字不一样，就果断放弃，不凑数。',
                en: 'If, after checking, your idea computes the same thing in the same place as an existing method under a different name, drop it—don’t pad the paper.'
              },
              sharpQuestion: {
                zh: '把名字和符号都换成大白话，我的做法和前人的代码有没有实质区别？',
                en: 'In plain words, with names and symbols removed, is my approach really different from existing code?'
              },
              quickProbe: {
                zh: '和最相近的开源代码对照：用到的输入、核心计算、作用的位置，逐项比一比。',
                en: 'Compare with the closest open-source code: inputs, core computation and where it applies, item by item.'
              },
              antiDogma: {
                zh: '如果是借用经典方法解决了一个全新的瓶颈、而且提升明显，如实注明出处就好。',
                en: 'If a classic method solves a genuinely new bottleneck with a clear gain, just credit the source.'
              }
            },
            {
              id: 'M-18',
              triggers: ['P0', 'P2', 'P3'],
              title: { zh: '排序方案时，把研究者的偏好放在第一位', en: 'When ranking options, put the researcher’s preferences first' },
              coreAction: {
                zh: '回顾研究者在开题和每次选择时表现出来的偏好：喜欢简单快速、理论保证，还是工程落地？排序方案时优先照顾这些偏好。',
                en: 'Look back at the researcher’s choices at kickoff and at every decision: simple and fast, strong theory, or real-world throughput? Rank options with that in mind.'
              },
              sharpQuestion: {
                zh: '现在排第一的方案，真的符合研究者以前表达过的取舍吗？',
                en: 'Does the top option really match the trade-offs the researcher has shown before?'
              },
              quickProbe: {
                zh: '翻看历史决策记录，核对新方案的取舍和过去的偏好是否一致。',
                en: 'Check the decision history to see whether the new option’s trade-offs match past choices.'
              },
              antiDogma: {
                zh: '照顾偏好不等于迎合错误的假设。数据说走不通，就要如实汇报。',
                en: 'Respecting taste doesn’t mean going along with a wrong assumption. If the data says no, say so.'
              }
            }
          ]
        }
      ],

      layer2: {
        pyramid: [
          {
            tier: 'L1',
            path: 'MANIFEST.md + index.json',
            title: { zh: '总目录', en: 'Index' },
            zh: '几毫秒内就能找到和当前问题相关的经验，不需要联网。',
            en: 'Finds relevant lessons in milliseconds, offline.'
          },
          {
            tier: 'L2',
            path: '02-knowledge-base/<field>/_domain-map.md',
            title: { zh: '方向地图', en: 'Field map' },
            zh: '每个研究方向有哪些常见问题、常见课题。',
            en: 'The common problems and topics in each field.'
          },
          {
            tier: 'L3',
            path: '<field>/<topic>/_overview.md',
            title: { zh: '课题概览', en: 'Topic overview' },
            zh: '同类课题里哪些做法被验证过、对手水平如何、常见的坑在哪里。',
            en: 'What has worked on similar topics, how strong the baselines are, and where people trip up.'
          },
          {
            tier: 'L4',
            path: 'KB-xxxx cards',
            title: { zh: '经验卡片', en: 'Lesson cards' },
            zh: '每张卡片都写明：在什么条件下成立，什么时候会失效。',
            en: 'Each card states when the lesson holds and when it stops holding.'
          }
        ],
        deadEndBadges: [
          {
            code: 'THEORETICAL_DEAD_END',
            badge: { zh: '原理上走不通', en: 'Impossible in principle' },
            desc: {
              zh: '违背了理论上限或基本规律。以后的项目不要换个说法再试一次。',
              en: 'Breaks a theoretical limit. Future projects shouldn’t retry it under a new name.'
            }
          },
          {
            code: 'DATA_OR_EVAL_TRAP',
            badge: { zh: '数据或评测的陷阱', en: 'Data or evaluation trap' },
            desc: {
              zh: '比如信息“穿越”、重复样本、指标算错，造成了虚假的提升。',
              en: 'Leaks, duplicate samples or miscomputed metrics that create fake gains.'
            }
          },
          {
            code: 'ENV_OR_CONFIG_PITFALL',
            badge: { zh: '环境或配置的坑', en: 'Setup or config pitfall' },
            desc: {
              zh: '比如编译选项不一致、驱动版本不对，造成的“假问题”。',
              en: 'Fake problems caused by mismatched compiler flags, driver versions and the like.'
            }
          }
        ],
        freshnessAndUpgrade: [
          {
            icon: 'clock',
            tint: 'orange',
            badge: { zh: '180 天', en: '180 days' },
            title: { zh: '旧经验会提醒重新验证', en: 'Old lessons get re-checked' },
            desc: {
              zh: '超过 180 天没被验证过的经验会被标上“待复查”。AI 用之前要先查查新文献，或者做一个 5 分钟的小实验，确认还成立才继续用。',
              en: 'Lessons not confirmed for 180 days are marked “needs re-check.” Before using one, the AI checks recent papers or runs a 5-minute test to make sure it still holds.'
            }
          },
          {
            icon: 'refresh',
            tint: 'blue',
            badge: { zh: '约 1 秒', en: '~1 second' },
            title: { zh: '启动时自动检查更新', en: 'Checks for updates on launch' },
            desc: {
              zh: '大约 1 秒内检查有没有新版本，没网也不会报错。选择升级之后，会自动接着刚才的任务继续，不用重新输入。',
              en: 'Checks for a new version in about a second, and stays quiet if you’re offline. After you upgrade, it picks up right where it left off—no retyping.'
            }
          }
        ],
        diagnostics: {
          summary: {
            zh: '平时完全安静，不占用任何 AI 额度。如果是插件本身出了问题（而不是实验正常失败），会自动生成一份去掉隐私信息的诊断报告，方便你反馈。',
            en: 'Silent day to day, using no AI credits. If the plugin itself misbehaves—as opposed to an experiment failing normally—it writes a diagnostic report with private details removed, ready to share.'
          },
          dimensions: [
            { code: 'D1', zh: '几个角色同时改文件时的冲突', en: 'Conflicts when roles edit at once' },
            { code: 'D2', zh: '安全拦截出错或误拦', en: 'Guard errors or false blocks' },
            { code: 'D3', zh: 'AI 和规则反复拉锯', en: 'AI and rules going back and forth' },
            { code: 'D4', zh: '后台程序掉线，或者光说不做', en: 'Workers crashing or stalling' },
            { code: 'D5', zh: '每轮结束后自动修正状态', en: 'State auto-repaired after each turn' },
            { code: 'D6', zh: '工具崩溃时留下兜底记录', en: 'Fallback record when a tool crashes' },
            { code: 'D7', zh: '配置文件版本对不上', en: 'Config version mismatches' },
            { code: 'D8', zh: 'AI 主动上报的问题', en: 'Problems the AI reports itself' }
          ]
        }
      }
    },

    /* ------------------------------------------------------------------
     * Supported tools
     * ------------------------------------------------------------------ */
    hosts: [
      {
        id: 'antigravity',
        name: 'Google Antigravity',
        badge: { zh: '原生支持 /swarm', en: 'Native /swarm support' },
        wakeCommand: { zh: '/swarm 启动 eureka-research-swarm：<你的研究课题>', en: '/swarm start eureka-research-swarm: <your research topic>' },
        stickyNote: {
          zh: '同一个对话里只要启动一次，之后都会记住。升级后会自动开一个新对话接着做。',
          en: 'Start once per conversation and it remembers. After an upgrade it opens a new conversation and carries on.'
        },
        decisionUx: {
          zh: '需要你决定时，会弹出可以直接点选的 A / B / C 选项卡。',
          en: 'When it needs you, it shows A / B / C options you can click.'
        },
        zeroTrustArch: {
          zh: '每个角色在独立的工作副本里干活；越权写文件会被拦下，万一漏过去也会自动恢复。',
          en: 'Each role works in its own copy. Out-of-bounds writes are blocked, and anything that slips through is rolled back.'
        }
      },
      {
        id: 'claude',
        name: 'Claude Code',
        badge: { zh: '后台长期运行', en: 'Long-running background session' },
        wakeCommand: { zh: '/eureka-research-swarm:swarm <你的研究课题>', en: '/eureka-research-swarm:swarm <your research topic>' },
        stickyNote: {
          zh: '调用一次之后，整场对话都会记住（包括上下文被压缩之后）。用 eureka claude 启动的话，升级后能在同一个终端里自动重启。',
          en: 'Call it once and the whole conversation remembers—even after the context is compacted. Launch with “eureka claude” and upgrades restart in the same terminal.'
        },
        decisionUx: {
          zh: '用 Claude Code 自带的方向键菜单让你选。',
          en: 'Uses Claude Code’s built-in arrow-key menu.'
        },
        zeroTrustArch: {
          zh: '每次写文件、执行命令之前都会检查权限；交差时还会核对是不是真的做完了。',
          en: 'Checks permissions before every file write and command, and verifies the work is really finished at sign-off.'
        }
      },
      {
        id: 'codex',
        name: 'OpenAI Codex CLI',
        badge: { zh: '拦截越权补丁和命令', en: 'Guards patches and commands' },
        wakeCommand: { zh: '$eureka-research-swarm <你的研究课题>', en: '$eureka-research-swarm <your research topic>' },
        stickyNote: {
          zh: '整场会话只需要输入一次 $eureka-research-swarm。用 eureka codex 启动，可以在升级后自动重启、继续。',
          en: 'Type $eureka-research-swarm once per session. Launch with “eureka codex” to restart and continue automatically after upgrades.'
        },
        decisionUx: {
          zh: '用 Codex 自带的提问功能，或者列出 A / B / C 选项后把输入框交还给你。',
          en: 'Asks through Codex’s own prompt, or lists A / B / C options and hands the input back to you.'
        },
        zeroTrustArch: {
          zh: 'Codex 修改文件、执行命令的每一种途径都会被检查。',
          en: 'Every way Codex can edit files or run commands is checked.'
        }
      },
      {
        id: 'gemini',
        name: 'Gemini CLI',
        badge: { zh: '独立扩展，不改全局设置', en: 'Separate extension, global settings untouched' },
        wakeCommand: { zh: '/eureka-research-swarm <你的研究课题>', en: '/eureka-research-swarm <your research topic>' },
        stickyNote: {
          zh: '作为独立扩展安装，不会改你的全局设置。用 eureka gemini 启动，升级后可以接着做。',
          en: 'Installs as its own extension without touching your global settings. Launch with “eureka gemini” to continue after upgrades.'
        },
        decisionUx: {
          zh: '列出 A / B / C 选项并说明利弊，然后等你回复。',
          en: 'Lists A / B / C options with pros and cons, then waits for your reply.'
        },
        zeroTrustArch: {
          zh: '工具执行前检查权限，每轮结束后核对文件有没有被越权修改。',
          en: 'Checks permissions before tools run, and verifies files after every turn.'
        }
      },
      {
        id: 'cursor',
        name: 'Cursor',
        badge: { zh: '自动选择运行方式', en: 'Picks the right mode for you' },
        wakeCommand: { zh: '/eureka-research-swarm <你的研究课题>', en: '/eureka-research-swarm <your research topic>' },
        stickyNote: {
          zh: '在聊天面板里启动一次就会一直记住；插件升级后自动生效，不用重启。',
          en: 'Start once in the chat panel and it remembers; upgrades take effect without a restart.'
        },
        decisionUx: {
          zh: '在聊天面板里给出 A / B / C 选项并暂停，下一条回复“选 A”就能继续。',
          en: 'Posts A / B / C options in chat and pauses—reply “A” to continue.'
        },
        zeroTrustArch: {
          zh: '电脑上装了命令行工具就在后台多进程运行，否则用 Cursor 自带的子代理；两种方式都有写入锁。',
          en: 'Runs as background processes if the CLI is installed, otherwise uses Cursor’s own subagents—both with write locks.'
        }
      },
      {
        id: 'vscode',
        name: 'VS Code Copilot',
        badge: { zh: '通过 MCP 集成', en: 'Integrated via MCP' },
        wakeCommand: { zh: '/eureka-research-swarm <你的研究课题>', en: '/eureka-research-swarm <your research topic>' },
        stickyNote: {
          zh: '自动保持“研究助理”的身份，并记住正在等你决定的事项。',
          en: 'Keeps the research assistant’s role and any decisions waiting on you, automatically.'
        },
        decisionUx: {
          zh: '在 Copilot Chat 里给出 A / B / C 选项并交还输入框；AI 不能替你选。',
          en: 'Shows A / B / C options in Copilot Chat and hands the input back—the AI can’t choose for you.'
        },
        zeroTrustArch: {
          zh: '写文件之前拦截越权操作，合并结果时再自动检查并恢复。',
          en: 'Blocks out-of-bounds writes, then checks and restores again when results are merged.'
        }
      },
      {
        id: 'windsurf',
        name: 'Windsurf',
        badge: { zh: '写代码前就拦截', en: 'Blocks before code is written' },
        wakeCommand: { zh: '/eureka-research-swarm <你的研究课题>', en: '/eureka-research-swarm <your research topic>' },
        stickyNote: {
          zh: '升级时会留一张 15 分钟内有效的交接单，不用重新输入研究背景。',
          en: 'Upgrades leave a handoff note valid for 15 minutes, so you don’t retype your background.'
        },
        decisionUx: {
          zh: '在 Cascade 面板里给出简短的 A / B / C 选项，等你决定。',
          en: 'Shows short A / B / C options in the Cascade panel and waits for you.'
        },
        zeroTrustArch: {
          zh: '越权写代码会被直接阻止，交接时还会再核对一遍文件。',
          en: 'Out-of-bounds code writes are stopped outright, and files are checked again at handoff.'
        }
      },
      {
        id: 'opencode',
        name: 'OpenCode',
        badge: { zh: '守卫插件', en: 'Guard plugin' },
        wakeCommand: { zh: '调用 eureka-research-swarm：<你的研究课题>', en: 'Use eureka-research-swarm: <your research topic>' },
        stickyNote: {
          zh: '用自然语言点名启用一次后，整个会话都会记住；平时写代码的对话不受影响。',
          en: 'Mention it by name once and the session remembers; your regular coding chats aren’t affected.'
        },
        decisionUx: {
          zh: '给出 A / B / C 方案和利弊，然后把输入交还给你。',
          en: 'Gives A / B / C options with trade-offs and hands the input back.'
        },
        zeroTrustArch: {
          zh: '专门的守卫插件实时拦截越权修改，并能自动恢复。',
          en: 'A guard plugin blocks out-of-bounds edits in real time, with automatic rollback.'
        }
      },
      {
        id: 'roo',
        name: 'Roo Code / Cline',
        badge: { zh: '按角色限制可改的文件', en: 'Per-role file permissions' },
        wakeCommand: { zh: '调用 eureka-research-swarm：<你的研究课题>', en: 'Use eureka-research-swarm: <your research topic>' },
        stickyNote: {
          zh: '和其他工具共用同一套技能包和进度，换工具也不会丢进度。',
          en: 'Shares the same skills and progress with your other tools—switch tools without losing your place.'
        },
        decisionUx: {
          zh: '在对话里给出 A / B / C 选项或经验总结，等你确认。',
          en: 'Posts A / B / C options or lesson summaries in chat and waits for you.'
        },
        zeroTrustArch: {
          zh: '给每个内置角色设定只能改哪些文件，交接时再核对一遍。',
          en: 'Sets exactly which files each built-in role may change, and checks again at handoff.'
        }
      }
    ],

    aiInstallPrompt: {
      zh: [
        '请帮我安装（或升级）Eureka Research Swarm。按下面 4 步来做，最后用简单的中文告诉我结果：',
        '',
        '1. 把最新版下载到一个单独的文件夹（不要改动我当前项目里的任何文件）：',
        '   如果 `~/.eureka-research-swarm-src` 还不存在，运行：',
        '   `git clone https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git ~/.eureka-research-swarm-src`',
        '   如果已经存在，运行：',
        '   `git -C ~/.eureka-research-swarm-src pull --ff-only origin main`',
        '',
        '2. 读一下最新的说明（不要凭记忆猜版本）：',
        '   `~/.eureka-research-swarm-src/plugin/plugin.json`、`README.md` 和 `plugin/skills/eureka-research-swarm/SKILL.md`。',
        '',
        '3. 安装并自检：',
        '   在 `~/.eureka-research-swarm-src` 里运行 `node install.mjs`；如果我当前打开了一个项目，再运行 `node install.mjs --workspace "<当前项目的绝对路径>"`。',
        '   然后运行 `node install.mjs --doctor`，确认所有检查都是 `[PASS]`。我以前积累的经验库和结果报告都会保留。',
        '',
        '4. 告诉我：装好的版本号、自检结果，以及在我现在用的这个工具里，怎么用一句话开始一个课题。请各给一个例子：需要我确认的普通模式，和可以挂机过夜的全自动模式。'
      ].join('\n'),

      en: [
        'Please install (or upgrade) Eureka Research Swarm. Follow these 4 steps, then tell me the result in plain English:',
        '',
        '1. Download the latest version into its own folder (don’t touch any files in my current project):',
        '   If `~/.eureka-research-swarm-src` doesn’t exist yet, run:',
        '   `git clone https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git ~/.eureka-research-swarm-src`',
        '   If it already exists, run:',
        '   `git -C ~/.eureka-research-swarm-src pull --ff-only origin main`',
        '',
        '2. Read the current docs (don’t guess the version from memory):',
        '   `~/.eureka-research-swarm-src/plugin/plugin.json`, `README.md` and `plugin/skills/eureka-research-swarm/SKILL.md`.',
        '',
        '3. Install and self-check:',
        '   Inside `~/.eureka-research-swarm-src`, run `node install.mjs`. If I have a project open, also run `node install.mjs --workspace "<absolute path of the current project>"`.',
        '   Then run `node install.mjs --doctor` and confirm every check shows `[PASS]`. My existing knowledge base and results reports are kept.',
        '',
        '4. Tell me the installed version, the self-check result, and how to start a project with one sentence in the tool I’m using right now. Give one example for the normal mode where I approve key steps, and one for fully automatic overnight mode.'
      ].join('\n')
    },

    cliInstallCommands: {
      zh: [
        '# 1) 下载最新版（只需要 Node.js 20+ 和 Git）',
        'git clone https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git ~/.eureka-research-swarm-src || git -C ~/.eureka-research-swarm-src pull --ff-only origin main',
        '',
        '# 2) 安装：自动找到你电脑上的 AI 工具并配置好',
        'cd ~/.eureka-research-swarm-src && node install.mjs',
        '',
        '# 3) 自检：确认一切正常',
        'node install.mjs --doctor'
      ].join('\n'),

      en: [
        '# 1) Download the latest version (needs only Node.js 20+ and Git)',
        'git clone https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git ~/.eureka-research-swarm-src || git -C ~/.eureka-research-swarm-src pull --ff-only origin main',
        '',
        '# 2) Install: finds the AI tools on your computer and sets them up',
        'cd ~/.eureka-research-swarm-src && node install.mjs',
        '',
        '# 3) Self-check: make sure everything works',
        'node install.mjs --doctor'
      ].join('\n')
    }
  };

  deepFreeze(DATA);

  if (typeof window !== 'undefined') {
    window.EUREKA_SHOWCASE_DATA = DATA;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.EUREKA_SHOWCASE_DATA = DATA;
  }
})();
