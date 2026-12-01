// lib/graph-collectors.js — live repository & harness collectors for leerness.html
//   Collects linked Git worktrees, local branches, project folder/file volume &
//   dependency topology, and read-only operational signals (previews, bugfix probes,
//   routing log, drift/handoff freshness).
//   - All Git invocations go through lib/git.js (single chokepoint, scrubbed env,
//     --no-optional-locks, shell: false).
//   - Never embeds raw file contents or local .env files; every returned string is
//     also sanitized by _deepSafe() in lib/graph.js prior to HTML embedding.
'use strict';
const fs = require('fs');
const path = require('path');
const { exists } = require('./io');
const { captureCheckedFileInput } = require('./memory-input');
const { _loadPreviewsChecked } = require('./clarify');
const { _siblingScopeOk } = require('./bugfix');
const { hasCredentialMarker, redactSecrets } = require('./pure-utils');
const { validateBaseline } = require('./claims-baseline');
const { gitSpawn } = require('./git');

const MAX_SCAN_FILES = 1800;
const MAX_SCAN_DEPTH = 5;
const MAX_LINE_SCAN_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_BYTES = 32 * 1024 * 1024;
const MAX_STATUS_WORKTREES = 16;
const MAX_AHEAD_HEADS = 18;
const MAX_TOUCHED_WORKTREES = 16;

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.claude', '.remote-mcp', '.impeccable',
  '.leerness-backup', '_artifacts', '_archive', '_bench', '_pkg-source', '_reports', '_worktrees', '_tmp',
  '.cursor', '.codex', '.agents', '.viewwork', 'dist', 'build', 'coverage', '.next', '.nuxt', '.venv', 'venv', '__pycache__',
]);
const SKIP_LEERNESS_SUB = new Set([
  'archive', 'cache', 'runs', 'previews', 'backups', 'snapshots', 'reviews', 'optimization',
  'tmp', 'logs', 'quarantine', 'recovery', 'memory-archive', '_reports', '_tmp',
]);

function _git(cwd, args, timeoutMs = 4000) {
  try {
    const argv = ['-C', cwd, '-c', 'core.fsmonitor=false', ...args];
    const r = gitSpawn(argv, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 });
    if (r && r.status === 0 && typeof r.stdout === 'string') return r.stdout;
  } catch {}
  return null;
}

function _normPath(p) {
  const normalized = path.resolve(String(p || '')).replace(/\\/g, '/');
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function _classifyWorktreeGroup(wtPath, primaryPath, branch) {
  const norm = String(wtPath || '').replace(/\\/g, '/');
  const low = norm.toLowerCase();
  if (_normPath(wtPath) === _normPath(primaryPath)) return 'primary/.claude';
  if (low.includes('/.claude/worktrees/')) return 'primary/.claude';
  if (/\/lw\/[^/]+$/i.test(norm) || low.includes('/lw/')) return 'lw/active';
  if (low.includes('codex/release') || /^codex\/release/i.test(branch || '')) return 'codex/release';
  if (low.includes('codex/stabilize') || /^codex\/stabilize/i.test(branch || '')) return 'codex/stabilize';
  if (low.includes('codex/acceptance') || /^codex\/acceptance/i.test(branch || '')) return 'codex/acceptance';
  if (low.includes('codex/') || /^codex\//i.test(branch || '') || low.includes('worktree')) return 'codex/other';
  return 'linked/active';
}

function _handoffAgeDays(dirPath, reader) {
  const hp = path.join(dirPath, '.leerness', 'session-handoff.md');
  if (reader && !reader.exists(hp)) return null;
  try {
    const txt = reader ? reader.read(hp) : captureCheckedFileInput(hp, { maxBytes: MAX_LINE_SCAN_BYTES }).bytes?.toString('utf8');
    if (!txt) return null;
    let region = txt;
    try {
      const r = require('./context-current').currentHandoffRegion(txt);
      if (r !== null) region = r;
    } catch {}
    const allGen = [...region.matchAll(/Last generated:\s*([\d\-T:.Z]+)/g)];
    if (allGen.length) {
      const ts = new Date(allGen[allGen.length - 1][1]).getTime();
      if (Number.isFinite(ts)) return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
    }
    return Math.max(0, Math.floor((Date.now() - fs.statSync(hp).mtimeMs) / 86400000));
  } catch (error) {
    if (reader) throw error;
    return null;
  }
}

function _branchPrefix(name) {
  const s = String(name || '');
  const idx = s.indexOf('/');
  return idx > 0 ? s.slice(0, idx) : 'root';
}

function _extractTaskRefs(text) {
  const m = String(text || '').match(/\b[TM]-\d{3,}\b/g);
  return m ? [...new Set(m)].slice(0, 6) : [];
}

function _collectSingleRepo(repoRoot, repoPrefix, budget) {
  const gitRoot = path.resolve(repoRoot);
  const nowMs = Date.now();

  // 1. Local branches in one fast call
  const branchFmt = '%(refname:short)%09%(objectname)%09%(committerdate:short)%09%(committerdate:unix)%09%(subject)';
  const brRaw = _git(gitRoot, ['for-each-ref', '--sort=-committerdate', `--format=${branchFmt}`, 'refs/heads'], 4000) || '';
  const branches = [];
  const brByName = new Map();
  const commitByHead = new Map();

  for (const line of brRaw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const name = (parts[0] || '').trim();
    if (!name) continue;
    const head = (parts[1] || '').trim();
    const date = (parts[2] || '').trim();
    const unix = Number(parts[3]) || 0;
    const subject = (parts.slice(4).join('\t') || '').trim();
    const ageDays = unix > 0 ? Math.max(0, Math.floor((nowMs / 1000 - unix) / 86400)) : 0;
    const displayName = repoPrefix ? `${repoPrefix}/${name}` : name;
    const rec = { name: displayName, _rawName: name, head, date, ageDays, subject, prefix: repoPrefix || _branchPrefix(name) };
    branches.push(rec);
    brByName.set(name, rec);
    if (head && !commitByHead.has(head)) commitByHead.set(head, { date, ageDays, subject });
  }

  // Resolve comparison base branch (main -> master -> first branch)
  let baseBranch = 'main';
  if (!brByName.has('main')) {
    if (brByName.has('master')) baseBranch = 'master';
    else if (branches.length) baseBranch = branches[0]._rawName;
  }
  const hasBase = brByName.has(baseBranch);

  // 2. Linked worktrees in one fast call
  const wtRaw = _git(gitRoot, ['worktree', 'list', '--porcelain', '-z'], 4000) || '';
  const rawWts = [];
  let cur = null;
  for (const line of wtRaw.split('\0')) {
    if (!line.trim()) {
      if (cur && cur.path) rawWts.push(cur);
      cur = null;
      continue;
    }
    if (line.startsWith('worktree ')) {
      if (cur && cur.path) rawWts.push(cur);
      cur = { path: line.slice(9), head: '', branch: '', detached: false, prunable: false, locked: false, bare: false };
    } else if (cur) {
      if (line.startsWith('HEAD ')) cur.head = line.slice(5).trim();
      else if (line.startsWith('branch ')) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, '');
      else if (line === 'detached') cur.detached = true;
      else if (line === 'bare') cur.bare = true;
      else if (line.startsWith('prunable')) cur.prunable = true;
      else if (line.startsWith('locked')) cur.locked = true;
    }
  }
  if (cur && cur.path) rawWts.push(cur);

  // 3. Batch-fetch commit metadata for detached/orphan worktree HEADs not in refs/heads
  const missingHeads = [...new Set(rawWts.map(w => w.head).filter(h => h && !commitByHead.has(h)))];
  for (let i = 0; i < missingHeads.length; i += 50) {
    const chunk = missingHeads.slice(i, i + 50);
    const out = _git(gitRoot, ['show', '-s', '--format=%H\t%cs\t%ct\t%s', ...chunk], 4000) || '';
    for (const ln of out.split(/\r?\n/)) {
      if (!ln.trim()) continue;
      const ps = ln.split('\t');
      const sh = (ps[0] || '').trim();
      if (!sh) continue;
      const date = (ps[1] || '').trim();
      const unix = Number(ps[2]) || 0;
      const subject = (ps.slice(3).join('\t') || '').trim();
      const ageDays = unix > 0 ? Math.max(0, Math.floor((nowMs / 1000 - unix) / 86400)) : 0;
      commitByHead.set(sh, { date, ageDays, subject });
    }
  }

  // Build worktree records + shared HEAD counts
  const primaryPath = rawWts.length ? rawWts[0].path : gitRoot;
  const headCounts = Object.create(null);
  for (const w of rawWts) if (w.head) headCounts[w.head] = (headCounts[w.head] || 0) + 1;

  const worktrees = rawWts.map((w, idx) => {
    const isPrimary = idx === 0 || _normPath(w.path) === _normPath(primaryPath);
    const brRec = w.branch ? brByName.get(w.branch) : null;
    const cm = brRec || commitByHead.get(w.head) || { date: '', ageDays: 0, subject: '' };
    const wtPathClean = w.path.replace(/\\/g, '/');
    const name = path.basename(wtPathClean);
    const group = _classifyWorktreeGroup(w.path, primaryPath, w.branch);
    const hasLeerness = exists(path.join(w.path, '.leerness'));
    return {
      id: 'wt:' + (repoPrefix ? repoPrefix + ':' : '') + idx + ':' + name,
      name,
      path: wtPathClean,
      branch: w.branch || '',
      head: w.head || '',
      detached: !!w.detached,
      prunable: !!w.prunable,
      locked: !!w.locked,
      isPrimary,
      group,
      date: cm.date || '',
      ageDays: cm.ageDays || 0,
      subject: cm.subject || '',
      baseBranch, repoRoot: gitRoot,
      ahead: null,
      behind: null,
      dirty: null,
      modified: null,
      untracked: null,
      sharedHeadCount: headCounts[w.head] || 1,
      hasLeerness,
      handoffAgeDays: null,
      taskIds: _extractTaskRefs((w.branch || '') + ' ' + (cm.subject || '')),
      _dirtyFiles: [],
      _gitRoot: gitRoot,
    };
  });

  // 4. Prioritize active/recent worktrees for bounded live git status & ahead/behind checks
  const rankForProbe = (w) => {
    let s = 0;
    if (_normPath(w.path) === _normPath(repoRoot)) s += 2000;
    if (w.isPrimary) s += 1000;
    if (w.group === 'lw/active') s += 400;
    if (w.group === 'primary/.claude') s += 300;
    if (w.ageDays <= 14) s += 200 - w.ageDays * 10;
    if (!w.prunable) s += 50;
    return s;
  };
  const ordered = worktrees.slice().sort((a, b) => rankForProbe(b) - rankForProbe(a));

  for (const w of ordered) {
    if (budget.status <= 0) break;
    if (w.prunable || !exists(w.path)) continue;
    budget.status--;
    if (w.hasLeerness) w.handoffAgeDays = _handoffAgeDays(w.path);
    const st = _git(w.path, ['status', '--porcelain=v1', '-z'], 2500);
    if (st == null) continue;
    let mod = 0, unt = 0;
    const df = [];
    const records = st.split('\0');
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (!record) continue;
      if (record.startsWith('??')) unt++;
      else mod++;
      const rel = record.slice(3);
      if (!rel.split('/').some(isPrivateEnvName)) df.push(rel);
      if (/[RC]/.test(record.slice(0, 2))) i++; // -z puts the rename source in the next field.
    }
    w.modified = mod;
    w.untracked = unt;
    w.dirty = mod + unt;
    w._dirtyFiles = df.slice(0, 24);
  }

  // 5. Ahead/behind vs baseBranch for unique HEADs (bounded & cached)
  if (hasBase) {
    const abCache = new Map();
    const baseHead = brByName.get(baseBranch).head;
    if (baseHead) abCache.set(baseHead, [0, 0]);
    for (const w of ordered) {
      if (!w.head) continue;
      if (abCache.has(w.head)) {
        const pair = abCache.get(w.head);
        w.behind = pair[0];
        w.ahead = pair[1];
        continue;
      }
      if (budget.divergence <= 0) continue;
      budget.divergence--;
      const lr = _git(gitRoot, ['rev-list', '--left-right', '--count', `${baseBranch}...${w.head}`], 2500);
      if (lr) {
        const ps = lr.trim().split(/\s+/);
        const behind = Number(ps[0]) || 0;
        const ahead = Number(ps[1]) || 0;
        abCache.set(w.head, [behind, ahead]);
        w.behind = behind;
        w.ahead = ahead;
      }
    }
    for (const w of worktrees) {
      if (w.head && abCache.has(w.head)) {
        const pair = abCache.get(w.head);
        w.behind = pair[0];
        w.ahead = pair[1];
      }
    }
  }

  const linkedNames = new Map(worktrees.filter(w => w.branch).map(w => [w.branch, w.name]));
  for (const b of branches) {
    b.isMain = b._rawName === baseBranch;
    b.worktree = linkedNames.get(b._rawName) || null;
    b.refName = b._rawName;
    b.baseBranch = baseBranch;
    b.repoRoot = gitRoot;
    b.head = b.head.slice(0, 8);
    delete b._rawName;
  }
  return { worktrees, branches, baseBranch, gitRoot };
}

function collectWorktreesAndBranches(root) {
  const budget = { status: MAX_STATUS_WORKTREES, divergence: MAX_AHEAD_HEADS };
  const topOut = _git(root, ['rev-parse', '--show-toplevel'], 3000);
  if (topOut) return _collectSingleRepo(topOut.trim(), '', budget);

  // Parent meta-workspace fallback: discover depth-1 child Git repositories (e.g. leerness-pkg, leerness-site)
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { entries = []; }
  const childRepos = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const nm = e.name;
    if (nm.startsWith('.') || nm.startsWith('_') || SKIP_DIRS.has(nm) || /[\x00-\x1f\uE000-\uF8FF]/.test(nm)) continue;
    const full = path.join(root, nm);
    if (exists(path.join(full, '.git'))) childRepos.push({ name: nm, full });
    if (childRepos.length >= 6) break;
  }
  if (!childRepos.length) return { worktrees: [], branches: [], baseBranch: 'main', gitRoot: null };

  const allWts = [];
  const allBrs = [];
  let primaryGitRoot = childRepos[0].full;
  let primaryBase = 'main';
  let maxWts = -1;
  for (const cr of childRepos) {
    const remaining = childRepos.length - childRepos.indexOf(cr);
    const allowance = { status: Math.ceil(budget.status / remaining), divergence: Math.ceil(budget.divergence / remaining) };
    const share = { ...allowance };
    const res = _collectSingleRepo(cr.full, childRepos.length > 1 ? cr.name : '', share);
    budget.status -= allowance.status - share.status;
    budget.divergence -= allowance.divergence - share.divergence;
    if (res.worktrees.length > maxWts) {
      maxWts = res.worktrees.length;
      primaryGitRoot = res.gitRoot;
      primaryBase = res.baseBranch;
    }
    allWts.push(...res.worktrees);
    allBrs.push(...res.branches);
  }
  return { worktrees: allWts, branches: allBrs, baseBranch: primaryBase, gitRoot: primaryGitRoot };
}

function _domainSubgroup(top, rel) {
  if (top === 'lib' || top === 'scripts' || top === 'docs' || top === 'src') {
    const segs = rel.split('/');
    if (segs.length > 2) return segs[1];
    const base = path.posix.basename(rel);
    if (/^ui-|^openai-/.test(base)) return 'ui-review';
    if (/^memory-/.test(base)) return 'memory';
    if (/^test-|^e2e|^smoke|^lint|^mutation|^platform|^ci-|^which-|^parent-|^release-|^verify-code/.test(base)) return 'testing';
    if (/^review-/.test(base)) return 'review';
    if (/^state-|^runtime-|^workspace-|^lock|^store-|^file-lease|^shared-state|^execution-ledger|^race-/.test(base)) return 'runtime-state';
    if (/^handoff|^session-close|^context-|^managed-|^plan-|^rule-|^mode-|^audit-|^env-|^brief-|^generation-|^install-|^authoring-|^reminder-|^teams-|^feature-graph-|^plain-|^harness-text|^i18n|^history-retention/.test(base)) return 'harness-text';
    if (/^agent|^role-|^provider-|^github-|^slash/.test(base)) return 'agents-roles';
    if (/^graph|^dashboard|^library|^clarify|^preview|^tech-profile|^toggles/.test(base)) return 'views-controls';
    return 'core';
  }
  const parts = rel.split('/');
  return parts.length > 2 ? parts[1] : '';
}

function isPrivateEnvName(name) {
  return /^\.env(?:$|\.)/i.test(name) && name !== '.env.example';
}

function collectVolumeTree(root, rd, decisions, lessons, ops, worktrees, gitRoot, output) {
  let sourceBudget = MAX_SOURCE_BYTES;
  let partialLines = false;
  const files = [];
  let truncatedScan = false;

  // Visit shallow sources first. A large hidden archive must not consume the
  // complete project budget before the source and entry-point folders are seen.
  const pending = [{ dir: root, relPrefix: '', depth: 1 }];
  for (let i = 0; i < pending.length; i++) {
    if (files.length >= MAX_SCAN_FILES) { truncatedScan = true; break; }
    const { dir, relPrefix, depth } = pending[i];
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => Number(a.name.startsWith('.')) - Number(b.name.startsWith('.'))
      || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (files.length >= MAX_SCAN_FILES) { truncatedScan = true; break; }
      const nm = e.name;
      if (isPrivateEnvName(nm) || (e.isDirectory() && nm === '.env.example') || SKIP_DIRS.has(nm) || nm.startsWith('.tmp-') || /[\x00-\x1f\uE000-\uF8FF]/.test(nm)) continue;
      const full = path.join(dir, nm);
      const rel = relPrefix ? `${relPrefix}/${nm}` : nm;
      if (output && (_normPath(full) === _normPath(output + '.lock')
        || nm.startsWith('.' + path.basename(output) + '.publish-cas-'))) continue;
      if (e.isDirectory()) {
        if (relPrefix === '.leerness' && (SKIP_LEERNESS_SUB.has(nm) || /backup|archive|evidence|^preserved-docs-|^main-state-window-/i.test(nm))) continue;
        if (depth >= MAX_SCAN_DEPTH) { truncatedScan = true; continue; }
        if (pending.length >= MAX_SCAN_FILES * 2) { truncatedScan = true; continue; }
        pending.push({ dir: full, relPrefix: rel, depth: depth + 1 });
      } else if (e.isFile()) {
        if (nm === 'leerness.html' || nm === 'roadmap.html' || nm.endsWith('.tgz') || nm.endsWith('.log')) continue;
        if (output && _normPath(full) === _normPath(output)) continue;
        try {
          const st = fs.lstatSync(full);
          if (!st.isFile() || st.nlink !== 1) continue;
          const ext = path.extname(nm).toLowerCase();
          let lines = 0;
          const reqs = [];
          if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.md', '.yml', '.yaml', '.sh', '.ps1', '.py', '.go', '.rs'].includes(ext)) {
            if (st.size > Math.min(MAX_LINE_SCAN_BYTES, sourceBudget)) {
              partialLines = true;
            } else {
              const bytes = captureCheckedFileInput(full, { maxBytes: Math.min(sourceBudget, MAX_LINE_SCAN_BYTES) }).bytes;
              if (!bytes) continue;
              sourceBudget -= bytes.length;
              const txt = bytes.toString('utf8');
              lines = txt.split(/\r?\n/).length;
              if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'].includes(ext)) {
                const reqMatches = txt.matchAll(/(?:require\(\s*['"](\.[^'"]+)['"]\s*\)|from\s+['"](\.[^'"]+)['"])/g);
                for (const m of reqMatches) {
                  const rawSpec = m[1] || m[2];
                  if (!rawSpec) continue;
                  const tgt = path.posix.normalize(path.posix.join(path.posix.dirname(rel), rawSpec));
                  reqs.push(tgt);
                }
              }
            }
          }
          const top = rel.includes('/') ? rel.split('/')[0] : '';
          const sub = _domainSubgroup(top, rel);
          files.push({ rel, name: nm, top, sub, bytes: st.size, lines, ext, reqs: [...new Set(reqs)] });
        } catch {}
      }
    }
  }

  // Resolve relative require/import specs against actual scanned files
  const fileSet = new Set(files.map(f => f.rel));
  const usedByMap = Object.create(null);
  for (const f of files) {
    const resolved = [];
    for (const r of f.reqs) {
      let hit = null;
      if (fileSet.has(r)) hit = r;
      else {
        for (const ext of ['.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '/index.js', '/index.ts']) {
          if (fileSet.has(r + ext)) { hit = r + ext; break; }
        }
      }
      if (hit && hit !== f.rel && !resolved.includes(hit)) {
        resolved.push(hit);
        if (!usedByMap[hit]) usedByMap[hit] = [];
        if (!usedByMap[hit].includes(f.rel)) usedByMap[hit].push(f.rel);
      }
    }
    f.reqs = resolved;
  }

  // Map harness ontology items (tasks, decisions, lessons, bugfix) to files
  const fileOnt = Object.create(null);
  const ensureOnt = (rel) => (fileOnt[rel] = fileOnt[rel] || { tasks: [], decisions: [], lessons: [], bugfix: [] });
  const stemIndex = files
    .map(f => ({ rel: f.rel, lowName: f.name.toLowerCase(), stem: f.name.replace(/\.[^.]+$/, '').toLowerCase() }))
    .filter(x => x.stem.length >= 7);

  const matchRefs = (text, kind, itemId) => {
    const s = String(text || '');
    if (!s) return;
    const pathHits = s.match(/\b(?:lib|bin|scripts|docs|src|app|packages|\.leerness|\.github)\/[\w./-]+/g) || [];
    for (const p of pathHits) {
      if (fileSet.has(p)) {
        const o = ensureOnt(p);
        if (o[kind].length < 18 && !o[kind].includes(itemId)) o[kind].push(itemId);
      }
    }
    const low = s.toLowerCase();
    for (const f of stemIndex) {
      if (low.includes(f.lowName) || low.includes(f.stem)) {
        const o = ensureOnt(f.rel);
        if (o[kind].length < 18 && !o[kind].includes(itemId)) o[kind].push(itemId);
      }
    }
  };
  for (const t of ((rd && rd.tasks) || [])) matchRefs(`${t.request || ''} ${t.id || ''}`, 'tasks', t.id);
  for (const d of (decisions || [])) matchRefs(`${d.decision || d.title || d.label || ''} ${d.reason || ''}`, 'decisions', d.id || 'D');
  for (const l of (lessons || [])) matchRefs(`${l.title || l.lesson || l.text || l.label || ''}`, 'lessons', l.id || 'L');
  for (const b of ((ops && ops.bugfix) || [])) matchRefs(`${b.repro || ''} ${b.id || ''}`, 'bugfix', b.id);

  // Map active/dirty worktree touched files
  const fileWts = Object.create(null);
  const wtTouchedFiles = Object.create(null);
  const relFromGitRoot = gitRoot ? path.relative(gitRoot, root).replace(/\\/g, '/') : '';
  const sampleWts = (worktrees || [])
    .filter(w => w.dirty > 0 || w.isPrimary || (w.group === 'lw/active' && w.ageDays <= 5))
    .sort((a, b) => (b.dirty - a.dirty) || ((b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0)) || (a.ageDays - b.ageDays))
    .slice(0, MAX_TOUCHED_WORKTREES);

  // One name-only query per sampled repository. Full IDs keep repositories and
  // commits distinct even when Git chooses different abbreviation lengths.
  const groups = new Map(), commitFilesByRepo = new Map();
  for (const w of sampleWts) {
    if (!w.head) continue;
    if (!groups.has(w._gitRoot)) groups.set(w._gitRoot, new Set());
    groups.get(w._gitRoot).add(w.head);
  }
  for (const [repo, heads] of groups) {
    const filesByHead = new Map();
    const raw = _git(repo, ['-c', 'core.quotePath=false', 'show', '--name-only', '--format=commit:%H', ...heads, '--']) || '';
    let current;
    for (const line of raw.split(/\r?\n/)) {
      if (line.startsWith('commit:') && heads.has(line.slice(7))) {
        current = [];
        filesByHead.set(line.slice(7), current);
      } else if (line && current) current.push(line);
    }
    commitFilesByRepo.set(repo, filesByHead);
  }

  for (const w of sampleWts) {
    const dirtyPaths = new Set(w._dirtyFiles || []);
    const touched = new Set(dirtyPaths);
    for (const fp of (commitFilesByRepo.get(w._gitRoot)?.get(w.head) || [])) touched.add(fp);
    const wGitRoot = w._gitRoot || gitRoot;
    const childPrefix = wGitRoot ? path.relative(root, wGitRoot).replace(/\\/g, '/') : '';
    const isChildRepo = childPrefix && !childPrefix.startsWith('..') && !path.isAbsolute(childPrefix);
    const matched = new Map();
    for (const fp of touched) {
      let normFp = fp;
      if (isChildRepo) normFp = `${childPrefix}/${fp}`;
      else if (relFromGitRoot && !relFromGitRoot.startsWith('..')) {
        if (!fp.startsWith(relFromGitRoot + '/')) continue;
        normFp = fp.slice(relFromGitRoot.length + 1);
      }
      if (fileSet.has(normFp)) matched.set(normFp, dirtyPaths.has(fp));
    }
    if (matched.size) wtTouchedFiles[w.id] = [...matched.keys()].slice(0, 16);
    for (const [fp, dirty] of matched) {
      if (!fileWts[fp]) fileWts[fp] = [];
      fileWts[fp].push({ id: w.id, name: w.name, dirty, branch: w.branch || '(detached)' });
    }
  }

  // Strip internal _dirtyFiles / _gitRoot before serialization
  for (const w of (worktrees || [])) { delete w._dirtyFiles; delete w._gitRoot; w.oid = w.head; w.head = w.head.slice(0, 8); }

  // Build hierarchical Volume Tree: root -> top dir -> subgroup -> files
  const topMap = Object.create(null);
  for (const f of files) {
    const ont = fileOnt[f.rel] || { tasks: [], decisions: [], lessons: [], bugfix: [] };
    const wts = fileWts[f.rel] || [];
    const fNode = {
      id: 'f:' + f.rel,
      rel: f.rel,
      name: f.name,
      kind: 'file',
      bytes: f.bytes,
      lines: f.lines,
      files: 1,
      ext: f.ext || '',
      reqs: f.reqs,
      usedBy: (usedByMap[f.rel] || []).slice(0, 20),
      tasks: ont.tasks.slice(0, 12),
      decisions: ont.decisions.slice(0, 8),
      lessons: ont.lessons.slice(0, 6),
      bugfix: ont.bugfix.slice(0, 6),
      worktrees: wts,
      dirtyWorktreeCount: wts.filter(x => x.dirty).length,
      dirtyFileCount: Number(wts.some(x => x.dirty)),
    };
    fNode.ontCount = fNode.tasks.length + fNode.decisions.length + fNode.lessons.length + fNode.bugfix.length + fNode.reqs.length;

    const tk = f.top;
    if (!topMap[tk]) {
      topMap[tk] = { id: 'd:' + tk, rel: tk || '.', name: tk === '' ? '루트 설정 · 문서' : tk + '/', kind: 'dir', childrenMap: Object.create(null), directFiles: [] };
    }
    if (f.sub) {
      const sk = `${tk}/${f.sub}`;
      if (!topMap[tk].childrenMap[sk]) {
        topMap[tk].childrenMap[sk] = { id: 'd:' + sk, rel: sk, name: f.sub, kind: 'dir', children: [] };
      }
      topMap[tk].childrenMap[sk].children.push(fNode);
    } else {
      topMap[tk].directFiles.push(fNode);
    }
  }

  function rollup(node) {
    if (node.kind === 'file') return node;
    let bytes = 0, lines = 0, fileCnt = 0, dirtyCnt = 0;
    const tSet = new Set(), dSet = new Set(), lSet = new Set(), bSet = new Set(), wtMap = new Map(), reqSet = new Set();
    for (const ch of node.children) {
      rollup(ch);
      bytes += ch.bytes; lines += ch.lines; fileCnt += ch.files; dirtyCnt += ch.dirtyFileCount;
      ch.tasks.forEach(x => tSet.add(x));
      ch.decisions.forEach(x => dSet.add(x));
      ch.lessons.forEach(x => lSet.add(x));
      ch.bugfix.forEach(x => bSet.add(x));
      ch.reqs.forEach(x => reqSet.add(x));
      ch.worktrees.forEach(w => { if (!wtMap.get(w.id)?.dirty) wtMap.set(w.id, w); });
    }
    node.bytes = bytes; node.lines = lines; node.files = fileCnt; node.dirtyFileCount = dirtyCnt;
    node.tasks = [...tSet]; node.decisions = [...dSet]; node.lessons = [...lSet]; node.bugfix = [...bSet];
    node.worktrees = [...wtMap.values()];
    node.dirtyWorktreeCount = node.worktrees.filter(w => w.dirty).length;
    node.reqs = [...reqSet];
    node.ontCount = node.tasks.length + node.decisions.length + node.lessons.length + node.bugfix.length;
    node.children.sort((a, b) => b.bytes - a.bytes);
    return node;
  }

  const topChildren = Object.values(topMap).map(td => {
    const subs = Object.values(td.childrenMap);
    return rollup({ id: td.id, rel: td.rel, name: td.name, kind: 'dir', children: [...subs, ...td.directFiles] });
  });
  const treeRoot = rollup({
    id: 'd:.',
    rel: '.',
    name: (rd && rd.project) || path.basename(root) || 'project',
    kind: 'dir',
    children: topChildren,
  });

  // Build multi-level ontology & module dependency relation arcs
  const dirByFile = Object.create(null);
  const subByFile = Object.create(null);
  for (const td of treeRoot.children) {
    for (const ch of td.children) {
      if (ch.kind === 'file') { dirByFile[ch.rel] = td.id; subByFile[ch.rel] = ch.id; }
      else { for (const f of ch.children) { dirByFile[f.rel] = td.id; subByFile[f.rel] = ch.id; } }
    }
  }

  const relMap = new Map();
  function addRel(src, dst, kind, label) {
    if (!src || !dst || src === dst) return;
    const key = kind === 'require' ? `${src}>${dst}|${kind}` : `${[src, dst].sort().join('~')}|${kind}`;
    if (!relMap.has(key)) relMap.set(key, { source: src, target: dst, kind, weight: 0, samples: [] });
    const r = relMap.get(key);
    r.weight++;
    if (label && r.samples.length < 4 && !r.samples.includes(label)) r.samples.push(label);
  }

  for (const f of files) {
    for (const tgt of f.reqs) {
      addRel(dirByFile[f.rel], dirByFile[tgt], 'require', `${f.name} → ${path.posix.basename(tgt)}`);
      addRel(subByFile[f.rel], subByFile[tgt], 'require', `${f.name} → ${path.posix.basename(tgt)}`);
      if (subByFile[f.rel] && subByFile[f.rel] === subByFile[tgt]) {
        addRel('f:' + f.rel, 'f:' + tgt, 'require', `${f.name} → ${path.posix.basename(tgt)}`);
      }
    }
  }

  const byTask = Object.create(null), byDec = Object.create(null), byWt = Object.create(null);
  for (const f of files) {
    const o = fileOnt[f.rel];
    if (o) {
      for (const tid of o.tasks) (byTask[tid] = byTask[tid] || new Set()).add(f.rel);
      for (const did of o.decisions) (byDec[did] = byDec[did] || new Set()).add(f.rel);
    }
    for (const w of (fileWts[f.rel] || [])) (byWt[w.id] = byWt[w.id] || new Set()).add(f.rel);
  }
  function linkShared(mapObj, kind) {
    for (const [id, fset] of Object.entries(mapObj)) {
      const dirs = [...new Set([...fset].map(r => dirByFile[r]).filter(Boolean))];
      // Widely shared items get a star instead of a quadratic clique.
      const anchors = dirs.length > 16 ? 1 : dirs.length;
      for (let i = 0; i < anchors; i++) for (let j = i + 1; j < dirs.length; j++) addRel(dirs[i], dirs[j], kind, id);
      const subs = [...new Set([...fset].map(r => subByFile[r]).filter(Boolean))];
      if (subs.length <= 10) {
        for (let i = 0; i < subs.length; i++) for (let j = i + 1; j < subs.length; j++) addRel(subs[i], subs[j], kind, id);
      }
    }
  }
  linkShared(byTask, 'task');
  linkShared(byDec, 'decision');
  linkShared(byWt, 'worktree');

  return { root: treeRoot, relations: [...relMap.values()], wtTouchedFiles, truncatedScan, partialLines };
}

function readLedger(reader, root, name) {
  const file = path.join(root, '.leerness', name);
  if (!reader.exists(file)) return null;
  const text = reader.read(file);
  try { return JSON.parse(text); } catch { return null; }
}

function records(value) {
  return Array.isArray(value) ? value.filter(v => v && typeof v === 'object' && !Array.isArray(v)) : [];
}

function summary(value, limit = 900) {
  if (typeof value !== 'string') return '';
  if (hasCredentialMarker(value)) return '🔒 자격증명 표지 — 생략됨';
  const text = redactSecrets(value);
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
}

function labels(value) {
  return Array.isArray(value) ? value.slice(0, 24).map(item => summary(item, 250)).filter(Boolean) : [];
}

function recentReviewReports(root, reader) {
  const base = path.join(root, '.leerness', 'reviews');
  const candidates = [];
  function entries(dir) {
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    return stat?.isDirectory() && !stat.isSymbolicLink() ? reader.readdir(dir) : [];
  }
  function dateInName(name) {
    const match = name.match(/(?:^|[^\d])(20\d\d)[-]?([01]\d)[-]?([0-3]\d)(?!\d)/);
    if (!match) return '';
    const date = match.slice(1).join('-');
    return Number.isFinite(Date.parse(date)) ? date : '';
  }
  function consider(dir, name) {
    if (!/\.md$/i.test(name) || /^(?:test|probe|lint)[-.]/i.test(name)) return;
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 96 * 1024) return;
    const namedDate = dateInName(path.relative(base, file));
    candidates.push({ file, at: stat.mtimeMs, date: namedDate || stat.mtime.toISOString().slice(0, 10), dated: !!namedDate });
  }
  const top = entries(base);
  top.forEach(name => consider(base, name));
  const dirs = top.filter(name => fs.lstatSync(path.join(base, name), { throwIfNoEntry: false })?.isDirectory());
  for (const name of dirs.sort((a, b) => dateInName(b).localeCompare(dateInName(a)) || b.localeCompare(a)).slice(0, 24)) {
    const dir = path.join(base, name);
    for (const report of entries(dir)) {
      if (report === 'reviewer') entries(path.join(dir, report)).filter(n => /final|summary|verdict/i.test(n)).forEach(n => consider(path.join(dir, report), n));
      else if (/^readme\.md$/i.test(report) || (/(?:review|assessment|verdict)/i.test(report) && /final|summary|verdict/i.test(report))) consider(dir, report);
    }
  }
  return candidates.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at || a.file.localeCompare(b.file)).slice(0, 8).map(({ file, date, dated }) => {
    const input = captureCheckedFileInput(file, { maxBytes: 96 * 1024 });
    reader.observe({ file, input });
    const text = input.bytes?.toString('utf8') || '';
    const rel = path.relative(root, file).split(path.sep).join('/');
    if (hasCredentialMarker(text)) return { rel, date, dated, title: path.basename(file), verdict: '가드 제외' };
    const lines = redactSecrets(text).split(/\r?\n/);
    const title = lines.find(line => /^#\s+/.test(line));
    const verdictField = /^(?:[-*#\s]*)(?:(?:independent|final)\s+)?(?:verdict|decision|결론|판정|결과|status)\s*[*:：]/i;
    const heading = lines.findIndex(line => /^#{1,4}\s+(?:verdict|decision|결론|판정|결과)\s*$/i.test(line));
    const verdict = lines.find(line => verdictField.test(line))
      || (heading >= 0 && lines.slice(heading + 1).find(line => line.trim() && !line.startsWith('#')))
      || lines.find(line => /^(?:bounded\s+)?(?:no[\s-]go|go|pass|fail)\b/i.test(line));
    const lead = lines.find(line => line.trim() && !/^(?:#|---|\||<!--)/.test(line));
    return { rel, date, dated, title: summary(title?.replace(/^#\s+/, '') || path.basename(file), 140),
      verdict: summary(verdict, 500) || '판정 미기재', excerpt: !verdict ? summary(lead, 280) : '' };
  });
}

function collectOpsData(root, rd, reader) {
  const checked = _loadPreviewsChecked(root, reader);
  const previews = (checked.invalid ? [] : checked.list).slice(-20).reverse().map(p => {
    const history = records(p.history);
    const revisions = records(p.revisions || history.filter(h => /revis/i.test(h.event)));
    return { id: summary(p.id), status: summary(p.status) || 'unknown', title: summary(p.title || p.feature),
      design: summary(p.design), features: labels(p.features), mockup: summary(p.mockupPath || p.mockup),
      revisionsCount: Array.isArray(p.revisions) ? p.revisions.length : revisions.length,
      revision: summary(revisions.at(-1)?.note || revisions.at(-1)?.reason),
      updatedAt: summary(p.updatedAt || history.at(-1)?.at || p.createdAt) };
  });
  const bugfix = records(readLedger(reader, root, 'bugfix-receipts.json')).slice(-20).reverse().map(b => ({
    id: summary(b.taskId || b.id), repro: summary(b.reproCommand || b.repro),
    rootCause: !!(typeof b.rootCause === 'string' && b.rootCause.trim()), rootCauseText: summary(b.rootCause),
    siblingScope: _siblingScopeOk(b.siblingScope), siblingChecked: labels(b.siblingScope?.checked),
    siblingNA: summary(b.siblingScope?.notApplicable), verifiedAt: summary(b.verifiedAt || b.verification?.at),
    baselineAt: summary(b.baseline?.at),
  }));
  const routing = records(readLedger(reader, root, 'routing-log.json')).slice(-20).reverse().map(r => ({
    at: summary(r.at || r.timestamp), tier: summary(r.tier || r.route), state: summary(r.state || r.outcome) || (r.executed ? 'executed' : r.confirmed ? 'confirmed' : 'recorded'),
    task: summary(r.task || r.summary || r.request), reason: summary(r.reason), signals: labels(r.signals),
    confirmed: typeof r.confirmed === 'boolean' ? r.confirmed : null, executed: typeof r.executed === 'boolean' ? r.executed : null,
    refusals: labels(r.refusals), confidence: summary(r.confidence), requested: summary(r.requested),
    assignments: records(r.assignments).slice(0, 12).map(a => [a.role, a.provider, a.model].map(v => summary(v, 100)).filter(Boolean).join(' · ')),
  }));
  const storedRequests = readLedger(reader, root, 'user-requests.json');
  const allRequests = records(storedRequests?.requests || storedRequests).filter(r => typeof r.id === 'string' && /^UR-\d+$/.test(r.id));
  const requests = allRequests.slice(-250).reverse().map(r => ({
    id: r.id, text: summary(r.text), status: summary(r.status), updatedAt: summary(r.updatedAt || r.recordedAt),
    links: [...labels(r.linkedTaskIds), ...labels(r.linkedPlanIds), ...labels(r.linkedDecisionIds)],
  }));
  const baseline = readLedger(reader, root, 'claims-baseline.json');
  const hasBaseline = reader.exists(path.join(root, '.leerness', 'claims-baseline.json'));
  const claims = !hasBaseline ? null : validateBaseline(baseline).ok
    ? { valid: true, before: baseline.beforeTaskId, evaluated: baseline.evaluatedBefore, exceptions: baseline.entries.length, at: baseline.createdAt }
    : { valid: false };
  const reviews = recentReviewReports(root, reader);

  // Handoff freshness & lightweight read-only drift score
  const handoffAgeDays = _handoffAgeDays(root, reader);
  let driftScore = 0;
  if (handoffAgeDays != null && handoffAgeDays > 1) driftScore += Math.min(30, 12 + Math.floor(handoffAgeDays / 2));
  const csPath = path.join(root, '.leerness', 'current-state.md');
  const hasState = reader.exists(csPath);
  if (hasState) {
    const m = reader.read(csPath).match(/Updated:\s*(\d{4}-\d{2}-\d{2})/);
    const age = m ? (Date.now() - new Date(m[1]).getTime()) / 86400000 : (Date.now() - fs.statSync(csPath).mtimeMs) / 86400000;
    if (Number.isFinite(age) && age > 2) driftScore += 18;
  }
  const tasks = (rd && rd.tasks) || [];
  if (tasks.some(t => t.status === 'blocked')) driftScore += 10;
  driftScore = Math.min(100, driftScore);
  const driftLevel = !hasState && handoffAgeDays == null && !tasks.length ? 'unknown' : driftScore >= 50 ? 'critical' : (driftScore >= 20 ? 'attention' : 'healthy');

  return { previews, bugfix, routing, requests, requestCount: allRequests.length, reviews, claims, driftLevel, driftScore, handoffAgeDays };
}

module.exports = { collectWorktreesAndBranches, collectVolumeTree, collectOpsData };
