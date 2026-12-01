'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TTL = 120000;
const MAX_KEY_BYTES = 4096;
const grants = new WeakMap();
const pendingInputs = new WeakSet();
const fields = ['taskId', 'task', 'model', 'pinId'];
const controls = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u206f\ufeff]/u;
const fail = (suffix, message) => Object.assign(new Error(message), { code: `E_BENCH_WRITE_APPROVAL_${suffix}` });
const safeJson = value => JSON.stringify(value).replace(/[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u206f\ufeff]/gu,
  char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const identity = stat => ({ dev: String(stat.dev), ino: String(stat.ino) });
const metadata = stat => ({ ...identity(stat), size: String(stat.size), mode: String(stat.mode),
  uid: String(stat.uid), nlink: String(stat.nlink), mtimeNs: String(stat.mtimeNs), ctimeNs: String(stat.ctimeNs) });
const statAt = file => fs.lstatSync(file, { bigint: true });
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
};

function canonicalScope(scope) {
  try {
    if (!scope || ![Object.prototype, null].includes(Object.getPrototypeOf(scope))
      || Reflect.ownKeys(scope).length !== fields.length) throw new Error();
    const result = {};
    for (const field of fields) {
      const item = Object.getOwnPropertyDescriptor(scope, field);
      const value = item && item.value;
      if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value, 'utf8') > (field === 'task' ? 65536 : 256)
        || (field !== 'task' && controls.test(value))) throw new Error();
      // Reject lone surrogates rather than signing UTF-8 replacement characters.
      if (Buffer.from(value, 'utf8').toString('utf8') !== value) throw new Error();
      result[field] = value;
    }
    return result;
  } catch (_) { throw fail('SCOPE', 'Approval needs exact taskId, task, model and pinId strings within their size limits.'); }
}

function workspace(root) {
  try {
    if (typeof root !== 'string' || !root || Buffer.byteLength(root, 'utf8') > 32768) throw new Error();
    const realpath = fs.realpathSync.native(path.resolve(root));
    const stat = statAt(realpath);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error();
    return { realpath, ...identity(stat) };
  } catch (_) { throw fail('ROOT', 'Approval workspace must be an existing readable directory.'); }
}

function trustedDirectory(stat, uid) {
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error();
  if (process.platform !== 'win32' && (stat.uid !== BigInt(uid) || (stat.mode & 0o022n) !== 0n)) throw new Error();
}

function trustedKey(root) {
  let fd;
  try {
    const user = os.userInfo();
    if (!path.isAbsolute(user.homedir)) throw new Error();
    const home = fs.realpathSync.native(user.homedir);
    const directory = path.join(home, '.leerness');
    const file = path.join(directory, 'bench-write-approver.pem');
    if (inside(root.realpath, file)) throw new Error();
    const homeStat = statAt(home), directoryStat = statAt(directory), before = statAt(file);
    trustedDirectory(homeStat, user.uid);
    trustedDirectory(directoryStat, user.uid);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 1n || before.size > BigInt(MAX_KEY_BYTES)) throw new Error();
    if (process.platform !== 'win32' && (before.uid !== BigInt(user.uid) || (before.mode & 0o022n) !== 0n)) throw new Error();
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    if (!same(metadata(before), metadata(fs.fstatSync(fd, { bigint: true })))) throw new Error();
    const bytes = Buffer.alloc(MAX_KEY_BYTES + 1);
    let length = 0, count;
    do { count = fs.readSync(fd, bytes, length, bytes.length - length, null); length += count; }
    while (count && length < bytes.length);
    const pem = bytes.subarray(0, length).toString('utf8');
    if (length !== Number(before.size) || length > MAX_KEY_BYTES
      || !/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END PUBLIC KEY-----(?:\r?\n)?$/.test(pem)) throw new Error();
    const key = crypto.createPublicKey(pem);
    if (key.type !== 'public' || key.asymmetricKeyType !== 'ed25519') throw new Error();
    if (!same(metadata(before), metadata(fs.fstatSync(fd, { bigint: true })))
      || !same(metadata(before), metadata(statAt(file)))
      || !same(identity(directoryStat), identity(statAt(directory)))
      || !same(identity(homeStat), identity(statAt(home)))
      || fs.realpathSync.native(file) !== file) throw new Error();
    trustedDirectory(statAt(home), user.uid);
    trustedDirectory(statAt(directory), user.uid);
    const fingerprint = crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
    const snapshot = { file, home: identity(homeStat), directory: identity(directoryStat), fileMetadata: metadata(before),
      bytes: crypto.createHash('sha256').update(bytes.subarray(0, length)).digest('hex'), fingerprint };
    return { key, snapshot, fingerprint };
  } catch (_) { throw fail('KEY', 'A safe operator-owned Ed25519 public key is required at the OS home .leerness/bench-write-approver.pem, outside the workspace.'); }
  finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch (_) { throw fail('KEY', 'The trusted approval key could not be closed safely.'); }
    }
  }
}

function checkLifetime(record) {
  const now = Date.now();
  if (!Number.isSafeInteger(now) || now < record.issuedAt || now >= record.expiresAt
    || process.hrtime.bigint() - record.startedAt >= BigInt(TTL) * 1000000n) {
    throw fail('EXPIRED', 'The live write approval has expired. Request a new approval.');
  }
}

function recheck(root, scope, record) {
  if (record.interactiveInput && record.interactiveInput.isTTY !== true) throw fail('TTY', 'Interactive approval input lost its TTY.');
  if (!same(canonicalScope(scope), record.scope)) throw fail('SCOPE', 'The approved task, model or pin changed.');
  const current = workspace(root);
  if (!same(current, record.workspace)) throw fail('CHANGED', 'The approved workspace changed.');
  const trusted = trustedKey(current);
  if (!same(trusted.snapshot, record.trusted)) throw fail('CHANGED', 'The trusted approval key changed.');
  checkLifetime(record);
  if (!crypto.verify(null, record.bytes, trusted.key, record.signature)) throw fail('SIGNATURE', 'The live approval signature is invalid.');
  checkLifetime(record);
}

function readSignature(stdin, stderr, prompt, interactive, expiresAt) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0), finished = false;
    const wasFlowing = stdin.readableFlowing === true;
    const cleanup = () => {
      clearTimeout(timer);
      stdin.removeListener('data', onData);
      stdin.removeListener('end', onEnd);
      stdin.removeListener('close', onEnd);
      stdin.removeListener('error', onError);
      stderr.removeListener('error', onError);
      if (!wasFlowing && typeof stdin.pause === 'function') stdin.pause();
      pendingInputs.delete(stdin);
    };
    const finish = (error, signature) => {
      if (finished) return;
      finished = true;
      cleanup();
      if (error) reject(error); else resolve(signature);
    };
    const onError = () => finish(fail('INPUT', 'Approval input or diagnostic output failed.'));
    const onEnd = () => finish(fail('EOF', 'Approval input ended before a complete signature line.'));
    const onData = chunk => {
      if (interactive && stdin.isTTY !== true) return finish(fail('TTY', 'Interactive approval input lost its TTY.'));
      if (!(typeof chunk === 'string' || Buffer.isBuffer(chunk))) return finish(fail('INPUT', 'Approval input must be a base64 signature line.'));
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      if (buffer.length + bytes.length > 90) return finish(fail('INPUT', 'Approval signature line is oversized.'));
      buffer = Buffer.concat([buffer, bytes]);
      const end = buffer.indexOf(10);
      if (end < 0) return;
      const line = buffer.subarray(0, end).toString('latin1').replace(/\r$/, '');
      if (end !== buffer.length - 1 || !/^[A-Za-z0-9+/]{86}==$/.test(line)) return finish(fail('INPUT', 'Approval requires one standard-base64 Ed25519 signature line.'));
      const signature = Buffer.from(line, 'base64');
      if (signature.length !== 64 || signature.toString('base64') !== line) return finish(fail('INPUT', 'Approval signature encoding is invalid.'));
      finish(null, signature);
    };
    const timer = setTimeout(() => finish(fail('TIMEOUT', 'Live write approval timed out.')), Math.max(1, expiresAt - Date.now()));
    stdin.on('data', onData);
    stdin.once('end', onEnd);
    stdin.once('close', onEnd);
    stdin.once('error', onError);
    stderr.once('error', onError);
    try {
      stderr.write(prompt, error => { if (error) Promise.resolve().then(onError); });
      if (stdin.readableEnded || stdin.destroyed) onEnd();
      else if (!finished) stdin.resume();
    } catch (_) { onError(); }
  });
}

async function requestApproval(root, scope, { stdin = process.stdin, stderr = process.stderr, allowStdin = false } = {}) {
  const approvedScope = canonicalScope(scope), approvedWorkspace = workspace(root);
  const trusted = trustedKey(approvedWorkspace);
  const interactive = stdin && stdin.isTTY === true;
  if (!interactive && allowStdin !== true) throw fail('TTY', 'Write approval requires a TTY, or an explicit --approval-stdin choice.');
  if (!stdin || typeof stdin.on !== 'function' || typeof stdin.once !== 'function' || typeof stdin.removeListener !== 'function'
    || typeof stdin.resume !== 'function' || !stderr || typeof stderr.write !== 'function'
    || typeof stderr.once !== 'function' || typeof stderr.removeListener !== 'function' || pendingInputs.has(stdin)) {
    throw fail('INPUT', 'Approval requires an available readable input and diagnostic output.');
  }
  const issuedAt = Date.now(), startedAt = process.hrtime.bigint();
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0 || !Number.isSafeInteger(issuedAt + TTL)) throw fail('EXPIRED', 'The approval clock is invalid.');
  const challenge = { domain: 'leerness.bench.write-approval', version: 1, workspace: approvedWorkspace,
    provider: 'codex', sandbox: 'workspace-write', scope: approvedScope, approverKeySha256: trusted.fingerprint,
    nonce: crypto.randomBytes(32).toString('base64'), issuedAt, expiresAt: issuedAt + TTL };
  const bytes = Buffer.from(JSON.stringify(challenge), 'utf8');
  const record = { workspace: approvedWorkspace, scope: approvedScope, trusted: trusted.snapshot,
    issuedAt, expiresAt: challenge.expiresAt, startedAt, bytes, interactiveInput: interactive ? stdin : null };
  const prompt = `Leerness operator write approval scope (JSON escapes are literal): ${safeJson(challenge)}\n`
    + `LEERNESS_BENCH_WRITE_APPROVAL ${bytes.toString('base64')}\n`
    + 'Sign the exact decoded challenge bytes with the matching external Ed25519 key; enter its standard-base64 signature within 120 seconds.\n';
  pendingInputs.add(stdin);
  record.signature = await readSignature(stdin, stderr, prompt, interactive, challenge.expiresAt);
  if (interactive && stdin.isTTY !== true) throw fail('TTY', 'Interactive approval input lost its TTY.');
  recheck(root, scope, record);
  const grant = Object.freeze(Object.create(null));
  grants.set(grant, record);
  return grant;
}

function consumeApproval(root, scope, grant) {
  const record = grant && grants.get(grant);
  if (!record) throw fail('GRANT', 'A fresh live write approval is required; grants are single use.');
  grants.delete(grant);
  recheck(root, scope, record);
  return crypto.createHash('sha256').update(record.bytes).digest('hex');
}

module.exports = { requestApproval, consumeApproval };
