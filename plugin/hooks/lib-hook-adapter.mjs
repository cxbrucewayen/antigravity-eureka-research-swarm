/**
 * Universal 8-Host Hook Protocol Sniffer & Dialect Encoder/Decoder (v2.0).
 *
 * Supported dialects (`--host <dialect>` + automatic stdin JSON structure sniffing):
 *   - `antigravity` (default fallback; 100% native Antigravity 2.0 compatibility)
 *   - `claude`      (Anthropic Claude Code CLI: PreToolUse / Stop / SubagentStop)
 *   - `codex`       (OpenAI Codex CLI: PreToolUse incl. multi-file `apply_patch` / Stop / SubagentStop)
 *   - `gemini`      (Google Gemini CLI: BeforeTool / AfterAgent, pure JSON stdout)
 *   - `cursor`      (Cursor IDE: preToolUse / beforeFileEdit / stop / subagentStop)
 *   - `vscode`      (VS Code Copilot: PreToolUse / Stop / SubagentStop)
 *   - `windsurf`    (Windsurf Cascade: pre_write_code -> exit 2 + stderr on deny)
 *   - `opencode`    (OpenCode plugin bridge: args.filePath | path)
 */
import { baseShardRole, isPlainObject, pluginSlug } from './lib-swarm-scope.mjs';

export const SUPPORTED_HOST_DIALECTS = new Set([
  'antigravity',
  'claude',
  'codex',
  'gemini',
  'cursor',
  'vscode',
  'windsurf',
  'opencode',
]);

const HOST_DIALECT_ALIASES = new Map([
  ['agy', 'antigravity'],
  ['google-antigravity', 'antigravity'],
  ['claude-code', 'claude'],
  ['claudecode', 'claude'],
  ['openai-codex', 'codex'],
  ['codex-cli', 'codex'],
  ['gemini-cli', 'gemini'],
  ['vscode-copilot', 'vscode'],
  ['copilot', 'vscode'],
  ['github-copilot', 'vscode'],
  ['cascade', 'windsurf'],
]);

export function normalizeHostDialect(rawHost) {
  if (typeof rawHost !== 'string' || !rawHost.trim()) return null;
  const clean = rawHost.trim().toLowerCase();
  if (SUPPORTED_HOST_DIALECTS.has(clean)) return clean;
  if (HOST_DIALECT_ALIASES.has(clean)) return HOST_DIALECT_ALIASES.get(clean);
  return null;
}

/**
 * Extracts explicit `--host <dialect>` from process argv (supports `--host foo` and `--host=foo`).
 */
export function parseHostFlag(argv = process.argv.slice(2)) {
  if (!Array.isArray(argv)) return null;
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i] || '');
    if (arg === '--host' && typeof argv[i + 1] === 'string') {
      return normalizeHostDialect(argv[i + 1]);
    }
    if (arg.startsWith('--host=')) {
      return normalizeHostDialect(arg.slice('--host='.length));
    }
  }
  return null;
}

/**
 * Resolves active host dialect via:
 *   1. Explicit `--host <dialect>` CLI argument (or `options.host`)
 *   2. Payload JSON structural fingerprinting
 *   3. Default `'antigravity'` (guarantees 100% native Antigravity compatibility when `--host` is omitted)
 */
export function detectHostDialect(payload = {}, argv = process.argv.slice(2), explicitHost = null) {
  const fromArg = normalizeHostDialect(explicitHost) || parseHostFlag(argv);
  if (fromArg) return fromArg;

  if (!isPlainObject(payload)) return 'antigravity';

  // 1. Native Antigravity camelCase fingerprint
  if (
    isPlainObject(payload.toolCall) ||
    typeof payload.hookEventName === 'string' ||
    typeof payload.terminationReason === 'string' ||
    typeof payload.continuationActive === 'boolean' ||
    (typeof payload.conversationId === 'string' && !Array.isArray(payload.workspace_roots))
  ) {
    return 'antigravity';
  }

  // 2. Windsurf Cascade (`pre_write_code` / `post_cascade_response` / `tool_info`)
  if (
    payload.agent_action_name === 'pre_write_code' ||
    payload.agent_action_name === 'post_cascade_response' ||
    isPlainObject(payload.tool_info) ||
    typeof payload.trajectory_id === 'string'
  ) {
    return 'windsurf';
  }

  // 3. OpenCode (`tool.execute.before` / `sessionID` + `args`)
  if (
    payload.hook_event_name === 'tool.execute.before' ||
    payload.event === 'tool.execute.before' ||
    (typeof payload.sessionID === 'string' && (isPlainObject(payload.args) || typeof payload.tool === 'string')) ||
    (isPlainObject(payload.args) && typeof payload.args.filePath === 'string' && !payload.toolCall)
  ) {
    return 'opencode';
  }

  // 4. Google Gemini CLI (`BeforeAgent` / `BeforeTool` / `AfterAgent` / `prompt_response`)
  if (
    payload.hook_event_name === 'BeforeAgent' ||
    payload.hook_event_name === 'BeforeTool' ||
    payload.hook_event_name === 'AfterAgent' ||
    typeof payload.prompt_response === 'string'
  ) {
    return 'gemini';
  }

  // 5. Cursor IDE (`beforeSubmitPrompt` / `sessionStart` / `preToolUse` / `beforeFileEdit` / `stop` / `subagentStop` / `workspace_roots` / `loop_count`)
  if (
    payload.hook_event_name === 'beforeSubmitPrompt' ||
    payload.hook_event_name === 'sessionStart' ||
    payload.hook_event_name === 'preToolUse' ||
    payload.hook_event_name === 'beforeFileEdit' ||
    payload.hook_event_name === 'stop' ||
    payload.hook_event_name === 'subagentStop' ||
    Array.isArray(payload.workspace_roots) ||
    typeof payload.loop_count === 'number'
  ) {
    return 'cursor';
  }

  // 6. OpenAI Codex CLI (`apply_patch` or `turn_id` / `thread_id` on snake_case hook payload)
  if (
    payload.tool_name === 'apply_patch' ||
    ((typeof payload.turn_id === 'string' || typeof payload.thread_id === 'string') &&
      typeof payload.hook_event_name === 'string')
  ) {
    return 'codex';
  }

  // 7. Claude Code / VS Code Copilot (`UserPromptSubmit` / `SessionStart` / `PreToolUse` / `Stop` / `SubagentStop` / `tool_input`)
  if (
    payload.hook_event_name === 'UserPromptSubmit' ||
    payload.hook_event_name === 'SessionStart' ||
    payload.hook_event_name === 'PreToolUse' ||
    payload.hook_event_name === 'Stop' ||
    payload.hook_event_name === 'SubagentStop' ||
    isPlainObject(payload.tool_input) ||
    typeof payload.last_assistant_message === 'string' ||
    typeof payload.stop_hook_active === 'boolean'
  ) {
    return 'claude';
  }

  return 'antigravity';
}

function decodeQuotedOrEscapedPatchPath(rawToken) {
  if (typeof rawToken !== 'string') return '';
  let s = rawToken.trim();
  if (!s) return '';
  // Strip unified-diff trailing tab timestamp (`--- a/foo\t2026-12-06 00:00:00 +0000`) when unquoted
  if (!s.startsWith('"') && !s.startsWith("'")) {
    const tabIdx = s.indexOf('\t');
    if (tabIdx >= 0) s = s.slice(0, tabIdx).trim();
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const quoteChar = s[0];
    s = s.slice(1, -1);
    if (quoteChar === '"') {
      // Decode C/Git escape sequences including octal UTF-8 byte runs (`\344\270\255`)
      const bytes = [];
      let i = 0;
      const flushBytes = () => {
        if (bytes.length === 0) return '';
        const decoded = Buffer.from(bytes).toString('utf8');
        bytes.length = 0;
        return decoded;
      };
      let out = '';
      while (i < s.length) {
        if (s[i] === '\\' && i + 1 < s.length) {
          const next = s[i + 1];
          if (/[0-7]/.test(next)) {
            let oct = next;
            let step = 2;
            if (i + 2 < s.length && /[0-7]/.test(s[i + 2])) {
              oct += s[i + 2];
              step++;
              if (i + 3 < s.length && /[0-7]/.test(s[i + 3])) {
                oct += s[i + 3];
                step++;
              }
            }
            bytes.push(parseInt(oct, 8) & 0xff);
            i += step;
            continue;
          }
          if ((next === 'x' || next === 'X') && i + 3 < s.length && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 2, i + 4))) {
            bytes.push(parseInt(s.slice(i + 2, i + 4), 16) & 0xff);
            i += 4;
            continue;
          }
          if (next === 'u' && i + 5 < s.length && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
            out += flushBytes() + String.fromCharCode(parseInt(s.slice(i + 2, i + 6), 16));
            i += 6;
            continue;
          }
          out += flushBytes();
          const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\\': '\\', '"': '"' };
          out += Object.hasOwn(map, next) ? map[next] : next;
          i += 2;
          continue;
        }
        out += flushBytes() + s[i];
        i++;
      }
      out += flushBytes();
      s = out;
    }
  }
  return s.trim();
}

function expandPatchPathVariants(cleanedPath) {
  if (!cleanedPath || cleanedPath === '/dev/null' || cleanedPath === 'dev/null') return [];
  const variants = [cleanedPath];
  const abMatch = /^(?:\.\/)?[ab]\/(.+)$/.exec(cleanedPath);
  if (abMatch && abMatch[1] && abMatch[1] !== '/dev/null') {
    variants.push(abMatch[1]);
  }
  return variants;
}

function splitDiffGitPaths(restLine) {
  const s = String(restLine || '').trim();
  if (!s) return [];
  const tokens = [];
  let i = 0;
  while (i < s.length && tokens.length < 2) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    if (s[i] === '"' || s[i] === "'") {
      const q = s[i];
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\') {
          j += 2;
          continue;
        }
        if (s[j] === q) {
          j++;
          break;
        }
        j++;
      }
      tokens.push(s.slice(i, j));
      i = j;
    } else {
      let j = i;
      while (j < s.length && !/\s/.test(s[j])) j++;
      tokens.push(s.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

const MAX_PATCH_ADDED_CONTENT_CHARS = 262144;

function collectPatchAddedBody(lines, startIdx, mode) {
  let cursor = startIdx;
  if (mode === 'diff-git') {
    while (cursor < lines.length) {
      const l = lines[cursor];
      if (/^diff --git\s+/.test(l) || /^\*\*\*\s+(?:Add File|Update File|Delete File|Move to|End Patch)\b/.test(l)) {
        return undefined;
      }
      cursor++;
      if (/^\+\+\+\s+/.test(l)) break;
    }
  }
  const added = [];
  let totalChars = 0;
  for (let k = cursor; k < lines.length; k++) {
    const l = lines[k];
    if (/^\*\*\*\s+(?:Add File|Update File|Delete File|Move to|End Patch)\b/.test(l) || /^diff --git\s+/.test(l)) {
      break;
    }
    if (mode !== 'v4a' && /^---\s+.+/.test(l) && k + 1 < lines.length && /^\+\+\+\s+.+/.test(lines[k + 1])) {
      break;
    }
    if (mode !== 'v4a' && (/^@@\b/.test(l) || /^\\\s/.test(l))) {
      continue;
    }
    if (l.startsWith('+')) {
      const bodyLine = l.slice(1);
      totalChars += bodyLine.length + (added.length > 0 ? 1 : 0);
      if (totalChars > MAX_PATCH_ADDED_CONTENT_CHARS) return undefined;
      added.push(bodyLine);
    }
  }
  return added.length > 0 ? added.join('\n') : undefined;
}

/**
 * Extracts all target file operations from a Codex / OpenCode / Git `apply_patch` body.
 * Parses V4A headers (`*** Add|Update|Delete File:`, `*** Move to:`), `diff --git`,
 * `rename/copy from|to`, and unified diff `---` / `+++` headers, unquoting C-escaped paths
 * and emitting both raw and `a/`/`b/`-stripped path variants (`C6` / `QA-BUG-3`).
 */
export function extractApplyPatchPaths(rawPatchText) {
  if (typeof rawPatchText !== 'string' || !rawPatchText) return [];
  const results = [];
  const seen = new Set();

  const recordCandidate = (rawPath, op, normalizedTool, addedContent) => {
    const decoded = decodeQuotedOrEscapedPatchPath(rawPath);
    for (const filePath of expandPatchPathVariants(decoded)) {
      const dedupeKey = `${normalizedTool}::${filePath}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const item = {
        filePath,
        toolName: normalizedTool,
        appendMode: false,
        patchOp: op,
      };
      if (typeof addedContent === 'string') {
        item.addedContent = addedContent;
      }
      results.push(item);
    }
  };

  const lines = rawPatchText.split(/\r?\n/);
  let inHunk = false;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (/^@@\b/.test(line)) {
      inHunk = true;
      continue;
    }

    const v4a = /^\*\*\*\s+(Add File|Update File|Delete File|Move to):\s*(.+?)\s*$/.exec(line);
    if (v4a) {
      inHunk = false;
      const op = v4a[1];
      const addedBody = op === 'Add File' ? collectPatchAddedBody(lines, idx + 1, 'v4a') : undefined;
      recordCandidate(v4a[2], op, op === 'Add File' ? 'write_file' : 'edit_file', addedBody);
      continue;
    }

    const diffGit = /^diff --git\s+(.+)$/.exec(line);
    if (diffGit) {
      inHunk = false;
      const nextLines = lines.slice(idx + 1, idx + 6);
      const isNewFile = nextLines.some((nl) => /^new file mode\b/.test(nl) || /^---\s+\/?dev\/null\b/.test(nl));
      const addedBody = isNewFile ? collectPatchAddedBody(lines, idx + 1, 'diff-git') : undefined;
      for (const tok of splitDiffGitPaths(diffGit[1])) {
        recordCandidate(tok, isNewFile ? 'Add File' : 'Update File', isNewFile ? 'write_file' : 'edit_file', addedBody);
      }
      continue;
    }

    if (!inHunk) {
      const renOrCopy = /^(rename|copy)\s+(from|to)\s+(.+?)\s*$/.exec(line);
      if (renOrCopy) {
        recordCandidate(renOrCopy[3], `${renOrCopy[1]} ${renOrCopy[2]}`, 'edit_file');
        continue;
      }

      const unifiedMinus = /^---\s+(.+?)\s*$/.exec(line);
      const nextPlus = idx + 1 < lines.length ? /^\+\+\+\s+(.+?)\s*$/.exec(lines[idx + 1]) : null;
      if (unifiedMinus && nextPlus) {
        const oldDecoded = decodeQuotedOrEscapedPatchPath(unifiedMinus[1]);
        const isAdd = oldDecoded === '/dev/null' || oldDecoded === 'dev/null';
        const addedBody = isAdd ? collectPatchAddedBody(lines, idx + 2, 'unified') : undefined;
        if (!isAdd) recordCandidate(unifiedMinus[1], 'Update File', 'edit_file');
        recordCandidate(nextPlus[1], isAdd ? 'Add File' : 'Update File', isAdd ? 'write_file' : 'edit_file', addedBody);
        idx++;
      }
    }
  }
  return results;
}

function classifyWriteOrEditTool(rawToolName) {
  const t = String(rawToolName || '').trim().toLowerCase();
  if (
    t === 'edit_file' ||
    t === 'edit' ||
    t === 'multiedit' ||
    t === 'notebookedit' ||
    t === 'strreplace' ||
    t === 'replace' ||
    t === 'replace_string_in_file' ||
    t === 'editnotebook' ||
    t === 'patch' ||
    t === 'apply_patch' ||
    t === 'beforefileedit'
  ) {
    return 'edit_file';
  }
  return 'write_file';
}

const EXPLICIT_WRITE_TOOL_SET = new Set([
  'write',
  'edit',
  'multiedit',
  'notebookedit',
  'apply_patch',
  'patch',
  'write_file',
  'edit_file',
  'replace',
  'strreplace',
  'delete',
  'delete_file',
  'remove_file',
  'create_file',
  'replace_string_in_file',
  'multi_replace_string_in_file',
  'editnotebook',
  'rename',
  'move_file',
  'pre_write_code',
  'beforefileedit',
]);

/**
 * Extracts normalized Pre-Write target list `[{ filePath, toolName, appendMode }]`
 * across all 8 host protocols (including multi-file `apply_patch` and `MultiEdit`).
 */
export function extractPreWriteTargets(payload = {}, host = 'antigravity') {
  if (!isPlainObject(payload)) return [];
  const targets = [];
  const pushTarget = (filePath, toolName = 'write_file', appendMode = false) => {
    if (typeof filePath !== 'string') return;
    const trimmed = filePath.trim();
    if (!trimmed) return;
    targets.push({
      filePath: trimmed,
      toolName: classifyWriteOrEditTool(toolName),
      appendMode: Boolean(appendMode),
    });
  };

  // 1. Antigravity (`toolCall.args.Path`)
  if (isPlainObject(payload.toolCall)) {
    const tcName = String(payload.toolCall.name || '').trim().toLowerCase();
    if (tcName && !EXPLICIT_WRITE_TOOL_SET.has(tcName)) {
      return [];
    }
    const tcArgs = isPlainObject(payload.toolCall.args) ? payload.toolCall.args : {};
    const p = tcArgs.Path ?? tcArgs.file_path ?? tcArgs.path;
    if (typeof p === 'string' && p.trim()) {
      targets.push({
        filePath: p.trim(),
        toolName: String(payload.toolCall.name || 'write_file'),
        appendMode: Boolean(tcArgs.Append ?? tcArgs.append),
      });
      return targets;
    }
  }

  // Ignore non-write tools on hosts whose hook fires without a tool-name regex filter (e.g. Cursor `preToolUse` `Read`)
  const explicitToolField = String(payload.tool_name || payload.tool || '').trim().toLowerCase();
  if (explicitToolField && !EXPLICIT_WRITE_TOOL_SET.has(explicitToolField)) {
    return [];
  }

  const rawToolName = String(
    payload.tool_name || payload.tool || payload.agent_action_name || payload.hook_event_name || ''
  );

  // 2. Codex / OpenCode `apply_patch` extraction (`tool_input.command | input | patch`)
  const ti = payload.tool_input;
  const candidatePatchStrings = [];
  if (typeof ti === 'string') {
    candidatePatchStrings.push(ti);
  } else if (isPlainObject(ti)) {
    if (typeof ti.command === 'string') candidatePatchStrings.push(ti.command);
    else if (Array.isArray(ti.command)) candidatePatchStrings.push(ti.command.map(String).join('\n'));
    if (typeof ti.input === 'string') candidatePatchStrings.push(ti.input);
    if (typeof ti.patch === 'string') candidatePatchStrings.push(ti.patch);
    if (typeof ti.patchText === 'string') candidatePatchStrings.push(ti.patchText);
  }
  if (isPlainObject(payload.args)) {
    if (typeof payload.args.patch === 'string') candidatePatchStrings.push(payload.args.patch);
    if (typeof payload.args.patchText === 'string') candidatePatchStrings.push(payload.args.patchText);
    if (typeof payload.args.command === 'string') candidatePatchStrings.push(payload.args.command);
    else if (Array.isArray(payload.args.command)) candidatePatchStrings.push(payload.args.command.map(String).join('\n'));
  }
  if (typeof payload.patch === 'string') candidatePatchStrings.push(payload.patch);
  if (typeof payload.input === 'string') candidatePatchStrings.push(payload.input);

  if (
    rawToolName === 'apply_patch' ||
    rawToolName === 'patch' ||
    host === 'codex' ||
    candidatePatchStrings.some(
      (s) =>
        (s.includes('*** ') && /(?:Add|Update|Delete) File:|Move to:/.test(s)) ||
        /^diff --git\s+/m.test(s) ||
        (/^---\s+\S+/m.test(s) && /^\+\+\+\s+\S+/m.test(s))
    )
  ) {
    for (const patchStr of candidatePatchStrings) {
      for (const item of extractApplyPatchPaths(patchStr)) {
        targets.push(item);
      }
    }
  }

  // 3. Claude / VSCode / Cursor / Gemini `tool_input` (`file_path | path | notebook_path | filePath` + `edits[]`)
  if (isPlainObject(ti)) {
    const primary = ti.file_path ?? ti.path ?? ti.notebook_path ?? ti.filePath ?? ti.target_file;
    const appendFlag = Boolean(ti.append ?? ti.Append);
    if (typeof primary === 'string' && primary.trim()) {
      pushTarget(primary, rawToolName, appendFlag);
    }
    if (Array.isArray(ti.files)) {
      for (const f of ti.files) {
        if (typeof f === 'string') pushTarget(f, rawToolName, appendFlag);
        else if (isPlainObject(f)) pushTarget(f.file_path ?? f.path ?? f.filePath, rawToolName, appendFlag);
      }
    }
    if (Array.isArray(ti.edits)) {
      for (const ed of ti.edits) {
        if (isPlainObject(ed)) {
          const ep = ed.file_path ?? ed.path ?? ed.filePath;
          if (typeof ep === 'string' && ep.trim()) {
            pushTarget(ep, 'edit_file', false);
          }
        }
      }
    }
  }

  // 4. Windsurf (`tool_info.file_path`)
  if (isPlainObject(payload.tool_info)) {
    const wfPath = payload.tool_info.file_path ?? payload.tool_info.path;
    const edits = Array.isArray(payload.tool_info.edits) ? payload.tool_info.edits : [];
    const hasNonEmptyOld = edits.some((e) => isPlainObject(e) && typeof e.old_string === 'string' && e.old_string.length > 0);
    pushTarget(wfPath, hasNonEmptyOld ? 'edit_file' : 'write_file', false);
  }

  // 5. OpenCode (`args.filePath | path | file_path`)
  if (isPlainObject(payload.args)) {
    const ocPath = payload.args.filePath ?? payload.args.path ?? payload.args.file_path;
    pushTarget(ocPath, rawToolName || 'write_file', Boolean(payload.args.append));
  }

  // 6. Top-level fallback (`Cursor beforeFileEdit` or generic `{ file_path | filePath | path }`)
  if (targets.length === 0) {
    const topPath = payload.file_path ?? payload.filePath ?? payload.notebook_path ?? payload.path;
    if (typeof topPath === 'string' && topPath.trim()) {
      pushTarget(topPath, rawToolName || 'write_file', Boolean(payload.append));
    }
  }

  // Deduplicate while preserving strictest tool classification (`edit_file` wins over `write_file`)
  const byPath = new Map();
  for (const t of targets) {
    const prev = byPath.get(t.filePath);
    if (!prev) {
      byPath.set(t.filePath, t);
    } else if (t.toolName === 'edit_file') {
      byPath.set(t.filePath, t);
    }
  }
  return [...byPath.values()];
}

const SHELL_COMMAND_ARG_KEYS = ['command', 'cmd', 'CommandLine', 'commandLine', 'command_line', 'script'];

function coerceShellCommandValue(raw) {
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && raw.length > 0 && raw.every((x) => typeof x === 'string' || typeof x === 'number')) {
    return raw.map(String).join(' ').trim();
  }
  return '';
}

function pickShellCommandFrom(obj) {
  if (!isPlainObject(obj)) return '';
  for (const key of SHELL_COMMAND_ARG_KEYS) {
    if (!Object.hasOwn(obj, key)) continue;
    const val = coerceShellCommandValue(obj[key]);
    if (val) return val;
  }
  return '';
}

/**
 * Extracts the shell command string from a Bash / shell / run_command Pre-Tool hook payload across all
 * 8 host dialects (`tool_input.command`, Antigravity `toolCall.args.CommandLine`, Cursor `command`,
 * Windsurf `tool_info.command_line`, OpenCode `args.command`). Returns `''` for non-shell tools —
 * notably write/patch tools such as Codex `apply_patch`, whose `tool_input.command` is a patch body.
 */
export function extractPreBashCommand(payload = {}, host = 'antigravity') {
  if (!isPlainObject(payload)) return '';
  const toolNames = [payload.tool_name, payload.tool, payload.toolCall?.name]
    .filter((x) => typeof x === 'string' && x.trim())
    .map((x) => x.trim().toLowerCase());
  if (toolNames.some((t) => EXPLICIT_WRITE_TOOL_SET.has(t))) return '';

  if (isPlainObject(payload.toolCall)) {
    const fromToolCall = pickShellCommandFrom(payload.toolCall.args) || pickShellCommandFrom(payload.toolCall.arguments);
    if (fromToolCall) return fromToolCall;
  }
  const ti = payload.tool_input;
  if (typeof ti === 'string' && ti.trim() && toolNames.length > 0) return ti.trim();
  const fromToolInput = pickShellCommandFrom(ti);
  if (fromToolInput) return fromToolInput;
  const fromToolInfo = pickShellCommandFrom(payload.tool_info);
  if (fromToolInfo) return fromToolInfo;
  const fromArgs = pickShellCommandFrom(payload.args);
  if (fromArgs) return fromArgs;
  void host;
  return pickShellCommandFrom(payload);
}

const SUFFIX_TO_CANONICAL_ROLE = new Map([
  ['controller', 'res-controller'],
  ['res-controller', 'res-controller'],
  ['lead', 'res-lead'],
  ['res-lead', 'res-lead'],
  ['librarian', 'res-librarian'],
  ['res-librarian', 'res-librarian'],
  ['methodologist', 'res-methodologist'],
  ['res-methodologist', 'res-methodologist'],
  ['specialist', 'res-specialist'],
  ['res-specialist', 'res-specialist'],
  ['synthesizer', 'res-synthesizer'],
  ['res-synthesizer', 'res-synthesizer'],
  ['reviewer', 'res-reviewer'],
  ['res-reviewer', 'res-reviewer'],
  ['evolver', 'res-evolver'],
  ['res-evolver', 'res-evolver'],
  ['scheduler', 'res-scheduler'],
  ['res-scheduler', 'res-scheduler'],
  ['arch', 'fw-architect'],
  ['architect', 'fw-architect'],
  ['fw-architect', 'fw-architect'],
  ['dev', 'fw-developer'],
  ['developer', 'fw-developer'],
  ['fw-developer', 'fw-developer'],
  ['integrator', 'fw-integrator'],
  ['fw-integrator', 'fw-integrator'],
  ['reproducer', 'fw-reproducer'],
  ['fw-reproducer', 'fw-reproducer'],
  ['foundry', 'role-foundry'],
  ['role-foundry', 'role-foundry'],
  ['curator', 'res-curator'],
  ['res-curator', 'res-curator'],
  ['visualizer', 'res-visualizer'],
  ['res-visualizer', 'res-visualizer'],
  ['art-critic', 'res-art-critic'],
  ['res-art-critic', 'res-art-critic'],
  ['illustrator', 'res-illustrator'],
  ['res-illustrator', 'res-illustrator'],
  ['theorist', 'res-theorist'],
  ['res-theorist', 'res-theorist'],
  ['planner', 'lead-planner'],
  ['lead-planner', 'lead-planner'],
  ['producer', 'producer'],
  ['verifier', 'auditor'],
  ['auditor', 'auditor'],
]);

const DIRECT_EUREKA_ROSTER_ROLES = new Set([
  'res-controller',
  'res-lead',
  'res-librarian',
  'res-methodologist',
  'res-specialist',
  'res-synthesizer',
  'res-reviewer',
  'res-evolver',
  'res-scheduler',
  'fw-architect',
  'fw-developer',
  'fw-integrator',
  'fw-reproducer',
  'role-foundry',
  'res-curator',
  'res-visualizer',
  'res-art-critic',
  'res-illustrator',
  'res-theorist',
]);

/**
 * Maps Claude/Codex/Cursor/OpenCode `agent_type` (or explicit role token) to a canonical Eureka Swarm roster role.
 * Examples:
 *   - `"eureka-research-swarm-reviewer"`         -> `{ role: "res-reviewer", isCoordinator: false, matchedPlugin: true }`
 *   - `"eureka-research-swarm:ers-specialist-2"` -> `{ role: "res-specialist-2", isCoordinator: false, matchedPlugin: true }`
 *   - `"Explore"` (unrelated built-in subagent)  -> `{ role: null, isCoordinator: false, matchedPlugin: false }`
 */
export function normalizeAgentTypeToRole(rawAgentType, slug = pluginSlug()) {
  if (typeof rawAgentType !== 'string' || !rawAgentType.trim()) {
    return { role: null, isCoordinator: false, matchedPlugin: false };
  }
  let token = rawAgentType.trim().replace(/^@+/, '').toLowerCase();
  const normSlug = String(slug || 'eureka-research-swarm').trim().toLowerCase();

  let hasExplicitNamespace = false;
  if (token.includes(':')) {
    const [ns, rest] = token.split(':', 2);
    if (ns !== normSlug && ns !== 'ers' && !ns.startsWith(`${normSlug}-`)) {
      // Explicitly namespaced to a foreign plugin -> ignore!
      return { role: null, isCoordinator: false, matchedPlugin: false };
    }
    hasExplicitNamespace = true;
    token = rest;
  }

  if (
    token === normSlug ||
    token === `${normSlug}-swarm` ||
    token === `${normSlug}-coordinator` ||
    token === `${normSlug}-user-liaison` ||
    token === 'ers-coordinator' ||
    token === 'ers-user-liaison' ||
    token === 'user-liaison'
  ) {
    // Untrusted stdin `agent_type` must NEVER grant coordinator/liaison immunity (`C7`)
    return { role: null, isCoordinator: false, matchedPlugin: false };
  }
  if (
    hasExplicitNamespace &&
    (token === 'swarm' || token === 'coordinator' || token === 'orchestrator' || token === 'user-liaison')
  ) {
    return { role: null, isCoordinator: false, matchedPlugin: false };
  }

  if (token.startsWith(`${normSlug}-`)) {
    hasExplicitNamespace = true;
    token = token.slice(normSlug.length + 1);
  } else if (token.startsWith('ers-')) {
    hasExplicitNamespace = true;
    token = token.slice(4);
  }

  const shardMatch = /^(.+?)(-\d+)$/.exec(token);
  const baseToken = shardMatch ? shardMatch[1] : token;
  const shardSuffix = shardMatch ? shardMatch[2] : '';

  if (baseToken.startsWith('ext-') && /^ext-[a-z0-9][a-z0-9-]{1,19}$/.test(baseToken)) {
    return {
      role: `${baseToken}${shardSuffix}`,
      isCoordinator: false,
      matchedPlugin: true,
    };
  }

  if (DIRECT_EUREKA_ROSTER_ROLES.has(baseToken)) {
    return {
      role: `${baseToken}${shardSuffix}`,
      isCoordinator: false,
      matchedPlugin: true,
    };
  }

  if (hasExplicitNamespace && SUFFIX_TO_CANONICAL_ROLE.has(baseToken)) {
    const mappedBase = SUFFIX_TO_CANONICAL_ROLE.get(baseToken);
    return {
      role: `${mappedBase}${shardSuffix}`,
      isCoordinator: false,
      matchedPlugin: true,
    };
  }

  return { role: null, isCoordinator: false, matchedPlugin: false };
}

/**
 * Normalizes an explicit `EUREKA_SWARM_ROLE` env/option value.
 */
export function normalizeExplicitRoleEnv(rawRole, slug = pluginSlug()) {
  if (typeof rawRole !== 'string' || !rawRole.trim()) {
    return { role: null, isCoordinator: false, active: false };
  }
  const clean = rawRole.trim().replace(/^@+/, '').toLowerCase();
  const normSlug = String(slug || '').trim().toLowerCase();
  if (
    clean === 'coordinator' ||
    clean === 'orchestrator' ||
    clean === 'user-liaison' ||
    clean === `${normSlug}:user-liaison` ||
    clean === `${normSlug}-user-liaison` ||
    clean === 'ers:user-liaison' ||
    clean === 'ers-user-liaison'
  ) {
    return { role: null, isCoordinator: true, active: true };
  }
  const fromAgent = normalizeAgentTypeToRole(clean, slug);
  if (fromAgent.isCoordinator) {
    return { role: null, isCoordinator: true, active: true };
  }
  if (fromAgent.role) {
    return { role: fromAgent.role, isCoordinator: false, active: true };
  }
  const base = baseShardRole(clean);
  if (SUFFIX_TO_CANONICAL_ROLE.has(base)) {
    const shardSuffix = clean.slice(base.length);
    return { role: `${SUFFIX_TO_CANONICAL_ROLE.get(base)}${shardSuffix}`, isCoordinator: false, active: true };
  }
  return { role: clean, isCoordinator: false, active: true };
}

/**
 * Extracts normalized workspace `cwd` and session identifier across all 8 host hook payloads.
 */
export function extractHookCommonContext(payload = {}, argv = process.argv.slice(2), explicitHost = null) {
  const host = detectHostDialect(payload, argv, explicitHost);
  // Prioritize trusted `process.env.EUREKA_SWARM_CWD` over untrusted stdin `payload.cwd` (`C7` / `QA-BUG-3`)
  const rawCwd =
    (typeof process.env.EUREKA_SWARM_CWD === 'string' && process.env.EUREKA_SWARM_CWD.trim()) ||
    (typeof payload?.cwd === 'string' && payload.cwd.trim()) ||
    (Array.isArray(payload?.workspace_roots) && typeof payload.workspace_roots[0] === 'string' && payload.workspace_roots[0].trim()) ||
    (Array.isArray(payload?.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0].trim()) ||
    process.cwd();

  const threadId = typeof payload?.thread_id === 'string' ? payload.thread_id.trim() : '';
  const sessionId = String(
    payload?.conversationId ||
      payload?.session_id ||
      threadId ||
      payload?.conversation_id ||
      payload?.sessionID ||
      payload?.trajectory_id ||
      process.env.EUREKA_SWARM_SESSION_ID ||
      ''
  );
  const transcriptPath = String(payload?.transcriptPath || payload?.transcript_path || '');
  const agentType = String(payload?.agent_type || payload?.agent || payload?.subagent_type || '');

  return {
    host,
    cwd: rawCwd,
    sessionId,
    threadId,
    transcriptPath,
    agentType,
  };
}

/**
 * Encodes Pre-Write allow/deny verdict into the exact stdout/stderr/exitCode required by each host.
 */
export function encodePreWriteDecision(host, { allowed, reason = '' }) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const msg = String(reason || 'Blocked by Eureka Research Swarm ownership guard.');

  if (allowed) {
    switch (dialect) {
      case 'claude':
      case 'codex':
      case 'vscode':
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'gemini':
        return { stdout: '{}\n', stderr: '', exitCode: 0 };
      case 'cursor':
        return { stdout: '{"permission":"allow"}\n', stderr: '', exitCode: 0 };
      case 'windsurf':
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'opencode':
      case 'antigravity':
      default:
        return { stdout: '{"decision":"allow"}\n', stderr: '', exitCode: 0 };
    }
  }

  switch (dialect) {
    case 'claude':
    case 'codex':
    case 'vscode':
      return {
        stdout:
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: 'PreToolUse',
              permissionDecision: 'deny',
              permissionDecisionReason: msg,
            },
          }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'gemini':
      return {
        stdout: JSON.stringify({ decision: 'deny', reason: msg }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'cursor':
      return {
        stdout:
          JSON.stringify({
            permission: 'deny',
            user_message: msg,
            agent_message: msg,
          }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'windsurf':
      return {
        stdout: '',
        stderr: msg + '\n',
        exitCode: 2,
      };
    case 'opencode':
    case 'antigravity':
    default:
      return {
        stdout: JSON.stringify({ decision: 'deny', reason: msg }) + '\n',
        stderr: '',
        exitCode: 0,
      };
  }
}

/**
 * Extracts normalized Stop / SubagentStop / AfterAgent fields, including re-entry loop flags.
 */
export function normalizeStopInput(payload = {}, argv = process.argv.slice(2), explicitHost = null) {
  const ctx = extractHookCommonContext(payload, argv, explicitHost);
  const reentered =
    payload?.continuationActive === true ||
    payload?.stop_hook_active === true ||
    Number(payload?.loop_count ?? 0) >= 1 ||
    (ctx.host === 'cursor' && typeof payload?.status === 'string' && payload.status !== 'completed');

  const lastAssistantMessage =
    typeof payload?.last_assistant_message === 'string'
      ? payload.last_assistant_message
      : typeof payload?.prompt_response === 'string'
        ? payload.prompt_response
        : typeof payload?.assistant_message === 'string'
          ? payload.assistant_message
          : typeof payload?.response === 'string'
            ? payload.response
            : '';

  return {
    ...ctx,
    reentered,
    lastAssistantMessage,
    turnId: payload?.turn_id ? String(payload.turn_id) : '',
  };
}

/**
 * Encodes `evaluateStopContract` output (`{}` allow vs `{ decision: 'continue', reason }` block)
 * into each host's exact Stop / SubagentStop / AfterAgent protocol.
 */
export function encodeStopDecision(host, evalResult = {}) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const shouldBlock =
    Boolean(evalResult) &&
    (evalResult.decision === 'continue' || evalResult.decision === 'block' || evalResult.decision === 'deny') &&
    typeof evalResult.reason === 'string' &&
    evalResult.reason.length > 0;

  if (!shouldBlock) {
    switch (dialect) {
      case 'claude':
      case 'codex':
      case 'vscode':
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'gemini':
      case 'cursor':
      case 'antigravity':
      default:
        return { stdout: '{}\n', stderr: '', exitCode: 0 };
    }
  }

  const reason = evalResult.reason;
  switch (dialect) {
    case 'claude':
    case 'codex':
    case 'vscode':
      return {
        stdout: JSON.stringify({ decision: 'block', reason }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'gemini':
      return {
        stdout: JSON.stringify({ decision: 'deny', reason }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'cursor':
      return {
        stdout: JSON.stringify({ followup_message: reason }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'antigravity':
    default:
      return {
        stdout: JSON.stringify({ decision: 'continue', reason }) + '\n',
        stderr: '',
        exitCode: 0,
      };
  }
}

function coercePromptValue(raw) {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    const parts = [];
    for (const item of raw) {
      if (typeof item === 'string' && item) {
        parts.push(item);
      } else if (isPlainObject(item)) {
        const txt = typeof item.text === 'string' ? item.text : typeof item.content === 'string' ? item.content : '';
        if (txt) parts.push(txt);
      }
    }
    return parts.join('\n');
  }
  return '';
}

/**
 * Extracts normalized Pre-Prompt / SessionStart / PreInvocation / BeforeAgent context across all hosts.
 */
export function extractPromptHookContext(payload = {}, argv = process.argv.slice(2), explicitHost = null) {
  const ctx = extractHookCommonContext(payload, argv, explicitHost);
  const prompt = (
    coercePromptValue(payload?.prompt) ||
    coercePromptValue(payload?.lastUserInput) ||
    coercePromptValue(payload?.user_message) ||
    coercePromptValue(payload?.message) ||
    coercePromptValue(payload?.input) ||
    ''
  ).trim();

  const rawEvent = String(payload?.hook_event_name || payload?.hookEventName || '').trim();
  let hookEventName = rawEvent;
  if (!hookEventName) {
    if (ctx.host === 'antigravity') hookEventName = 'PreInvocation';
    else if (ctx.host === 'gemini') hookEventName = 'BeforeAgent';
    else if (ctx.host === 'cursor') hookEventName = 'beforeSubmitPrompt';
    else hookEventName = 'UserPromptSubmit';
  }

  const candidateKeys = [
    ctx.threadId,
    typeof payload?.conversationId === 'string' ? payload.conversationId : '',
    typeof payload?.session_id === 'string' ? payload.session_id : '',
    typeof payload?.conversation_id === 'string' ? payload.conversation_id : '',
    typeof payload?.sessionID === 'string' ? payload.sessionID : '',
    typeof payload?.trajectory_id === 'string' ? payload.trajectory_id : '',
    ctx.sessionId,
  ]
    .map((x) => String(x || '').trim())
    .filter((x) => x.length > 0 && x.length <= 256);

  return {
    ...ctx,
    prompt,
    hookEventName,
    sessionKeys: [...new Set(candidateKeys)],
  };
}

/**
 * Encodes Pre-Prompt / SessionStart / PreInvocation / BeforeAgent context injection into each host's wire schema.
 * Verified against Codex CLI (`codex.exe` strict `additionalProperties: false` schema), Claude Code CLI,
 * Antigravity `PreInvocation`, Gemini CLI `BeforeAgent`, Cursor IDE, and VS Code Copilot.
 */
export function encodePromptContextInjection(host, { inject = false, context = '', hookEventName = '' } = {}) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const msg = typeof context === 'string' ? context.trim() : '';

  if (!inject || !msg) {
    switch (dialect) {
      case 'claude':
      case 'codex':
      case 'vscode':
      case 'windsurf':
        return { stdout: '', stderr: '', exitCode: 0 };
      case 'cursor':
        return { stdout: '{"continue":true}\n', stderr: '', exitCode: 0 };
      case 'gemini':
      case 'opencode':
      case 'antigravity':
      default:
        return { stdout: '{}\n', stderr: '', exitCode: 0 };
    }
  }

  switch (dialect) {
    case 'claude':
    case 'codex':
    case 'vscode': {
      const wireEvent = hookEventName === 'SessionStart' ? 'SessionStart' : 'UserPromptSubmit';
      return {
        stdout:
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: wireEvent,
              additionalContext: msg,
            },
          }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    }
    case 'gemini': {
      const wireEvent = hookEventName === 'SessionStart' ? 'SessionStart' : 'BeforeAgent';
      return {
        stdout:
          JSON.stringify({
            hookSpecificOutput: {
              hookEventName: wireEvent,
              additionalContext: msg,
            },
          }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    }
    case 'cursor':
      return {
        stdout: JSON.stringify({ continue: true, additional_context: msg }) + '\n',
        stderr: '',
        exitCode: 0,
      };
    case 'windsurf':
      return { stdout: '', stderr: '', exitCode: 0 };
    case 'opencode':
    case 'antigravity':
    default:
      return {
        stdout:
          JSON.stringify({
            injectSteps: [{ systemMessage: { systemMessage: msg } }],
          }) + '\n',
        stderr: '',
        exitCode: 0,
      };
  }
}
