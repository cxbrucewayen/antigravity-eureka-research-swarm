/** Append-only per-project log, ordered by the board mutex (also used by dispatch).
 * Cold replay checks the chain against its committed length/digest. A long
 * lived process replays only appended bytes. The in-process projection is disposable.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicWriteJson, projectGuardDir } from './lib-swarm-scope.mjs';
import { createExperimentIndex } from './lib-candidate-lifecycle.mjs';

const caches = new Map();
const empty = createExperimentIndex().read;
const checksum = (previous, event) => createHash('sha256').update(previous).update(JSON.stringify(event)).digest('hex');
const dirFor = (root) => projectGuardDir(root, 'experiments');
const journalFile = (dir) => path.join(dir, 'events.jsonl');
const markFile = (dir) => path.join(dir, 'committed.json');

function stamp(file) {
  const st = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!st) return null;
  if (st.isSymbolicLink() || !st.isFile()) throw new Error('Unsafe journal file');
  return {
    identity: [st.dev, st.ino, st.birthtimeNs].join(':'),
    size: Number(st.size),
    modified: [st.mtimeNs, st.ctimeNs].join(':'),
  };
}

function remember(dir, cache) {
  caches.delete(dir);
  caches.set(dir, cache);
  if (caches.size > 8) caches.delete(caches.keys().next().value);
  return cache;
}

function fresh() {
  return { index: createExperimentIndex(), offset: 0, hash: '', head: 0 };
}

function replay(cache, file, stat, mark) {
  const data = Buffer.alloc(stat.size - cache.offset);
  const fd = fs.openSync(file, 'r');
  try {
    for (let n = 0; n < data.length; ) {
      const got = fs.readSync(fd, data, n, data.length - n, cache.offset + n);
      if (!got) throw new Error('Short read');
      n += got;
    }
  } finally {
    fs.closeSync(fd);
  }
  if (data.at(-1) !== 10) throw new Error('Incomplete event');
  let verified = mark.head === cache.head && mark.hash === cache.hash && mark.size === cache.offset;
  for (const line of data.toString('utf8').slice(0, -1).split('\n')) {
    const { hash, event } = JSON.parse(line);
    if (hash !== checksum(cache.hash, event)) throw new Error('Event checksum mismatch');
    cache.index.apply(event);
    cache.head = event.seq;
    cache.hash = hash;
    cache.offset += Buffer.byteLength(line) + 1;
    if (mark.head === cache.head && mark.hash === hash && mark.size === cache.offset) verified = true;
  }
  // A durable append can precede its watermark if the process exits between writes.
  if (!verified || cache.offset !== stat.size) throw new Error('Missing committed history');
}

function load(dir) {
  const file = journalFile(dir);
  try {
    const stat = stamp(file);
    const previous = caches.get(dir);
    if (!stat) {
      if (previous || stamp(markFile(dir))) throw new Error('Missing log');
      return null;
    }
    const sameFile = previous?.stat.identity === stat.identity;
    if (sameFile && stat.size === previous.offset && previous.stat.modified === stat.modified) return previous;
    const mark = JSON.parse(fs.readFileSync(markFile(dir), 'utf8'));
    const cache = sameFile && previous.offset < stat.size && mark.head >= previous.head ? previous : fresh();
    replay(cache, file, stat, mark);
    cache.stat = stat;
    return remember(dir, cache);
  } catch (cause) {
    caches.delete(dir);
    throw Object.assign(new Error('EXPERIMENT_LOG_DAMAGED: ' + cause.message, { cause }), {
      code: 'EXPERIMENT_LOG_DAMAGED',
    });
  }
}

export function readExperiments(root) {
  return load(dirFor(root))?.index.read || empty;
}

function append(dir, cache, event) {
  const file = journalFile(dir);
  const hash = checksum(cache.hash, event);
  const line = JSON.stringify({ event, hash }) + '\n';
  const commit = (head, size, hash) => atomicWriteJson(markFile(dir), { head, size, hash });
  if (!cache.head) commit(0, 0, '');
  const fd = fs.openSync(file, 'a', 0o600);
  try {
    fs.writeFileSync(fd, line);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  cache.index.apply(event);
  cache.offset += Buffer.byteLength(line);
  cache.stat = stamp(file);
  cache.head = event.seq;
  cache.hash = hash;
  commit(cache.head, cache.offset, hash);
  remember(dir, cache);
}

/** Must be called under withBoardLock. Prepare immutable content before the
 * short control admission edge; duplicate transitions never append a new event. */
export function recordExperimentUnlocked(root, { cmd, proof, actor, prepare, admit }) {
  const dir = dirFor(root);
  const cache = load(dir) || fresh();
  const { event, duplicate } = cache.index.plan(cmd, actor, proof);
  if (!duplicate) {
    prepare();
    event.time = new Date().toISOString();
    try {
      admit(() => append(dir, cache, event));
    } catch (err) {
      caches.delete(dir);
      throw err;
    }
  }
  return { event: structuredClone(event), duplicate, summary: cache.index.read.summary() };
}
