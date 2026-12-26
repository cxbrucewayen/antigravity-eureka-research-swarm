#!/usr/bin/env node
/**
 * Multi-Host Session-Sticky Swarm Auto-Recall Hook (`pre-prompt-sticky.mjs` v2.4.0).
 *
 * Zero external npm dependencies (Node.js >= 20 built-ins only).
 * Usage:
 *   `node pre-prompt-sticky.mjs [--host <codex|claude|antigravity|gemini|cursor|vscode>]` (stdin JSON)
 *
 * Wired to:
 *   - OpenAI Codex CLI : `UserPromptSubmit` + `SessionStart` (`resume|compact`)
 *   - Claude Code CLI  : `UserPromptSubmit` + `SessionStart` (`resume|compact`)
 *   - Antigravity 2.0  : `PreInvocation`
 *   - Google Gemini CLI: `BeforeAgent`
 *   - Cursor IDE       : `beforeSubmitPrompt` + `sessionStart`
 *   - VS Code Copilot  : `UserPromptSubmit`
 *
 * Fail-open guarantee: prompt submission hooks must NEVER block the user from chatting on malformed stdin
 * or transient I/O errors; any unexpected error safely emits the host's no-op empty response with exit 0.
 */
import {
  detectHostDialect,
  encodePromptContextInjection,
  parseHostFlag,
} from './lib-hook-adapter.mjs';
import { evaluatePrePromptSticky } from './lib-sticky-session.mjs';
import { extractPromptHookContext } from './lib-hook-adapter.mjs';
import { isDirectExecution, isPlainObject, resolveCanonicalProjectRoot } from './lib-swarm-scope.mjs';

function emitPromptResult(host, result) {
  const encoded = encodePromptContextInjection(host, result);
  if (encoded.stderr) process.stderr.write(encoded.stderr);
  if (encoded.stdout) process.stdout.write(encoded.stdout);
  if (encoded.exitCode !== 0) process.exit(encoded.exitCode);
}

if (isDirectExecution(import.meta.filename)) {
  let raw = '';
  const argv = process.argv.slice(2);
  const explicitHost = parseHostFlag(argv);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    raw += chunk;
  });
  process.stdin.on('end', async () => {
    let payload = {};
    try {
      payload = raw.trim() ? JSON.parse(raw) : {};
      if (!isPlainObject(payload)) payload = {};
      const host = detectHostDialect(payload, argv, explicitHost);
      const res = evaluatePrePromptSticky(payload, { argv, host });
      if (res.control?.action === 'resume') {
        const { ensureDetachedReactorDaemon } = await import('./lib-swarm-reactor.mjs');
        ensureDetachedReactorDaemon(resolveCanonicalProjectRoot(extractPromptHookContext(payload, argv, host).cwd || process.cwd()));
      }
      emitPromptResult(host, res);
    } catch {
      const fallbackHost = explicitHost || detectHostDialect(isPlainObject(payload) ? payload : {}, argv) || 'antigravity';
      emitPromptResult(fallbackHost, { inject: false });
    }
  });
}
