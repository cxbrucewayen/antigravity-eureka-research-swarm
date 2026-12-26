#!/usr/bin/env node
/**
 * Synthetic board-only comparison. No model, project state or network.
 * --texts emits the exact before/after strings for an optional offline tokenizer.
 */
import { formatWorkerContext, routeWorkerContext } from '../plugin/hooks/lib-context-router.mjs';

const member = { name: 'res-specialist-2', groupPrefix: 'res-specialist' };
const seed = [
  { agent: 'res-controller', kind: 'brief', text: '@res-specialist-2 Test insertion on the frozen parent. Keep seed=17.' },
  { agent: 'res-lead', text: '@all Use the same evaluation split and wall-time budget.' },
  { agent: 'res-reviewer', text: '@res-specialist Compare parent and champion separately. Report both deltas.' },
];
const cases = [
  ['quiet', seed],
  ['mixed', [...seed, ...Array.from({ length: 97 }, (_, i) => ({
    agent: 'res-evolver',
    text: `@${i % 13 ? 'res-reviewer' : 'res-specialist-2'} branch b${i}: parent delta=${(i / 17).toFixed(3)}, ` +
      `seed=17; inspect work/experiments/T1/r01/raw/b${i}/metrics.json and verify the same time limit.`,
  }))]],
  ['long-evidence', [...seed, {
    agent: 'res-controller',
    text: '@res-specialist-2 ' + Array.from({ length: 500 }, (_, i) =>
      `case=${i}, parent=${i % 401}, child=${i % 421}, time_ms=${120 + i % 12}`).join('\n'),
  }]],
];

const report = cases.map(([scenario, entries]) => {
  const messages = entries.map((m, i) => ({ ...m, seq: i + 1 }));
  const routed = routeWorkerContext(messages, member);
  const before = messages.filter(m => m.agent !== member.name).map(m => `[#${m.seq}] ${m.agent}: ${m.text}`).join('\n\n');
  const after = formatWorkerContext(routed, undefined, member.name);
  return {
    scenario, unread: entries.length, targeted: routed.length, charsBefore: before.length, charsAfter: after.length,
    ...(process.argv.includes('--texts') ? { before, after } : {}),
  };
});
console.log(JSON.stringify(report));
