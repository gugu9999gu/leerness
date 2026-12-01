'use strict';

 
const fs = require('fs');
const path = require('path');
const { TextDecoder } = require('util');
const SG = require('./state-git');
const W = require('./workspace-dir');
const MAX_DESCRIPTOR_BYTES = 16 * 1024;
const FIELDS = ['schema', 'schemaVersion', 'scope', 'generation', 'layout', 'requiredWriterProtocol'];
 
 
 
 
const STANDALONE_STORE_FILES = new Set([
  'HARNESS_VERSION',
  'agent-roles.json', 'providers.json', 'execution-ledger.jsonl',
  'decisions.json', 'decisions.md', 'lessons.json', 'lessons.md', 'task-log.md',
  'routing-log.json', 'current-state.md', 'session-handoff.md',
  'active-wakeups.json', 'auto-resume-plan.json', 'next-action-queue.json',
  'pre-wake-report.json', 'last-handoff.json', 'bugfix-receipts.json',
  'claims-baseline.json', 'previews.json', 'preview-config.json', 'referees.json',
  'tech-profile.json', 'toggles.json', 'leerness-config.json', 'permissions.json',
  'project-brief.md', 'plan.md', 'review-evidence.md', 'rules.md',
  'teams.json', 'teams.md', 'secret-baseline.json',
   
   
  'user-requests.json', 'shell-failures.json', 'platform-constraints.json',
  'wakeup-history.json', 'agent-slash-commands.json', 'environment.json',
  'agent-permissions.json', 'credentials.local.json', 'llm-bench-history.md',
  'glossary.md', 'glossary.json', 'reuse-map.md', 'design-system.md',
  'skill-suggestions.md', 'skill-auto-cache.json', 'provider-probe-cache.json',
  'orchestrate-log.md', 'feature-graph.md', 'enforce.json', 'agent-reminders.md', 'loop-ledger.json',
   
  'decisions.archive.md', 'lessons.archive.md', 'plan.archive.md', 'rules.archive.md',
]);
 
 
 
 
const STANDALONE_STORE_DIRECTORIES = new Set([
  'previews', 'api-skills', 'skills', 'personas', 'skills-export', 'reviews',
  'incidents', 'skills-publish', 'skills-publish-tarball',
]);
 
 
 
const ROLE_RECOVERY_DIRECTORY = /^\.agent-roles-cas-[A-Za-z0-9]{6}$/;
 
 
 
 
 
 
const STORE_AUXILIARY = /^(.+)\.(lock(?:\.release-[a-f0-9]{32})?|tmp-[1-9][0-9]*-[1-9][0-9]*|corrupt-[1-9][0-9]*-[1-9][0-9]*-[1-9][0-9]*)$/;
 
 
 
const INSTALL_MARKER_CREATE_FILE = /^\.HARNESS_VERSION\.publish-[1-9][0-9]*-[a-f0-9]{24}$/;
const STORE_CREATE_FILE = /^\.(?:agent-roles|execution-ledger)-create-[1-9][0-9]*-[a-f0-9]{24}(?:\.detach-[1-9][0-9]*-[a-f0-9]{16})?$/;
const fail = reasonCode => { throw Object.assign(new Error('Runtime layout could not be accepted.'), { reasonCode }); };
const envValue = name => {
  const values = Object.keys(process.env).filter(key => key.toUpperCase() === name).map(key => process.env[key]);
  if (new Set(values).size > 1) fail('environment_ambiguous');
  return values[0] || '';
};
const checkDiscoveryOverrides = () => {
  const across = envValue('GIT_DISCOVERY_ACROSS_FILESYSTEM');
  if (envValue('GIT_CEILING_DIRECTORIES') || (across && !/^(0|false|no|off)$/i.test(across))) {
    fail('discovery_override_unsupported');
  }
};
const statMaybe = file => {
  try { return fs.lstatSync(file, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return null; fail('layout_unreadable'); }
};
const sameIdentity = (a, b) => a && b && a.dev === b.dev && a.ino === b.ino
  && a.mode === b.mode && a.nlink === b.nlink;

 
function projectLocation(value) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value)) fail('path_invalid');
  let current = path.resolve(value);
  const suffix = [];
  for (let depth = 0; depth < 128; depth++) {
    const stat = statMaybe(current);
    if (stat) {
      const ancestor = SG.canonicalDirectory(current);
      return { root: path.join(ancestor, ...suffix), ancestor };
    }
    const parent = path.dirname(current);
    if (parent === current) fail('path_not_found');
    suffix.unshift(path.basename(current));
    current = parent;
  }
  fail('path_depth_limit');
}

function hasLocalRepositoryMarker(root) {
  const device = fs.statSync(root, { bigint: true }).dev;
  let current = root;
  let bare = false, bareError = null;
  for (let depth = 0; depth < 128; depth++) {
    if (statMaybe(path.join(current, '.git'))) return true;
    if (!bare && !bareError) {
      try {
        bare = !!(statMaybe(path.join(current, 'HEAD')) && statMaybe(path.join(current, 'objects'))
          && (statMaybe(path.join(current, 'refs')) || statMaybe(path.join(current, 'config'))));
      } catch (error) { bareError = error; }
    }
    const parent = path.dirname(current);
    if (parent === current || fs.statSync(parent, { bigint: true }).dev !== device) {
      if (bareError) throw bareError;
      return bare;
    }
    current = parent;
  }
  fail('git_repository_unavailable');
}

function optionalGit(root) {
  try { return SG.resolveGitTopology(root); }
  catch (error) {
    if (error.code !== 'git_missing') throw error;
     
    if (hasLocalRepositoryMarker(root)) fail('git_missing');
    return null;
  }
}

 
 
 
function verifyTopology(snapshot, current) {
  if (!snapshot.git) {
    if (hasLocalRepositoryMarker(current.ancestor)) {
      fail('topology_changed');
    }
    return;
  }
  const { worktreeRoot, gitDir } = snapshot.git;
  for (const location of snapshot.topologyDirectories) {
    const stat = statMaybe(location.file);
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()
      || stat.dev !== location.stat.dev || stat.ino !== location.stat.ino
      || SG.canonicalDirectory(location.file) !== location.file) fail('topology_changed');
  }
  let directory = current.ancestor;
  for (let depth = 0; depth < 128; depth++) {
    if (directory === worktreeRoot) {
      const marker = statMaybe(path.join(directory, '.git'));
      const before = snapshot.gitMarker;
      if (!marker || marker.isSymbolicLink() || !before || marker.dev !== before.dev || marker.ino !== before.ino
        || marker.isFile() !== before.file || (marker.isFile() && (marker.size !== before.size
          || marker.mtimeNs !== before.mtimeNs || marker.ctimeNs !== before.ctimeNs))) fail('topology_changed');
      return;
    }
    if (statMaybe(path.join(directory, '.git'))) fail('topology_changed');
    const parent = path.dirname(directory);
    if (parent === directory) fail('topology_changed');
    directory = parent;
  }
  fail('path_depth_limit');
}

 
function checkedPath(base, parts) {
  let file = base;
  const parents = [];
  for (let i = -1; i < parts.length; i++) {
    if (i >= 0) file = path.join(file, parts[i]);
    const stat = statMaybe(file);
    if (!stat) return { file: path.join(base, ...parts), stat: null, parents };
    if (stat.isSymbolicLink()) fail('layout_linked');
    if (i < parts.length - 1) {
      if (!stat.isDirectory()) fail('layout_parent_invalid');
      parents.push({ file, stat });
    } else return { file, stat, parents };
  }
  fail('layout_path_invalid');
}
const verifyParents = parents => {
  for (const before of parents) {
    const after = statMaybe(before.file);
    if (!sameIdentity(before.stat, after) || !after.isDirectory()) fail('layout_changed');
  }
};
const assertRegular = stat => {
  if (!stat || !stat.isFile()) fail('descriptor_not_regular');
  if (stat.nlink !== 1n) fail('descriptor_hard_linked');
  if (stat.size > BigInt(MAX_DESCRIPTOR_BYTES)) fail('descriptor_too_large');
};
const sameDescriptorStat = (a, b) => sameIdentity(a, b) && a.size === b.size
  && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
 
 
const descriptorPathMatches = (named, handle) => sameDescriptorStat(named, handle)
  || (process.platform === 'win32' && named && named.dev === 0n && handle.dev !== 0n
    && sameDescriptorStat({ ...named, dev: handle.dev }, handle));
const assertDescriptorHandle = stat => {
  assertRegular(stat);
  if (process.platform === 'win32' && (stat.dev === 0n || stat.ino === 0n)) fail('layout_changed');
};

function readDescriptor(location) {
  assertRegular(location.stat);
  const readFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
  let fd, confirmationFd, failure;
  try {
     
     
    fd = fs.openSync(location.file, readFlags);
    const opened = fs.fstatSync(fd, { bigint: true });
    assertDescriptorHandle(opened);
    if (!descriptorPathMatches(location.stat, opened)) fail('layout_changed');
    const bytes = Buffer.alloc(MAX_DESCRIPTOR_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, length);
      if (!count) break;
      length += count;
    }
    if (length > MAX_DESCRIPTOR_BYTES) fail('descriptor_too_large');
    const after = fs.fstatSync(fd, { bigint: true });
    const named = statMaybe(location.file);
    if (!sameDescriptorStat(opened, after) || !descriptorPathMatches(named, after) || named.isSymbolicLink()
      || opened.size !== BigInt(length)) fail('layout_changed');
    if (process.platform === 'win32' && (location.stat.dev === 0n || named.dev === 0n)) {
      confirmationFd = fs.openSync(location.file, readFlags);
      const confirmed = fs.fstatSync(confirmationFd, { bigint: true });
      assertDescriptorHandle(confirmed);
      const finalName = statMaybe(location.file);
      if (!sameDescriptorStat(after, confirmed) || !descriptorPathMatches(finalName, confirmed)
        || finalName.isSymbolicLink()) fail('layout_changed');
    }
    verifyParents(location.parents);
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length)); }
    catch { fail('descriptor_invalid_utf8'); }
  } catch (error) { failure = error; throw error; }
  finally {
     
     
    let closeFailed = false;
    for (const handle of [confirmationFd, fd]) if (handle !== undefined) {
      try { fs.closeSync(handle); } catch { closeFailed = true; }
    }
    if (closeFailed && !failure) fail('layout_unreadable');
  }
}

function decodeDescriptor(text, scope) {
  let data;
  try { data = JSON.parse(text); } catch { fail('descriptor_invalid_json'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('descriptor_invalid');
  const keys = Object.keys(data);
  if (keys.length !== FIELDS.length || keys.some(key => !FIELDS.includes(key))) fail('descriptor_invalid');
   
   
  const sourceKeys = [...text.matchAll(/"((?:[^"\\]|\\.)*)"\s*:/g)].map(match => JSON.parse(`"${match[1]}"`));
  if (sourceKeys.length !== keys.length || new Set(sourceKeys).size !== keys.length) fail('descriptor_duplicate_key');
  if (typeof data.schema !== 'string' || !Number.isSafeInteger(data.schemaVersion) || data.schemaVersion < 1
    || typeof data.scope !== 'string' || !Number.isSafeInteger(data.generation) || data.generation < 1
    || typeof data.layout !== 'string' || !Number.isSafeInteger(data.requiredWriterProtocol)
    || data.requiredWriterProtocol < 1) fail('descriptor_invalid');
  if (data.scope !== scope) fail('descriptor_scope_mismatch');
  if (data.schema !== 'leerness.runtime-layout/v1' || data.schemaVersion !== 1
    || data.requiredWriterProtocol !== 1 || data.layout !== 'legacy') fail('layout_unsupported');
  return data;
}

function inspectLockSibling(directory, name, remainingMs) {
  const file = path.join(directory, name);
  const deadline = performance.now() + Math.min(25, remainingMs());
  for (let attempt = 1; ; attempt++) {
    try { return fs.lstatSync(file, { bigint: true }); }
    catch (error) {
      const remaining = Math.min(deadline - performance.now(), remainingMs());
      if (error.code === 'ENOENT') {
        if (process.platform === 'win32' && attempt === 1 && remaining > 0) continue;
        return null;
      }
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 3 || remaining <= 0) {
        throw Object.assign(new Error('Lock directory inspection failed.'), { reasonCode: 'layout_unreadable',
          diagnostic: { syscall: 'lstat', path: path.join('.leerness', name), osCode: error.code, attempts: attempt } });
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(5, remaining));
    }
  }
}

function standaloneEntryAllowed(directory, name, remainingMs) {
  const installMarker = INSTALL_MARKER_CREATE_FILE.test(name);
  const knownDirectory = STANDALONE_STORE_DIRECTORIES.has(name);
  const recovery = ROLE_RECOVERY_DIRECTORY.test(name);
  const auxiliary = STORE_AUXILIARY.exec(name);
  const knownAuxiliary = auxiliary && STANDALONE_STORE_FILES.has(auxiliary[1])
    && (!auxiliary[2].startsWith('corrupt-') || auxiliary[1].endsWith('.json'));
   
  if (!STANDALONE_STORE_FILES.has(name) && !knownDirectory && !recovery && !knownAuxiliary && !STORE_CREATE_FILE.test(name) && !installMarker) return false;
  const stat = knownAuxiliary && auxiliary[2].startsWith('lock')
    ? inspectLockSibling(directory, name, remainingMs) : statMaybe(path.join(directory, name));
   
   
  if (!stat) return true;
  if (stat.isSymbolicLink()) return false;
  if (installMarker) return stat.isFile() && stat.nlink === 1n;
  if (recovery) {
    const store = statMaybe(path.join(directory, 'agent-roles.json'));
    return stat.isDirectory() && store && store.isFile() && !store.isSymbolicLink();
  }
  return knownDirectory || (knownAuxiliary && auxiliary[2].startsWith('lock')) ? stat.isDirectory() : stat.isFile();
}

function validateWorkspace(root, remainingMs) {
  const snapshot = W.inspectWorkspace(root);
  if (snapshot.legacy.inspectionError || snapshot.canonical.inspectionError) fail('workspace_unreadable');
  W.selectWorkspaceDirName(snapshot, envValue('LEERNESS_WORKSPACE_DIR'));
  if (snapshot.legacy.exists && !snapshot.legacy.live && snapshot.legacy.entries.length) fail('workspace_ambiguous');
  if (snapshot.canonical.foreign) {
    const standalone = snapshot.canonical.isDirectory && snapshot.canonical.nonSubstrateEntries
      .every(name => standaloneEntryAllowed(snapshot.canonical.abs, name, remainingMs));
     
     
    if (!standalone || snapshot.legacy.live) fail('workspace_ambiguous');
  }
}

function disposition(reasonCode, scope = 'unknown', observedLayout = 'unknown') {
  const compatible = reasonCode === 'legacy_absent' || reasonCode === 'legacy_supported';
  return { schema: 'leerness.runtime-compatibility/v1', schemaVersion: 1, ok: compatible, compatible,
    writeDisposition: compatible ? 'allowed' : 'blocked', reasonCode, scope, observedLayout,
    supportedWriterProtocol: 1, activationSupported: false, workspaceAdmission: 'operation-start' };
}
function failureReport(error, scope) {
  const known = error instanceof SG.StatePathError || error instanceof W.WorkspaceDirectoryError;
  const reason = error.reasonCode || (known ? String(error.code).replace(/^E_/, '').toLowerCase() : 'layout_unreadable');
  const report = disposition(reason, scope, reason === 'layout_unsupported' ? 'unsupported' : 'unknown');
  if (error.diagnostic) report.diagnostic = error.diagnostic;
  return report;
}

function inspectSnapshot(snapshot) {
  const { root, ancestor, git, scope } = snapshot;
  try {
    checkDiscoveryOverrides();
     
    const current = projectLocation(root);
    if (current.root !== root) fail('layout_changed');
    const ancestorNow = SG.canonicalDirectory(ancestor);
    if (ancestorNow !== ancestor) fail('layout_changed');
    verifyTopology(snapshot, current);
     
     
     
     
     
    const canonical = name => checkedPath(root, [W.CANONICAL_WORKSPACE_DIR, 'cache', name]);
    const alternate = name => checkedPath(root, [W.LEGACY_WORKSPACE_DIR, 'cache', name]);
    if (alternate('state-layout.json').stat || alternate('state-runtime').stat) fail('alternate_layout_present');
    const localDescriptor = canonical('state-layout.json');
    const localRuntime = canonical('state-runtime');
    if (git && (localDescriptor.stat || localRuntime.stat)) fail('backend_transition_unresolved');
    if (!git && localRuntime.stat) fail('runtime_without_compatible_layout');
    const location = git ? checkedPath(git.gitDir, ['leerness', 'layout.json']) : localDescriptor;
    if (git && checkedPath(git.gitDir, ['leerness', 'projects']).stat) fail('runtime_without_compatible_layout');
    if (!location.stat) return disposition('legacy_absent', scope, 'legacy');
    decodeDescriptor(readDescriptor(location), scope);
    return disposition('legacy_supported', scope, 'legacy');
  } catch (error) { return failureReport(error, scope); }
}

 
const statIdentity = stat => stat && Object.freeze({ dev: stat.dev, ino: stat.ino, file: stat.isFile(),
  size: stat.size, mtimeNs: stat.mtimeNs, ctimeNs: stat.ctimeNs });

function createRuntimeCompatibilityReader(root = process.cwd(), remainingMs = () => 25) {
  try {
    checkDiscoveryOverrides();
    const location = projectLocation(root);
    const git = optionalGit(location.ancestor);
    validateWorkspace(location.root, remainingMs);
    const topologyDirectories = Object.freeze((git ? [...new Set([git.worktreeRoot, git.gitDir])] : [])
      .map(file => Object.freeze({ file, stat: statIdentity(statMaybe(file)) })));
    if (topologyDirectories.some(value => !value.stat)) fail('topology_changed');
    const gitMarker = git ? statIdentity(statMaybe(path.join(git.worktreeRoot, '.git'))) : null;
    const snapshot = Object.freeze({ ...location, git: git && Object.freeze({ ...git }), topologyDirectories, gitMarker,
      scope: git ? 'worktree' : 'project-local' });
    return createRuntimeSnapshotReader(snapshot);
  } catch (error) { return () => failureReport(error, 'unknown'); }
}
 
 
 
function createRuntimeSnapshotReader(snapshot) {
  const valid = !!snapshot && typeof snapshot === 'object' && typeof snapshot.root === 'string'
    && typeof snapshot.ancestor === 'string' && Array.isArray(snapshot.topologyDirectories);
  if (!valid) return () => disposition('layout_unreadable');
  const reader = () => inspectSnapshot(snapshot);
  reader.snapshot = snapshot;
  return reader;
}
const inspectRuntimeCompatibility = root => createRuntimeCompatibilityReader(root)();
 
 
function canonicalRuntimeRoot(root) {
  try { return projectLocation(root).root; }
  catch (error) {
    throw Object.assign(new Error('Runtime project identity could not be accepted.'), {
      code: 'E_RUNTIME_LAYOUT_INCOMPATIBLE', reasonCode: failureReport(error, 'unknown').reasonCode,
    });
  }
}
 
 
 
function createRuntimeWriterAdmission(root = process.cwd(), lockWaitMs) {
  let waitedForLock = false;
  const clock = () => Number(process.hrtime.bigint() / 1000000n);
  const started = clock();
  const result = reader => ({ reader, waitedForLock, lockWaitedMs: waitedForLock ? clock() - started : 0 });
  try {
    const location = projectLocation(root);
    const lock = path.join(location.root, '.leerness-workspace-migration.lock');
    const configured = lockWaitMs === undefined ? envValue('LEERNESS_WORKSPACE_MIGRATION_LOCK_WAIT_MS') : lockWaitMs;
    const parsed = configured === '' || configured === undefined ? NaN : Number(configured);
    const budget = Number.isFinite(parsed) ? Math.max(0, Math.min(60000, parsed)) : 10000;
     
     
    const lockWait = W.migrationLockWait(lock, budget, W.MIGRATION_LOCK_MAX_WAIT_MS, clock);
    let lastLockStat = null;
    const contention = () => {
      waitedForLock = true;
      if (lockWait.expired(lastLockStat)) fail('workspace_dir_migration_locked');
    };
    const pending = () => {
      const stat = statMaybe(lock);
      lastLockStat = stat;
      if (!stat) return false;
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1n) fail('workspace_dir_migration_locked');
      return true;
    };
    let refreshedConflict = false;
    for (;;) {
      while (pending()) {
        contention();
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Math.min(25, lockWait.remainingMs())));
      }
      const reader = createRuntimeCompatibilityReader(location.root, lockWait.remainingMs);
      const report = reader();
      const workspaceConflict = ['workspace_dir_conflict', 'workspace_ambiguous'].includes(report.reasonCode);
       
       
      if (!report.compatible && !workspaceConflict) return result(() => report);
       
       
      if (pending()) { contention(); continue; }
       
       
       
      if (!refreshedConflict && workspaceConflict) {
        refreshedConflict = true;
        continue;
      }
      return result(reader);
    }
  } catch (error) { return result(() => failureReport(error, 'unknown')); }
}
function assertRuntimeWriteAllowed(root) {
  const report = createRuntimeWriterAdmission(root).reader();
  if (report.compatible) return report;
  throw Object.assign(new Error('Runtime layout is incompatible; no metadata write is allowed.'), {
    code: 'E_RUNTIME_LAYOUT_INCOMPATIBLE', reasonCode: report.reasonCode, ...(report.diagnostic ? { diagnostic: report.diagnostic } : {}),
  });
}

module.exports = { MAX_DESCRIPTOR_BYTES, createRuntimeCompatibilityReader, createRuntimeSnapshotReader, inspectRuntimeCompatibility,
  assertRuntimeWriteAllowed, createRuntimeWriterAdmission, canonicalRuntimeRoot };
