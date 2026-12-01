'use strict';

const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { getSystemErrorMap } = require('node:util');
const C = require('./review-control-contract');
const G = require('./review-control-git');
const { withRuntimeWrites } = require('./runtime-writes');

const OUTPUT_SCHEMA = 'leerness.review-control/v1';
const SYSTEM_ERRORS = getSystemErrorMap();
const SYSTEM_CODES = new Set([...SYSTEM_ERRORS.values()].map(([code]) => code));
const STORAGE_SYSCALLS = new Set(['access', 'chmod', 'close', 'fstat', 'fsync', 'fdatasync', 'link', 'lstat', 'mkdir',
  'open', 'read', 'readdir', 'readlink', 'realpath', 'rename', 'rmdir', 'scandir', 'spawn', 'spawnSync', 'stat', 'symlink', 'unlink', 'uv_cwd', 'write']);
function errorData(error, key) {
  if (error === null || !['object', 'function'].includes(typeof error)) return undefined;
  try { return Object.getOwnPropertyDescriptor(error, key)?.value; } catch { return undefined; }
}
function storageDiagnostic(error) {
  const code = errorData(error, 'code');
  if (typeof code !== 'string' || !SYSTEM_CODES.has(code)) return null;
  const diagnostic = { code };
  const syscall = errorData(error, 'syscall');
  if (typeof syscall === 'string' && STORAGE_SYSCALLS.has(syscall)) diagnostic.syscall = syscall;
  const errno = errorData(error, 'errno');
  if (Number.isInteger(errno) && SYSTEM_ERRORS.get(errno)?.[0] === code) diagnostic.errno = errno;
  return Object.freeze(diagnostic);
}
function rootPath(root) { if (typeof root !== 'string' || !path.isAbsolute(root)) C.fail('root_invalid'); }
function result(ctx, head, value, applied, operationRevision) {
  return { schema: OUTPUT_SCHEMA, batchId: ctx.batchId, head, revision: value ? value.revision : 0,
    generation: value ? value.generation : 0,
    owner: value && value.owner ? { sessionId: value.owner.sessionId, worktreeDigest: value.owner.worktreeDigest } : null,
    snapshot: value ? value.snapshot : null, applied, operationRevision,
    retention: head ? 'local-git-ref' : 'absent',
    sourceTrust: 'caller-supplied', actorIdentityVerified: false, approvalGranted: false,
    runtimeActivated: false, cleanupAllowed: false };
}
function safe(fn) {
  try { return fn(); } catch (error) {
    let typed = false;
    try { typed = error instanceof C.ReviewControlError; } catch {}
    if (typed) throw error;
    const code = errorData(error, 'code');
    if (['E_DRY_RUN_WRITE', 'E_RUNTIME_LAYOUT_INCOMPATIBLE'].includes(code)) C.fail(code);
    const wrapped = new C.ReviewControlError('store_unavailable');
    const diagnostic = storageDiagnostic(error);
    if (diagnostic) Object.defineProperty(wrapped, 'diagnostic', { value: diagnostic });
    throw wrapped;
  }
}
function readReviewControl(root, batchId) {
  rootPath(root); C.identifier(batchId);
  return safe(() => {
    const ctx = G.context(root, batchId), current = G.read(ctx);
    G.assertContext(ctx);
    return result(ctx, current.head, current.value, false, null);
  });
}
function writeReviewControl(root, inputJson) {
  rootPath(root); const input = C.request(inputJson);  
  return safe(() => withRuntimeWrites(root, () => {
    const ctx = G.context(root, input.batchId), current = G.read(ctx);
    const change = C.transition(current.value, input, ctx.worktreeDigest, ctx.projectKey);
    G.assertContext(ctx);
    if (change.replay !== null) return result(ctx, current.head, current.value, false, change.replay);
    if (current.head !== input.expectedHead) C.fail('revision_conflict');
    const head = G.publish(ctx, current.head, change.next);
    return result(ctx, head, change.next, true, change.next.revision);
  }));
}

module.exports = { INPUT_SCHEMA: C.INPUT_SCHEMA, OUTPUT_SCHEMA, MAX_OPERATIONS: C.MAX_OPERATIONS,
  ReviewControlError: C.ReviewControlError, createReviewControlToken: () => randomBytes(32).toString('hex'),
  readReviewControl, writeReviewControl };
