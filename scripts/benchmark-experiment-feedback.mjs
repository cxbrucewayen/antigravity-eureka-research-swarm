#!/usr/bin/env node
/** Offline fixture: real receipt -> reactor routing, no runners, network, or user workspace.
 * --texts includes exactly the board strings used to count tokens with a local tokenizer. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleReadBoard, handleSwarmAction } from '../plugin/hooks/swarm-mcp-server.mjs';
import { assertFeedbackCurrent } from '../plugin/hooks/lib-feedback-gate.mjs';
import { formatWorkerContext, routeWorkerContext } from '../plugin/hooks/lib-context-router.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ers-feedback-bench-'));
const cwd = path.join(tmp, 'workdir');
const texts = process.argv.includes('--texts');
const send = (experiment) => handleSwarmAction({ cwd, action: 'experiment', experiment });

function receipt(id, data) {
  const file = id + '-' + data.state + '.json';
  fs.writeFileSync(path.join(cwd, file), JSON.stringify(data));
  return send({ op: 'receipt', path: file });
}

function submit(id) {
  const key = { topic: 'T1', candidateId: id };
  const file = id + '.cpp';
  fs.writeFileSync(path.join(cwd, file), 'int ' + id + ' = 1;');
  send({ ...key, state: 'DRAFT', hypothesis: 'change insertion order' });
  const { sha256: sourceSha256 } = send({ ...key, state: 'FROZEN', path: file });
  const runId = 'local-' + id;
  send({ ...key, state: 'EVAL_QUEUED', evaluator: 'user-liaison', runId });
  send({ ...key, state: 'EVALUATING', runId });
  receipt(id, {
    ...key,
    sourceSha256,
    state: 'EVALUATED',
    runId,
    measurements: [{ site: 'local', samples: 80, score: 10 }],
  });
  send({ ...key, state: 'SUBMIT_READY' });
  const submitted = { ...key, sourceSha256, submissionId: 'official-' + id };
  receipt(id, { ...submitted, state: 'SUBMITTED' });
  return submitted;
}

function hotAdmissionUs() {
  for (let i = 0; i < 100; i++) assertFeedbackCurrent(cwd);
  const start = performance.now();
  for (let i = 0; i < 1000; i++) assertFeedbackCurrent(cwd);
  return +(performance.now() - start).toFixed(2); // ms per 1,000 calls == us per call
}

function sample(role, messages, onTask = false) {
  const task = { seq: 100, agent: 'res-controller', text: '@' + role + ' Check assumptions.' };
  const render = (rows) => formatWorkerContext(routeWorkerContext(rows, { name: role }), undefined, role);
  const ordinary = render(onTask ? [task] : []);
  const withFeedback = render(onTask ? [...messages, task] : messages);
  return { role, onTask, addedChars: withFeedback.length - ordinary.length, ...(texts ? { ordinary, withFeedback } : {}) };
}

try {
  fs.mkdirSync(cwd);
  process.env.SWARM_STATE_ROOT = path.join(tmp, 'state');
  const quietUs = hotAdmissionUs();
  const submissions = Array.from({ length: 8 }, (_, i) => submit('variant' + (i + 1)));
  // The eight submissions already exist before the delayed official batch arrives.
  const results = submissions.map((s, i) => receipt(s.candidateId, { ...s, state: 'SCORED', score: 10 + i }));
  const { messages } = handleReadBoard({ cwd, since: 0 });
  const sections = [
    sample('res-controller', messages),
    sample('res-reviewer', messages),
    sample('res-reviewer', messages, true),
    sample('res-illustrator', messages, true),
  ];
  for (const [i, row] of results.entries()) {
    send({
      topic: 'T1',
      candidateId: submissions[i].candidateId,
      state: 'ANALYZED',
      scoreSeq: row.seq,
      decision: 'adopt',
      reason: 'Update the best known score.',
    });
  }
  console.log(
    JSON.stringify({
      events: send({ op: 'queue', limit: 1 }).head,
      boardNotices: messages.length,
      sections,
      admissionUs: { quiet: quietUs, replayed: hotAdmissionUs() },
    })
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
}
