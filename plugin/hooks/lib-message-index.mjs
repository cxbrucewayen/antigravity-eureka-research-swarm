/**
 * Process-local JSONL tail index. No sidecar to lock or rebuild after a crash.
 * Published rows are immutable. Only advance the byte checkpoint past a newline;
 * a complete final JSON object without LF remains visible but is parsed again on append.
 */
import fs from 'node:fs';
import path from 'node:path';

const indexes = new Map();
const MAX_BOARDS = 8;
const SAMPLE = 96;

function bytes(fd, from, length) {
  const data = Buffer.alloc(length);
  let n = 0;
  while (n < length) {
    const count = fs.readSync(fd, data, n, length - n, from + n);
    if (!count) throw new Error('Message file changed during read');
    n += count;
  }
  return data;
}

function newIndex() {
  return { rows: [], offset: 0, committed: 0, sorted: true, head: 0, size: 0, needsLF: false };
}

function add(index, line) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
  const seq = Number(msg.seq);
  if (!Number.isSafeInteger(seq) || seq <= index.head) index.sorted = false;
  if (Number.isSafeInteger(seq)) index.head = Math.max(seq, index.head);
  if (Array.isArray(msg.mentions)) Object.freeze(msg.mentions);
  index.rows.push(Object.freeze(msg));
}

function update(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd, { bigint: true });
    const id = [stat.dev, stat.ino, stat.birthtimeNs].join(':');
    const stamp = [stat.mtimeNs, stat.ctimeNs].join(':');
    const size = Number(stat.size);
    let idx = indexes.get(file);
    if (idx && id === idx.id && size === idx.size && stamp === idx.stamp) return idx;
    // A truncate-and-repopulate can grow beyond the old offset without changing inode.
    if (!idx || id !== idx.id || size <= idx.size ||
        !bytes(fd, 0, idx.prefix.length).equals(idx.prefix) ||
        !bytes(fd, idx.size - idx.tail.length, idx.tail.length).equals(idx.tail)) {
      idx = newIndex();
    }
    idx.rows.length = idx.committed;
    idx.head = idx.committedHead || 0;
    const buf = bytes(fd, idx.offset, size - idx.offset);
    const split = buf.lastIndexOf(10) + 1;
    for (const line of buf.toString('utf8', 0, split).split('\n')) add(idx, line);
    idx.committed = idx.rows.length;
    idx.committedHead = idx.head;
    idx.offset += split;
    idx.needsLF = size !== idx.offset;
    if (idx.needsLF) add(idx, buf.toString('utf8', split));
    idx.prefix = bytes(fd, 0, Math.min(SAMPLE, size));
    idx.tail = bytes(fd, Math.max(0, size - SAMPLE), Math.min(SAMPLE, size));
    Object.assign(idx, { id, stamp, size });
    indexes.delete(file);
    indexes.set(file, idx);
    if (indexes.size > MAX_BOARDS) indexes.delete(indexes.keys().next().value);
    return idx;
  } finally { fs.closeSync(fd); }
}

function current(boardDir) {
  const file = path.resolve(boardDir, 'messages.jsonl');
  try { return update(file); } catch (err) {
    indexes.delete(file);
    if (err.code === 'ENOENT') return newIndex();
    return update(file);
  }
}

export function boardMessageHead(boardDir) {
  const { head, needsLF } = current(boardDir);
  return { head, needsLF };
}

export function readMessageWindow(boardDir, { since, limit = Infinity, tail = false } = {}) {
  const { rows, sorted, head } = current(boardDir);
  let from = 0;
  if (since !== undefined) {
    if (!sorted) return { head, messages: rows.filter(m => Number(m.seq) > since).slice(0, limit) };
    let hi = rows.length;
    while (from < hi) {
      const mid = Math.floor((from + hi) / 2);
      if (Number(rows[mid].seq) > since) hi = mid;
      else from = mid + 1;
    }
  } else if (tail) from = Math.max(0, rows.length - limit);
  return { head, messages: rows.slice(from, from + limit) };
}
