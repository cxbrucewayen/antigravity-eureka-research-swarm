/** Deterministic, model-free routing. The board remains the source of full evidence. */
import { messageWakesTarget } from './lib-board-store.mjs';
import { formatDecisionPacket } from './lib-decision-packet.mjs';

const DEFAULT_BUDGET = 12000;

const RESULT_READERS = /^(?:res-(?:specialist|reviewer|evolver|dev)|fw-(?:developer|integrator|reproducer))(?:-\d+)?$/;

export function routeWorkerContext(messages, member) {
  const direct = messages.filter(m => messageWakesTarget(m, member.name, member.groupPrefix, true));
  if (!direct.length || !RESULT_READERS.test(member.name)) return direct;
  // Passive delivery only on a real wake. Never create a model turn for a score digest.
  const scores = [];
  for (let i = messages.length - 1; i >= 0 && scores.length < 3; i--) {
    const m = messages[i];
    if (m.kind === 'score' && !messageWakesTarget(m, member.name, member.groupPrefix, true)) scores.push(m);
  }
  return scores.length ? [...direct,...scores].sort((a,b) => a.seq - b.seq) : direct;
}

function priority(m) {
  if (m.kind === 'brief') return 4;
  if (m.kind === 'control' || m.kind === 'score' || m.kind === 'experiment') return 3;
  if (m.agent === 'user-liaison') return 2;
  if (m.kind === 'error' || m.escalate || m.done || /\b(?:[A-Z_]+_STATUS|VERDICT|EVOLVE_DECISION):/.test(m.text)) return 1;
  return 0;
}

function excerpt(text, size) {
  if (text.length <= size) return text;
  const front = Math.floor((size - 5) * 0.65);
  return text.slice(0, front) + ' […] ' + text.slice(-(size - front - 5));
}

export function formatWorkerContext(messages, budget = DEFAULT_BUDGET, target = '') {
  if (!messages.length || budget < 1) return '';
  const lines = messages.map(m => `[#${m.seq}] ${m.agent}: ${m.text}`);
  if (lines.reduce((n, line) => n + line.length + 2, 0) <= budget) return lines.join('\n\n');
  const indexes = messages.map((_, i) => i).sort((a, b) =>
    priority(messages[b]) - priority(messages[a]) || b - a);
  const filter = target ? `target:"${target}",` : '';
  const hint = `[Board excerpts #${messages[0].seq}–#${messages.at(-1).seq}; ${messages.length} targeted. Read full instructions/evidence via read_board({seqs:[...]}) or page read_board({${filter}since:${Number(messages[0].seq) - 1}}) before acting.]`;
  const selected = new Map();
  // Reserve space for a bounded reference list BEFORE allocating excerpts.
  const refBudget = Math.min(512, Math.floor(budget / 5));
  let left = budget - hint.length - refBudget - 2;
  for (let k = 0; k < indexes.length && left >= 96; k++) {
    const i = indexes[k];
    const allowance = Math.floor(left / Math.min(3, indexes.length - k));
    const line = excerpt(lines[i], allowance);
    selected.set(i, line);
    left -= line.length + 2;
  }
  // Never advance the delivery cursor silently over omitted rows.
  const omitted = messages.filter((_, i) => !selected.has(i)).map(m => m.seq);
  const refs = omitted.length ? `\n[Deferred: ${omitted.length} messages, seqs: ${omitted.slice(0, 24).join(',')}${omitted.length > 24 ? ',…' : ''}]` : '';
  const body = [...selected.keys()].sort((a, b) => a - b).map(i => selected.get(i)).join('\n\n');
  return (hint + '\n' + body + refs.slice(0, refBudget)).slice(0, budget);
}

/** Controller-only rendering path. Required current-round reports stay whole;
 * historical chatter is represented by deterministic sequence references. */
export function formatDecisionPacketContext(packet, budget = packet.budget, target = 'res-controller') {
  return formatDecisionPacket(packet, { budget, target });
}
