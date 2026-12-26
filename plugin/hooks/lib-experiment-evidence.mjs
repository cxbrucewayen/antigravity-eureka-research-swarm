/** Evidence boundary. Snapshot the bytes read, never a path that can drift after freeze. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isPlainObject, projectGuardDir } from './lib-swarm-scope.mjs';
import { makeError, normalizeSha256Token, resolveInsideWorkspace } from './lib-ledger-budget.mjs';
import { RECEIPT_STATES } from './lib-candidate-lifecycle.mjs';

const MAX_SOURCE = 16 * 1024 * 1024;
const MAX_RECEIPT = 256 * 1024;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const invalid = (message) => makeError('INVALID_EXPERIMENT_EVIDENCE', message);

function readBounded(file, sizeLimit) {
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.isSymbolicLink() || !before.size || before.size > sizeLimit) {
    throw invalid('Expected a regular, nonempty bounded evidence file');
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const now = fs.fstatSync(fd);
    if (!now.isFile() || now.dev !== before.dev || now.ino !== before.ino || now.size !== before.size) {
      throw invalid('Evidence changed during open');
    }
    const bytes = Buffer.alloc(now.size);
    let n = 0;
    while (n < bytes.length) {
      const got = fs.readSync(fd, bytes, n, bytes.length - n, n);
      if (!got) throw invalid('Incomplete evidence');
      n += got;
    }
    const end = fs.fstatSync(fd);
    if (now.size !== end.size || now.mtimeMs !== end.mtimeMs) throw invalid('Evidence changed during read');
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

function workspaceFile(cwd, raw, limit) {
  if (
    typeof raw !== 'string' ||
    !raw ||
    raw.length > 512 ||
    raw.trim() !== raw ||
    /[:\x00-\x1f]/.test(raw) ||
    raw.split(/[\\/]/).some((p) => !p || p.startsWith('.') || /[. ]$/.test(p))
  ) {
    throw invalid('Use a project-relative evidence path with no dot segments or hidden files');
  }
  const root = fs.realpathSync(cwd);
  let file = root;
  for (const part of raw.split(/[\\/]/)) {
    file = path.join(file, part);
    if (fs.lstatSync(file).isSymbolicLink()) throw invalid('Evidence links are not allowed');
  }
  const { absPath, relPosix } = resolveInsideWorkspace(root, raw);
  if (path.relative(file, absPath) !== '') throw invalid('Evidence path alias');
  const bytes = readBounded(absPath, limit);
  return { bytes, proof: { path: relPosix, sha256: digest(bytes), bytes: bytes.length } };
}

export function prepareEvidence(cwd, input) {
  const receipt = input.op === 'receipt';
  if (!receipt && input.state !== 'FROZEN') return { cmd: input };
  const { bytes, proof } = workspaceFile(cwd, input.path, receipt ? MAX_RECEIPT : MAX_SOURCE);
  if (
    input.sha256 !== undefined &&
    (typeof input.sha256 !== 'string' || normalizeSha256Token(input.sha256) !== proof.sha256)
  ) {
    throw makeError('EVIDENCE_MISMATCH', 'File SHA-256 differs from supplied digest');
  }
  if (!receipt) return { cmd: input, proof, bytes };
  let cmd;
  try {
    cmd = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw invalid('Malformed JSON receipt');
  }
  if (
    !isPlainObject(cmd) ||
    !RECEIPT_STATES.includes(cmd.state) ||
    typeof cmd.sourceSha256 !== 'string' ||
    (cmd.status !== undefined && !['OK', 'SUCCESS', 'COMPLETED', cmd.state].includes(cmd.status)) ||
    cmd.ok === false ||
    cmd.error ||
    (cmd.exitCode !== undefined && cmd.exitCode !== 0)
  ) {
    throw invalid('Expected a successful EVALUATED, SUBMITTED or SCORED receipt');
  }
  // Receipt data may never select a caller, board action, or input file.
  for (const field of ['topic', 'candidateId', 'state']) {
    if (input[field] !== undefined && input[field] !== cmd[field]) throw makeError('EVIDENCE_MISMATCH', field);
  }
  cmd.sourceSha256 = normalizeSha256Token(cmd.sourceSha256);
  return { cmd, proof, bytes };
}

function artifactPath(root, proof) {
  if (!/^[a-f0-9]{64}$/.test(proof.sha256)) throw invalid('Invalid artifact digest');
  return path.join(projectGuardDir(root, 'experiments'), 'blobs', proof.sha256);
}

export function verifyArtifact(root, proof) {
  const file = artifactPath(root, proof);
  const bytes = readBounded(file, MAX_SOURCE);
  if (bytes.length !== proof.bytes || digest(bytes) !== proof.sha256) {
    throw makeError('EVIDENCE_MISMATCH', 'Stored artifact no longer matches its frozen SHA-256');
  }
  return file;
}

// Called only after role, transition and receipt checks, under the board mutex.
// A crash before journal commit can leave an unreferenced blob, never a partial reference.
export function storeArtifact(root, { proof, bytes }) {
  if (!proof) return;
  const target = artifactPath(root, proof);
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (fs.lstatSync(dir).isSymbolicLink()) throw invalid('Unsafe artifact directory');
  if (fs.existsSync(target)) return verifyArtifact(root, proof);
  const temp = target + '.' + randomUUID();
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
