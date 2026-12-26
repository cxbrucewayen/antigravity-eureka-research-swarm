/** Tiny synchronous cross-process mutex for short external-state transactions.
 * Never acquire a board lock, spawn an experiment or wait for a model inside one. */
import fs from 'node:fs';
import path from 'node:path';
import { isPidAlive, sleepSyncMs } from './lib-swarm-scope.mjs';

export function withStateLock(file, fn, timeoutMs = 2000) {
  const lock = file + '.lock';
  const until = Date.now() + timeoutMs;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  for (;;) {
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        const st = fs.lstatSync(lock);
        if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('Unsafe state lock: ' + lock);
        const [name] = fs.readdirSync(lock);
        if (name && /^\d+-[a-z0-9]+$/.test(name) && !isPidAlive(Number(name.split('-')[0]))) {
          fs.unlinkSync(path.join(lock, name));
          fs.rmdirSync(lock);
        } else if (!name && Date.now() - st.mtimeMs > 1000) fs.rmdirSync(lock);
      } catch (e) {
        if (!['ENOENT', 'ENOTEMPTY', 'EBUSY', 'EPERM'].includes(e.code)) throw e;
      }
      if (Date.now() >= until) throw Object.assign(new Error('State lock timeout'), { code: 'STATE_LOCK_TIMEOUT' });
      sleepSyncMs(5);
    }
  }
  const marker = path.join(lock, process.pid + '-' + Math.random().toString(36).slice(2));
  try {
    fs.writeFileSync(marker, '', { flag: 'wx' });
    return fn();
  } finally {
    fs.rmSync(marker, { force: true });
    fs.rmdirSync(lock);
  }
}
