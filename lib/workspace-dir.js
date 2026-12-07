'use strict';

 
 
 
const fs = require('fs');
const { removeSync } = require('./safe-remove');
const path = require('path');
const crypto = require('crypto');

const CANONICAL_WORKSPACE_DIR = '.leerness';
const LEGACY_WORKSPACE_DIR = '.harness';
const LEGACY_BACKUP_WORKSPACE_DIR = '.leerness-backup';

 
 
 
const PROTECTED_GITIGNORE_LINES = Object.freeze([
  '.leerness/skill-publish.local.json',
  '.leerness/**/*.local.json',
  '.leerness/archive/',
  '.leerness/migration-report.md',
  '.leerness/cache/',
  '.leerness/tmp/',
  '.leerness/reviews/local-raw/',
  '.leerness-backup/',
  '.leerness/credentials.local.json',
  '.leerness/incidents/',
  '.leerness/cache/agent-sessions/',
  '.leerness/cache/agent-runs/',
  // A lock folder holds its owner record, which names the host and the process; it is never something to commit.
  '.leerness/**/*.lock/',
  // A lock's owner record is written under this name first, and a kill can leave it behind.
  '.leerness/**/*.tmp-*',
]);

const STRONG_MARKERS = new Set([
  'HARNESS_VERSION',
  'manifest.json',
  'guideline.md',
  'progress-tracker.md',
  'session-workflow.md',
]);

 
 
const SUBSTRATE_TOP_LEVEL = new Set([
  'state.json',
  'state.json.lock',
  'policy.json',
  'runs',
  'handoff',
  'archive',
   
   
   
  'MIGRATED_FROM_HARNESS',
  'WHERE_TO_FIND.md',
   
   
   
  'cache',
]);

class WorkspaceDirectoryError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'WorkspaceDirectoryError';
    this.code = code;
    Object.assign(this, details);
  }
}

function _root(root) {
  return path.resolve(root || process.cwd());
}

function _inspectDir(root, name) {
  const abs = path.join(root, name);
  let stat = null;
  let inspectionError = null;
  try { stat = fs.lstatSync(abs); }
  catch (error) { if (error.code !== 'ENOENT') inspectionError = error.code || 'unknown'; }
  const exists = !!stat;
  const isSymbolicLink = !!stat && stat.isSymbolicLink();
  const isDirectory = !!stat && stat.isDirectory() && !stat.isSymbolicLink();
  let entries = [];
  if (isDirectory) {
    try { entries = fs.readdirSync(abs); }
    catch (error) { inspectionError = error.code || 'unknown'; }
  }
   
   
  const markers = entries.filter((entry) => { _beat(); return STRONG_MARKERS.has(entry); });
  const live = markers.length > 0;
  const substrateEntries = name === CANONICAL_WORKSPACE_DIR
    ? entries.filter((entry) => { _beat(); return SUBSTRATE_TOP_LEVEL.has(entry); })
    : [];
  const nonSubstrateEntries = name === CANONICAL_WORKSPACE_DIR
    ? entries.filter((entry) => { _beat(); return !SUBSTRATE_TOP_LEVEL.has(entry); })
    : entries.slice();
  const substrateOnly = name === CANONICAL_WORKSPACE_DIR
    && isDirectory && !live && substrateEntries.length > 0 && nonSubstrateEntries.length === 0;
  const foreign = name === CANONICAL_WORKSPACE_DIR
    && exists && (!isDirectory || (!live && nonSubstrateEntries.length > 0));
  return {
    name,
    abs,
    exists,
    isSymbolicLink,
    isDirectory,
    entries,
    markers,
    live,
    substrateOnly,
    substrateEntries,
    nonSubstrateEntries,
    foreign,
     
     
    ...(inspectionError ? { inspectionError } : {}),
  };
}

function inspectWorkspace(root) {
  const resolvedRoot = _root(root);
  const legacy = _inspectDir(resolvedRoot, LEGACY_WORKSPACE_DIR);
  const canonical = _inspectDir(resolvedRoot, CANONICAL_WORKSPACE_DIR);
   
   
   
  const conflict = legacy.live && canonical.live;
  return { root: resolvedRoot, legacy, canonical, conflict };
}

function validateWorkspaceDirName(value) {
  const v = String(value || '').trim();
  if (!v) return null;
  if (v !== CANONICAL_WORKSPACE_DIR && v !== LEGACY_WORKSPACE_DIR) {
    throw new WorkspaceDirectoryError(
      'E_WORKSPACE_DIR_INVALID',
      `LEERNESS_WORKSPACE_DIR must be ${CANONICAL_WORKSPACE_DIR} or ${LEGACY_WORKSPACE_DIR}; got: ${v}`,
      { value: v },
    );
  }
  return v;
}

 
 
 
function selectWorkspaceDirName(state, envValue) {
  const forced = validateWorkspaceDirName(envValue);
  for (const candidate of [state.legacy, state.canonical]) {
    if (candidate.isSymbolicLink) {
      throw new WorkspaceDirectoryError(
        'E_WORKSPACE_DIR_SYMLINK',
        `workspace directory must not be a symbolic link or junction: ${candidate.abs}`,
        { root: state.root, file: candidate.abs },
      );
    }
    if (candidate.exists && !candidate.isDirectory) {
      throw new WorkspaceDirectoryError(
        'E_WORKSPACE_DIR_INVALID',
        `workspace path is not a directory: ${candidate.abs}`,
        { root: state.root, file: candidate.abs },
      );
    }
  }
  if (state.conflict) {
    throw new WorkspaceDirectoryError(
      'E_WORKSPACE_DIR_CONFLICT',
      `both ${LEGACY_WORKSPACE_DIR} and ${CANONICAL_WORKSPACE_DIR} contain live workspace files`,
      { root: state.root, legacy: state.legacy.abs, canonical: state.canonical.abs },
    );
  }
  if (forced) {
    const selected = forced === CANONICAL_WORKSPACE_DIR ? state.canonical : state.legacy;
    if (selected.exists) return forced;
    throw new WorkspaceDirectoryError(
      'E_WORKSPACE_DIR_MISSING',
      `configured workspace directory does not exist: ${selected.abs}`,
      { root: state.root, value: forced },
    );
  }
  if (state.canonical.live) return CANONICAL_WORKSPACE_DIR;
  if (state.legacy.live) return LEGACY_WORKSPACE_DIR;
  if (state.canonical.exists && !state.canonical.foreign) return CANONICAL_WORKSPACE_DIR;
  if (state.legacy.exists) return LEGACY_WORKSPACE_DIR;
  return CANONICAL_WORKSPACE_DIR;
}

function resolveWorkspaceDirName(root, opts = {}) {
  const state = inspectWorkspace(root);
  const envValue = opts.envValue === undefined ? process.env.LEERNESS_WORKSPACE_DIR : opts.envValue;
  return selectWorkspaceDirName(state, envValue);
}

function workspacePath(root, ...parts) {
  const resolvedRoot = _root(root);
  return path.join(resolvedRoot, resolveWorkspaceDirName(resolvedRoot), ...parts);
}

function workspaceRelative(root, ...parts) {
  return path.posix.join(resolveWorkspaceDirName(root), ...parts.map((p) => String(p).replace(/\\/g, '/')));
}

function canonicalWorkspacePath(root, ...parts) {
  return path.join(_root(root), CANONICAL_WORKSPACE_DIR, ...parts);
}

function legacyWorkspacePath(root, ...parts) {
  return path.join(_root(root), LEGACY_WORKSPACE_DIR, ...parts);
}

function _hashFile(file) {
  _beat();
  const h = crypto.createHash('sha256');
  let body;
  for (let attempt = 0; ; attempt++) {
    _beat();
    try { body = fs.readFileSync(file); break; }
    catch (error) {
      const transient = error && ['EBUSY', 'EPERM', 'EACCES'].includes(error.code);
      if (!transient || attempt >= 20) throw error;
      _sleepSync(25);
    }
  }
  h.update(body);
  return h.digest('hex');
}

function _walkFiles(base) {
  const out = [];
  function visit(rel) {
    _beat();
    const abs = rel ? path.join(base, rel) : base;
    const stat = fs.lstatSync(abs);
    if (stat.isSymbolicLink()) {
      throw new WorkspaceDirectoryError(
        'E_WORKSPACE_DIR_SYMLINK',
        `workspace migration refuses symbolic links/junctions: ${abs}`,
        { file: abs },
      );
    }
    if (stat.isDirectory()) {
       
       
      const entries = fs.readdirSync(abs).sort((a, b) => { _beat(); return a < b ? -1 : a > b ? 1 : 0; });
      for (const entry of entries) visit(rel ? path.join(rel, entry) : entry);
      return;
    }
    if (stat.isFile()) out.push({ rel, abs, size: stat.size, hash: _hashFile(abs) });
  }
  visit('');
  return out;
}

function _mappedRelative(rel) {
  const normalized = rel.replace(/\\/g, '/');
  if (normalized === 'runs' || normalized.startsWith('runs/')) {
    return path.join('cache', 'agent-runs', normalized.slice('runs'.length).replace(/^\//, ''));
  }
  if (normalized === 'agent-sessions' || normalized.startsWith('agent-sessions/')) {
    return path.join('cache', 'agent-sessions', normalized.slice('agent-sessions'.length).replace(/^\//, ''));
  }
  return rel;
}

function _copyFile(src, dst) {
  _beat();
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function _safeRenameLegacyToBackup(root, source, backup) {
  const resolvedRoot = _root(root);
  const resolvedSource = path.resolve(source);
  const resolvedBackup = path.resolve(backup);
  const allowedSource = path.join(resolvedRoot, LEGACY_WORKSPACE_DIR);
  const allowedBackup = path.join(resolvedRoot, LEGACY_BACKUP_WORKSPACE_DIR);
  if (resolvedSource !== allowedSource || resolvedBackup !== allowedBackup
      || path.dirname(resolvedSource) !== resolvedRoot || path.dirname(resolvedBackup) !== resolvedRoot
      || resolvedRoot === path.parse(resolvedRoot).root) {
    throw new WorkspaceDirectoryError(
      'E_WORKSPACE_DIR_UNSAFE_RENAME',
      `unsafe workspace backup rename: ${resolvedSource} -> ${resolvedBackup}`,
    );
  }
  fs.renameSync(resolvedSource, resolvedBackup);
}

function _safeRemoveCanonicalDir(root, target) {
  const resolvedRoot = _root(root);
  const resolvedTarget = path.resolve(target);
  const allowed = path.join(resolvedRoot, CANONICAL_WORKSPACE_DIR);
  if (resolvedTarget !== allowed || path.dirname(resolvedTarget) !== resolvedRoot || resolvedRoot === path.parse(resolvedRoot).root) {
    throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_UNSAFE_REMOVE', `unsafe canonical rollback target: ${resolvedTarget}`);
  }
  removeSync(resolvedTarget, { recursive: true, force: true });
}

function _rewriteLegacyReference(file, beforeWrite) {

  _beat();
  let raw;
  try { raw = fs.readFileSync(file); } catch { return false; }
  if (raw.length > 4 * 1024 * 1024 || raw.includes(0)) return false;



  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw); }
  catch { return false; }
  const forwardLegacy = LEGACY_WORKSPACE_DIR + '/';
  const backwardLegacy = LEGACY_WORKSPACE_DIR + '\\';
  if (!text.includes(forwardLegacy) && !text.includes(backwardLegacy)) return false;
  const rewritten = text
    .split(forwardLegacy).join(CANONICAL_WORKSPACE_DIR + '/')
    .split(backwardLegacy).join(CANONICAL_WORKSPACE_DIR + '\\');
  if (beforeWrite) beforeWrite();
  fs.writeFileSync(file, rewritten, 'utf8');
  return true;
}

function _lstatMaybe(file) {
  try { return fs.lstatSync(file); } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

function _assertNoLinkedPath(root, target) {
  const resolvedRoot = _root(root);
  const resolvedTarget = path.resolve(target);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_UNSAFE_PATH', `integration path escapes project root: ${resolvedTarget}`);
  }
  let current = resolvedRoot;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    const stat = _lstatMaybe(current);
    if (stat && stat.isSymbolicLink()) {
      throw new WorkspaceDirectoryError(
        'E_WORKSPACE_DIR_SYMLINK',
        `workspace migration refuses linked integration path: ${current}`,
        { file: current },
      );
    }
  }
}

function _mergeProtectedGitignore(file) {
  const raw = fs.readFileSync(file);
  if (raw.length > 4 * 1024 * 1024 || raw.includes(0)) {
    throw new WorkspaceDirectoryError(
      'E_WORKSPACE_DIR_INTEGRATION_INVALID',
      `cannot secure migration because .gitignore is not a small text file: ${file}`,
      { file },
    );
  }
   
   
   
  const lines = raw.toString('latin1').split(/\r?\n/).map((line) => line.trim());
  const missing = PROTECTED_GITIGNORE_LINES.filter((line) => !lines.includes(line));
  if (!missing.length) return false;
  const prefix = raw.length === 0 || raw[raw.length - 1] === 0x0a || raw[raw.length - 1] === 0x0d ? '' : '\n';
  fs.writeFileSync(file, Buffer.concat([raw, Buffer.from(`${prefix}${missing.join('\n')}\n`, 'ascii')]));
  return true;
}

function _sleepSync(ms) {
  if (!(ms > 0)) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function _isTransientLockFsError(error) {
  return process.platform === 'win32' && !!error
    && ['EPERM', 'EACCES', 'EBUSY'].includes(error.code);
}

function _removeOwnedLockFile(lockFile) {
  const deadline = _monotonicMs() + 2000;
  while (true) {
    try { fs.unlinkSync(lockFile); return; }
    catch (error) {
      if (error && error.code === 'ENOENT') return;
      if (!_isTransientLockFsError(error) || _monotonicMs() >= deadline) return;
      _sleepSync(Math.min(25, Math.max(1, deadline - _monotonicMs())));
    }
  }
}

function _destinationSnapshot(file) {
   
   
  _beat();
  if (!fs.existsSync(file)) return { kind: 'missing', hash: null };
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink()) {
    throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_SYMLINK', `workspace migration refuses symbolic links/junctions: ${file}`, { file });
  }
  if (!stat.isFile()) return { kind: 'other', hash: null };
  return { kind: 'file', hash: _hashFile(file) };
}

 
 
 
function _copiedFiles(mapped, skippedFiles) {
  const skipped = new Set(skippedFiles);
  const out = [];
  for (const item of mapped) {
    _beat();
    const rel = item.mappedRel.replace(/\\/g, '/');
    if (!skipped.has(rel)) out.push(rel);
  }
  return out;
}

function _sameDestinationSnapshot(a, b) {
  return !!a && !!b && a.kind === b.kind && a.hash === b.hash;
}

const _MIGRATION_LOCK_OWNED = Symbol('leerness.workspace-migration-lock-owned');

function _migrationLockWaitMs(opts = {}) {
  const parsed = Number(opts.lockWaitMs);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(60000, parsed)) : 10000;
}

 
 
 
 
 
 
 
const MIGRATION_LOCK_MAX_WAIT_MS = 15 * 60 * 1000;
const _MIGRATION_HEARTBEAT_MS = 500;
 
 
const _monotonicMs = () => Number(process.hrtime.bigint() / 1000000n);
let _migrationHeartbeat = null;
function _beat() { if (_migrationHeartbeat) _migrationHeartbeat(); }
function _startMigrationHeartbeat(lockFd) {
  let last = -Infinity;
  _migrationHeartbeat = () => {
    const now = _monotonicMs();
    if (now - last < _MIGRATION_HEARTBEAT_MS) return;
    last = now;
     
    try { const at = new Date(); fs.futimesSync(lockFd, at, at); } catch {}
  };
  _migrationHeartbeat();
}
function _stopMigrationHeartbeat() { _migrationHeartbeat = null; }

 
 
 
 
 
 
 
const MIGRATION_LOCK_MIN_WAIT_MS = 3 * _MIGRATION_HEARTBEAT_MS;
function migrationLockWait(lockFile, waitMs, capMs = MIGRATION_LOCK_MAX_WAIT_MS, clock = _monotonicMs) {
  const idleMs = waitMs > 0 ? Math.max(waitMs, MIGRATION_LOCK_MIN_WAIT_MS) : 0;
  const startedAt = clock();
  let lastSignature, lastChangeAt = startedAt;
  const signatureOf = st => (st ? `${st.size}:${st.mtimeNs}` : 'absent');
  const signature = () => { try { return signatureOf(fs.lstatSync(lockFile, { bigint: true })); } catch { return 'absent'; } };
  return {
    startedAt,
    expired(observed) {
      const now = clock(), current = observed === undefined ? signature() : signatureOf(observed);
      if (current !== lastSignature) { lastSignature = current; lastChangeAt = now; }
      return now - lastChangeAt >= idleMs || now - startedAt >= capMs;
    },
    remainingMs() { return Math.max(0, Math.min(lastChangeAt + idleMs, startedAt + capMs) - clock()); },
  };
}

function _newMigrationReport(state, opts = {}) {
  const at = opts.at || new Date().toISOString();
  const version = String(opts.version || 'unknown');
  const dryRun = opts.dryRun === true;
  return {
    at,
    version,
    src: state.legacy.abs,
    dst: state.canonical.abs,
    srcExists: state.legacy.exists,
    dstExists: state.canonical.exists,
    dryRun,
    migrated: false,
    alreadyCanonical: false,
    blocked: false,
    blockedReason: null,
    copiedFiles: [],
    skippedFiles: [],
    overwrittenFiles: [],
    mappedFiles: [],
    rewrittenReferences: [],
    conflicts: [],
    errors: [],
    backupDir: null,
    waitedForLock: false,
    lockWaitedMs: 0,
  };
}

 
 
 
 
function migrateLegacyWorkspace(root, opts = {}) {
  const initial = inspectWorkspace(root);
  if (opts.dryRun === true || opts[_MIGRATION_LOCK_OWNED] === true || !initial.legacy.exists) {
    return _migrateLegacyWorkspace(initial.root, opts);
  }

  const lockWaitMs = _migrationLockWaitMs(opts);
  const lockFile = path.join(initial.root, '.leerness-workspace-migration.lock');
  const startedAt = _monotonicMs();
  const lockWait = migrationLockWait(lockFile, lockWaitMs);
  let lockFd = null;
  let waited = false;

  while (lockFd === null) {
    try { lockFd = fs.openSync(lockFile, 'wx'); }
    catch (error) {
      if (!error || (error.code !== 'EEXIST' && !_isTransientLockFsError(error))) {
        const report = _newMigrationReport(initial, opts);
        report.blocked = true;
        report.blockedReason = 'workspace-dir-migration-failed';
        report.errors.push(error && error.message ? error.message : String(error));
        report.waitedForLock = waited;
        report.lockWaitedMs = waited ? Math.max(0, _monotonicMs() - startedAt) : 0;
        return report;
      }
      waited = true;
      if (lockWait.expired()) {
        const report = _newMigrationReport(initial, opts);
        report.blocked = true;
        report.blockedReason = 'workspace-dir-migration-locked';
        report.errors.push(`another workspace migration still owns: ${lockFile}`);
        report.waitedForLock = true;
        report.lockWaitedMs = Math.max(0, _monotonicMs() - startedAt);
        return report;
      }
      _sleepSync(Math.min(50, Math.max(1, lockWait.remainingMs())));
    }
  }

  _startMigrationHeartbeat(lockFd);
  try {
    const report = _migrateLegacyWorkspace(initial.root, { ...opts, [_MIGRATION_LOCK_OWNED]: true });
    if (waited) {
      report.waitedForLock = true;
      report.lockWaitedMs = Math.max(report.lockWaitedMs || 0, _monotonicMs() - startedAt);
    }
    return report;
  } finally {
    _stopMigrationHeartbeat();
    try { fs.closeSync(lockFd); } catch {}
    _removeOwnedLockFile(lockFile);
  }
}

function _migrateLegacyWorkspace(root, opts = {}) {
  const state = inspectWorkspace(root);
  const dryRun = opts.dryRun === true;
  const migrationLockOwned = opts[_MIGRATION_LOCK_OWNED] === true;
  const force = opts.force === true;
  const version = String(opts.version || 'unknown');
  const at = opts.at || new Date().toISOString();
  const lockWaitMs = _migrationLockWaitMs(opts);
  const lockFile = path.join(state.root, '.leerness-workspace-migration.lock');
  const report = _newMigrationReport(state, opts);

  const block = (reason, message, extra = {}) => {
    report.blocked = true;
    report.blockedReason = reason;
    report.errors.push(message);
    Object.assign(report, extra);
    return report;
  };

   
   
   
   
  if (!dryRun && !migrationLockOwned && fs.existsSync(lockFile)) {
    const peerStartedAt = _monotonicMs();
    const peerWait = migrationLockWait(lockFile, lockWaitMs);
    report.waitedForLock = true;
    while (fs.existsSync(lockFile)) {
      const latest = inspectWorkspace(state.root);
      if (!latest.legacy.exists && latest.canonical.exists && !latest.canonical.foreign) {
        report.srcExists = false;
        report.dstExists = true;
        report.alreadyCanonical = true;
        report.backupDir = fs.existsSync(path.join(state.root, LEGACY_BACKUP_WORKSPACE_DIR))
          ? path.join(state.root, LEGACY_BACKUP_WORKSPACE_DIR) : null;
        report.lockWaitedMs = Math.max(0, _monotonicMs() - peerStartedAt);
        return report;
      }
      if (peerWait.expired()) {
        report.lockWaitedMs = Math.max(0, _monotonicMs() - peerStartedAt);
        return block('workspace-dir-migration-locked', `another workspace migration still owns: ${lockFile}`);
      }
      _sleepSync(Math.min(50, Math.max(1, peerWait.remainingMs())));
    }
     
     
     
     
    peerWait.expired();
    return migrateLegacyWorkspace(state.root, { ...opts, lockWaitMs: Math.min(lockWaitMs, peerWait.remainingMs()) });
  }

   
   
   
   
  if (!dryRun) {
    const refreshed = inspectWorkspace(state.root);
    if (refreshed.legacy.exists !== state.legacy.exists
        || refreshed.canonical.exists !== state.canonical.exists) {
      return migrateLegacyWorkspace(state.root, { ...opts, lockWaitMs });
    }
  }

  if (!state.legacy.exists) {
    if (state.canonical.exists && !state.canonical.foreign) {
      report.alreadyCanonical = true;
      return report;
    }
    return block('legacy-workspace-not-found', `source ${LEGACY_WORKSPACE_DIR} not found`);
  }
  if (!state.legacy.isDirectory) return block('legacy-workspace-invalid', `${state.legacy.abs} is not a real directory`);
  if (state.canonical.exists && !state.canonical.isDirectory) {
    return block(
      state.canonical.isSymbolicLink ? 'canonical-workspace-symlink' : 'canonical-workspace-invalid',
      `${state.canonical.abs} is not a real directory`,
    );
  }
   
   
   
  if (state.canonical.foreign && !force) {
    return block('foreign-canonical-directory', `${state.canonical.abs} contains files not recognized as leerness state substrate`, {
      conflicts: state.canonical.nonSubstrateEntries.slice(),
    });
  }
  if (state.conflict && !force) {
    return block('workspace-dir-conflict', `both workspace directories contain live, independently editable state`);
  }

  const sourceBackup = path.join(state.root, LEGACY_BACKUP_WORKSPACE_DIR);
  if (fs.existsSync(sourceBackup)) {
    return block(
      'workspace-dir-backup-exists',
      `refusing to overwrite existing legacy backup: ${sourceBackup}`,
      { backupDir: sourceBackup },
    );
  }

  if (!dryRun && opts.fullBackup !== true) {
    return block('workspace-dir-full-backup-required',
      'Legacy conversion retains the entire .harness tree in .leerness-backup/. Preview with migrate-workspace-dir --dry-run. To request that backup, run migrate-workspace-dir --full-backup for this project.');
  }

  let sourceFiles;
  try { sourceFiles = _walkFiles(state.legacy.abs); }
  catch (error) {
    return block(error.code === 'E_WORKSPACE_DIR_SYMLINK' ? 'workspace-dir-symlink' : 'workspace-dir-read-failed', error.message);
  }

   
   
   
  const mapped = sourceFiles.map((item) => { _beat(); return { ...item, mappedRel: _mappedRelative(item.rel) }; });
  const mappedDestinations = new Map();
  for (const item of mapped) {
    _beat();
    const rel = item.mappedRel.replace(/\\/g, '/');
    const key = process.platform === 'win32' ? rel.toLowerCase() : rel;
    if (mappedDestinations.has(key)) {
      return block('workspace-dir-map-collision', `multiple legacy files map to the same canonical path: ${rel}`, {
        conflicts: [mappedDestinations.get(key), item.rel.replace(/\\/g, '/')],
      });
    }
    mappedDestinations.set(key, item.rel.replace(/\\/g, '/'));
  }
  for (const item of mapped) {
    _beat();
    if (item.mappedRel !== item.rel) report.mappedFiles.push({ from: item.rel.replace(/\\/g, '/'), to: item.mappedRel.replace(/\\/g, '/') });
    const dst = path.join(state.canonical.abs, item.mappedRel);
    let snapshot;
    try {
      _assertNoLinkedPath(state.root, dst);
      snapshot = _destinationSnapshot(dst);
    }
    catch (error) {
      return block(error.code === 'E_WORKSPACE_DIR_SYMLINK' ? 'canonical-workspace-symlink' : 'workspace-dir-read-failed', error.message);
    }
    item.destinationSnapshot = snapshot;
    if (snapshot.kind === 'missing') continue;
    if (snapshot.kind !== 'file') {
      report.conflicts.push(item.mappedRel.replace(/\\/g, '/'));
      continue;
    }
    if (snapshot.hash === item.hash) report.skippedFiles.push(item.mappedRel.replace(/\\/g, '/'));
    else report.conflicts.push(item.mappedRel.replace(/\\/g, '/'));
  }
  const unsafeTypeConflict = mapped.some((item) => {
    _beat();
    const dst = path.join(state.canonical.abs, item.mappedRel);
    if (!fs.existsSync(dst)) return false;
    try {
      const stat = fs.lstatSync(dst);
      return !stat.isFile() || stat.isSymbolicLink();
    } catch { return true; }
  });
  if (unsafeTypeConflict) {
    return block('workspace-dir-type-conflict', 'destination contains a non-file or linked path that cannot be overwritten safely');
  }
  if (report.conflicts.length && !force) {
    return block(state.legacy.live && state.canonical.live ? 'workspace-dir-conflict' : 'workspace-dir-file-conflict',
      `destination has ${report.conflicts.length} conflicting file(s)`);
  }

  report.copiedFiles = _copiedFiles(mapped, report.skippedFiles);
  report.overwrittenFiles = report.conflicts.slice();
  if (dryRun) return report;

  const stamp = at.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 96) || String(Date.now());
  const migrationRoot = path.join(state.canonical.abs, 'archive', `workspace-dir-migration-${stamp}`);
  const canonicalBackup = path.join(migrationRoot, 'canonical-before-merge');
  let lockFd = migrationLockOwned ? undefined : null;
  const created = [];
  const overwritten = [];
  const canonicalExisted = state.canonical.exists;
  let legacyRenamed = false;
  try {
    const lockStartedAt = _monotonicMs();
    const lockWait = lockFd === null ? migrationLockWait(lockFile, lockWaitMs) : null;
    while (lockFd === null) {
      try { lockFd = fs.openSync(lockFile, 'wx'); }
      catch (error) {
        if (!error || (error.code !== 'EEXIST' && !_isTransientLockFsError(error))) throw error;
        report.waitedForLock = true;
         
         
         
        const latest = inspectWorkspace(state.root);
        if (!latest.legacy.exists && latest.canonical.exists && !latest.canonical.foreign) {
          report.srcExists = false;
          report.dstExists = true;
          report.alreadyCanonical = true;
          report.backupDir = fs.existsSync(sourceBackup) ? sourceBackup : null;
          report.lockWaitedMs = Math.max(0, _monotonicMs() - lockStartedAt);
          return report;
        }
        if (lockWait.expired()) {
          throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_LOCKED', `another workspace migration still owns: ${lockFile}`);
        }
        _sleepSync(Math.min(50, Math.max(1, lockWait.remainingMs())));
      }
    }
    if (!migrationLockOwned) _startMigrationHeartbeat(lockFd);
    if (report.waitedForLock) report.lockWaitedMs = Math.max(0, _monotonicMs() - lockStartedAt);
     
     
     
    const postLockState = inspectWorkspace(state.root);
    if (!postLockState.legacy.exists && postLockState.canonical.exists && !postLockState.canonical.foreign) {
      report.srcExists = false;
      report.dstExists = true;
      report.alreadyCanonical = true;
      report.backupDir = fs.existsSync(sourceBackup) ? sourceBackup : null;
      return report;
    }
     
     
    if (fs.existsSync(sourceBackup)) {
      throw new WorkspaceDirectoryError(
        'E_WORKSPACE_DIR_BACKUP_EXISTS',
        `refusing to overwrite existing legacy backup: ${sourceBackup}`,
      );
    }
    fs.mkdirSync(migrationRoot, { recursive: true });

    for (const item of mapped) {
      _beat();
      const dst = path.join(state.canonical.abs, item.mappedRel);
      const currentSnapshot = _destinationSnapshot(dst);
      if (!_sameDestinationSnapshot(item.destinationSnapshot, currentSnapshot)) {
        throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_CHANGED', `${CANONICAL_WORKSPACE_DIR} changed during migration: ${item.mappedRel}`);
      }
      if (currentSnapshot.kind === 'file') {
        if (currentSnapshot.hash === item.hash) continue;
        const backup = path.join(canonicalBackup, item.mappedRel);
        _copyFile(dst, backup);
        if (_hashFile(backup) !== currentSnapshot.hash) throw new Error(`canonical backup verification failed: ${item.mappedRel}`);
        overwritten.push({ dst, backup });
      } else {
        created.push(dst);
      }
      _copyFile(item.abs, dst);
      if (_hashFile(dst) !== item.hash) throw new Error(`verification failed after copy: ${item.mappedRel}`);
    }

     
    const after = _walkFiles(state.legacy.abs);
    const beforeSig = sourceFiles.map((x) => { _beat(); return `${x.rel}\0${x.hash}`; }).join('\n');
    const afterSig = after.map((x) => { _beat(); return `${x.rel}\0${x.hash}`; }).join('\n');
    if (beforeSig !== afterSig) throw new WorkspaceDirectoryError('E_WORKSPACE_DIR_CHANGED', `${LEGACY_WORKSPACE_DIR} changed during migration`);

     
     
     
    for (const item of mapped) {
      _beat();
      const dst = path.join(state.canonical.abs, item.mappedRel);
      // An identical file was not copied above, so the rollback has no backup of it yet.
      const alreadyThere = item.destinationSnapshot.kind === 'file' && item.destinationSnapshot.hash === item.hash;
      const backUp = alreadyThere ? () => {
        const backup = path.join(canonicalBackup, item.mappedRel);
        _copyFile(dst, backup);
        overwritten.push({ dst, backup });
      } : null;
      if (_rewriteLegacyReference(dst, backUp)) report.rewrittenReferences.push(path.relative(state.root, dst).replace(/\\/g, '/'));
    }
    const integrationFiles = [
      'AGENTS.md', 'CLAUDE.md', 'README.md', 'README.ko.md', '.gitignore', '.env.example',
      path.join('.cursor', 'rules', 'leerness.mdc'),
      path.join('.github', 'copilot-instructions.md'),
      path.join('.codex', 'AGENTS.md'),
      'GEMINI.md', '.windsurfrules',
    ];
    for (const rel of integrationFiles) {
      const file = path.join(state.root, rel);
      const isGitignore = rel === '.gitignore';
      _assertNoLinkedPath(state.root, file);
      const integrationStat = _lstatMaybe(file);
      if (!integrationStat) {
        if (isGitignore) {
          fs.writeFileSync(file, `${PROTECTED_GITIGNORE_LINES.join('\n')}\n`, { encoding: 'utf8', flag: 'wx' });
          created.push(file);
          report.rewrittenReferences.push(rel);
        }
        continue;
      }
      if (!integrationStat.isFile()) {
        if (isGitignore) {
          throw new WorkspaceDirectoryError(
            'E_WORKSPACE_DIR_INTEGRATION_INVALID',
            `cannot secure legacy backup because .gitignore is not a regular file: ${file}`,
            { file },
          );
        }
        continue;
      }
      const raw = fs.readFileSync(file);
      const asciiView = raw.toString('latin1');
      const missingGitignoreProtection = isGitignore
        && PROTECTED_GITIGNORE_LINES.some((line) => !asciiView.split(/\r?\n/).map((entry) => entry.trim()).includes(line));
      if (!asciiView.includes(LEGACY_WORKSPACE_DIR) && !missingGitignoreProtection) continue;
      const backup = path.join(migrationRoot, 'root-integrations-before', rel);
      _copyFile(file, backup);
      overwritten.push({ dst: file, backup });
      let rewritten = _rewriteLegacyReference(file);
      if (isGitignore && _mergeProtectedGitignore(file)) rewritten = true;
      if (rewritten) report.rewrittenReferences.push(rel.replace(/\\/g, '/'));
    }

    const safeVersion = version.replace(/[\r\n]+/g, ' ').slice(0, 80);
    const marker = `Migrated from ${LEGACY_WORKSPACE_DIR} at ${at.replace(/[\r\n]+/g, ' ')} by leerness ${safeVersion}\n`;
    const markerPath = path.join(state.canonical.abs, 'MIGRATED_FROM_HARNESS');
    fs.mkdirSync(state.canonical.abs, { recursive: true });
    if (fs.existsSync(markerPath)) {
      const backup = path.join(canonicalBackup, 'MIGRATED_FROM_HARNESS');
      _copyFile(markerPath, backup);
      overwritten.push({ dst: markerPath, backup });
    }
    fs.writeFileSync(markerPath, marker, 'utf8');
    if (!state.canonical.entries.includes('MIGRATED_FROM_HARNESS')) created.push(markerPath);
    if (typeof opts.referenceGuide === 'string' && opts.referenceGuide) {
      const guidePath = path.join(state.canonical.abs, 'WHERE_TO_FIND.md');
      if (fs.existsSync(guidePath)) {
        const backup = path.join(canonicalBackup, 'WHERE_TO_FIND.md');
        _copyFile(guidePath, backup);
        overwritten.push({ dst: guidePath, backup });
      } else created.push(guidePath);
      fs.writeFileSync(guidePath, opts.referenceGuide, 'utf8');
    }
    fs.writeFileSync(path.join(migrationRoot, 'migration-report.json'), JSON.stringify({
      at,
      version,
      sourceFiles: sourceFiles.length,
      copiedFiles: report.copiedFiles,
      skippedFiles: report.skippedFiles,
      overwrittenFiles: report.overwrittenFiles,
      mappedFiles: report.mappedFiles,
      rewrittenReferences: report.rewrittenReferences,
    }, null, 2) + '\n', 'utf8');

     
     
     
     
    _safeRenameLegacyToBackup(state.root, state.legacy.abs, sourceBackup);
    legacyRenamed = true;
    report.backupDir = sourceBackup;
    report.migrated = true;
    return report;
  } catch (error) {
    report.errors.push(error.message);
    report.blocked = true;
    report.blockedReason = (error.code === 'EEXIST' || error.code === 'E_WORKSPACE_DIR_LOCKED') ? 'workspace-dir-migration-locked'
      : error.code === 'E_WORKSPACE_DIR_BACKUP_EXISTS' ? 'workspace-dir-backup-exists'
      : error.code === 'E_WORKSPACE_DIR_INTEGRATION_INVALID' ? 'workspace-dir-integration-invalid'
        : error.code === 'E_WORKSPACE_DIR_SYMLINK' ? 'workspace-dir-symlink'
      : error.code === 'E_WORKSPACE_DIR_CHANGED' ? 'workspace-dir-changed-during-migration'
        : 'workspace-dir-migration-failed';
     
    try {
      if (legacyRenamed && !fs.existsSync(state.legacy.abs) && fs.existsSync(sourceBackup)) {
        fs.renameSync(sourceBackup, state.legacy.abs);
        legacyRenamed = false;
      }
      for (const item of overwritten.reverse()) { _beat(); _copyFile(item.backup, item.dst); }
      for (const file of created.reverse()) { _beat(); if (fs.existsSync(file)) removeSync(file, { force: true }); }
      _beat();
      if (!canonicalExisted && fs.existsSync(state.canonical.abs)) _safeRemoveCanonicalDir(state.root, state.canonical.abs);
    } catch (rollbackError) {
      report.errors.push(`rollback failed: ${rollbackError.message}`);
    }
    return report;
  } finally {
    if (!migrationLockOwned && lockFd !== null) {
      _stopMigrationHeartbeat();
      try { fs.closeSync(lockFd); } catch {}
      _removeOwnedLockFile(lockFile);
    }
  }
}

module.exports = {
   
  migrationLockWait,
  MIGRATION_LOCK_MAX_WAIT_MS,
  MIGRATION_LOCK_MIN_WAIT_MS,
  _copiedFiles,
  CANONICAL_WORKSPACE_DIR,
  LEGACY_WORKSPACE_DIR,
  LEGACY_BACKUP_WORKSPACE_DIR,
  PROTECTED_GITIGNORE_LINES,
  WorkspaceDirectoryError,
  inspectWorkspace,
  selectWorkspaceDirName,
  validateWorkspaceDirName,
  resolveWorkspaceDirName,
  workspacePath,
  workspaceRelative,
  canonicalWorkspacePath,
  legacyWorkspacePath,
  migrateLegacyWorkspace(root, opts = {}) {
    const runtime = require('./runtime-writes');
    return runtime.withRuntimeWrites(root, () => {
      const report = migrateLegacyWorkspace(root, opts);
      const admissionWait = runtime.runtimeMigrationWait(root);
      if (admissionWait.waitedForLock) {
        report.waitedForLock = true;
        report.lockWaitedMs += admissionWait.lockWaitedMs;
      }
      return report;
    }, { migrationLockWaitMs: opts.lockWaitMs });
  },
};
