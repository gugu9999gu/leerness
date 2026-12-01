'use strict';

// Anonymous Leerness operational telemetry. Explicit opt-in only.
// No project/repository/session identifier, prompt, path, source or error text.
const { randomBytes } = require('node:crypto');
const VERSION = require('../package.json').version;
const ENDPOINT = null;
const SCHEMA = 'leerness.telemetry.batch/v1';
const EVENTS = new Set(['handoff', 'session-close', 'review', 'migration', 'verification', 'task', 'other']);
const OUTCOMES = new Set(['ok', 'error', 'inconclusive', 'cancelled']);
const DURATION_BUCKETS = [0, 100, 500, 1000, 3000, 10000, 30000, 60000, 180000, 600000, 1800000, 3600000, 86400000];
const TOKEN_FORMAT = /^[a-f0-9]{64}$/;
const ALLOWED_INPUT_KEYS = new Set(['event', 'outcome', 'durationMs', 'checks', 'failures', 'reviewRound']);

function optIn(env = process.env) {
  return env.LEERNESS_TELEMETRY_OPT_IN === '1' && env.LEERNESS_TELEMETRY_DISABLE !== '1';
}
function status(env = process.env) {
  const enabled = optIn(env), tokenConfigured = TOKEN_FORMAT.test(env.LEERNESS_TELEMETRY_TOKEN || '');
  const ready = Boolean(ENDPOINT) && enabled && tokenConfigured && env.LEERNESS_OFFLINE !== '1';
  return { schema: SCHEMA, optedIn: enabled, ready,
    credentialsConfigured: tokenConfigured, endpoint: ENDPOINT, automatic: ready,
    sendsContent: false, retentionDays: null };
}
function bucket(durationMs) {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) throw Error('duration_invalid');
  return DURATION_BUCKETS.find(bound => durationMs <= bound) ?? DURATION_BUCKETS[DURATION_BUCKETS.length - 1];
}
function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10000) throw Error(name + '_invalid');
  return value;
}
function version(value) {
  if (typeof value !== 'string' || !/^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}(?:-[a-zA-Z0-9.-]{1,16})?$/.test(value)) throw Error('version_invalid');
  return value;
}
function makeEvent(input, runtime = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(k => !ALLOWED_INPUT_KEYS.has(k))) throw Error('payload_not_allowlisted');
  const event = input.event || 'other', outcome = input.outcome || 'ok';
  if (!EVENTS.has(event) || !OUTCOMES.has(outcome)) throw Error('event_invalid');
  const checks = count(input.checks ?? 0, 'checks'), failures = count(input.failures ?? 0, 'failures');
  if (checks > 0 && failures > checks) throw Error('counts_inconsistent');
  const node = Number(String(runtime.nodeVersion || process.versions.node).split('.')[0]);
  if (!Number.isInteger(node) || node < 16 || node > 50) throw Error('node_invalid');
  const platform = runtime.platform || process.platform;
  return {
    id: (runtime.randomBytes || randomBytes)(16).toString('hex'),
    event, outcome, durationBucketMs: bucket(input.durationMs ?? 0),
    version: version(runtime.version || VERSION),
    platform: ['win32', 'linux', 'darwin'].includes(platform) ? platform : 'other',
    nodeMajor: node, checks, failures, reviewRound: count(input.reviewRound ?? 0, 'reviewRound')
  };
}
function makeBatch(input, runtime) { return { schema: SCHEMA, events: [makeEvent(input, runtime)] }; }
function cleanBatch(batch) {
  if (!batch || typeof batch !== 'object' || Array.isArray(batch) ||
    Object.keys(batch).sort().join(',') !== 'events,schema' ||
    batch.schema !== SCHEMA || !Array.isArray(batch.events) || batch.events.length !== 1) throw Error('batch_invalid');
  const e = batch.events[0], keys = 'checks,durationBucketMs,event,failures,id,nodeMajor,outcome,platform,reviewRound,version';
  if (!e || typeof e !== 'object' || Array.isArray(e) || Object.keys(e).sort().join(',') !== keys ||
    typeof e.id !== 'string' || !/^[a-f0-9]{32}$/.test(e.id) ||
    !EVENTS.has(e.event) || !OUTCOMES.has(e.outcome) ||
    !DURATION_BUCKETS.includes(e.durationBucketMs) ||
    !['win32','linux','darwin','other'].includes(e.platform) ||
    !Number.isInteger(e.nodeMajor) || e.nodeMajor < 16 || e.nodeMajor > 50) throw Error('batch_invalid');
  version(e.version); count(e.checks,'checks'); count(e.failures,'failures'); count(e.reviewRound,'reviewRound');
  if (e.checks > 0 && e.failures > e.checks) throw Error('batch_invalid');
  // A fresh plain object cannot serialize untrusted toJSON/extra prototype data.
  return { schema: SCHEMA, events: [{ id:e.id, event:e.event, outcome:e.outcome,
    durationBucketMs:e.durationBucketMs, version:e.version, platform:e.platform,
    nodeMajor:e.nodeMajor, checks:e.checks, failures:e.failures, reviewRound:e.reviewRound }] };
}
async function transmit(batch, options = {}) {
  if (!ENDPOINT) return { ok: false, code: 'transport_unavailable' };
  const env = options.env || process.env;
  if (env.LEERNESS_OFFLINE === '1') return { ok: false, code: 'offline' };
  if (!optIn(env)) return { ok: false, code: 'opt_in_required' };
  if (!TOKEN_FORMAT.test(env.LEERNESS_TELEMETRY_TOKEN || '')) return { ok: false, code: 'credential_required' };
  let clean;
  try { clean = cleanBatch(batch); } catch { return { ok: false, code: 'batch_invalid' }; }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'transport_unavailable' };
  const body = JSON.stringify(clean);
  if (Buffer.byteLength(body, 'utf8') > 12288) return { ok: false, code: 'batch_oversized' };
  const controller = new AbortController();
  const timeoutMs = Math.max(50, Math.min(1500, options.timeoutMs ?? 200));
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(ENDPOINT, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.LEERNESS_TELEMETRY_TOKEN },
      body, signal: controller.signal, redirect: 'error' });
    if (response.status !== 200) return { ok: false, code: 'delivery_unconfirmed' };
    const receipt = await response.json();
    return receipt && receipt.ok === true && receipt.received === 1
      ? { ok: true, sent: 1 } : { ok: false, code: 'delivery_unconfirmed' };
  } catch {
    return { ok: false, code: 'transport_unavailable' };
  } finally { clearTimeout(timer); }
}
function classify(argv) {
  if (!Array.isArray(argv)) return null;
  switch (argv[0]) {
    case 'handoff': return 'handoff';
    case 'session': return argv[1] === 'close' ? 'session-close' : null;
    case 'review': case 'review-feedback': case 'review-checkpoint': return 'review';
    case 'migrate-workspace-dir': case 'memory-migration': return 'migration';
    case 'update': return argv.includes('--yes') ? 'migration' : null;
    case 'verify': case 'verify-claim': case 'check': case 'test-plan': case 'test-run': return 'verification';
    case 'task': case 'plan': return 'task';
    default: return null;
  }
}
function arm(argv, options = {}) {
  const env = options.env || process.env, p = options.processRef || process;
  if (!status(env).ready) return false; // No listeners, network or file I/O by default.
  const event = classify(argv);
  if (!event || argv.includes('--offline')) return false;
  const start = process.hrtime.bigint();
  p.once('beforeExit', () => {
    // Best effort; some forced process exits do not emit beforeExit.
    const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
    const batch = makeBatch({ event, outcome: p.exitCode ? 'error' : 'ok', durationMs: elapsed });
    void transmit(batch, { env, timeoutMs: 200, fetchImpl: options.fetchImpl });
  });
  return true;
}
function parseCliInput(argv) {
  if (argv.length % 2 !== 0) throw Error('invalid_flags');
  const allowed = { '--event': 'event', '--outcome': 'outcome', '--duration-ms': 'durationMs',
    '--checks': 'checks', '--failures': 'failures', '--review-round': 'reviewRound' };
  const input = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = allowed[argv[i]];
    if (!k || Object.hasOwn(input, k)) throw Error('invalid_flags');
    const value = argv[i + 1];
    if (['durationMs', 'checks', 'failures', 'reviewRound'].includes(k)) {
      if (!/^\d+$/.test(value)) throw Error('invalid_number');
      input[k] = Number(value);
    } else input[k] = value;
  }
  return input;
}
async function runCli(argv, options = {}) {
  const out = options.write || (text => process.stdout.write(text + '\n'));
  const [command, ...flags] = argv;
  if (command === 'status' && !flags.length) { out(JSON.stringify(status(options.env))); return 0; }
  if (command !== 'preview' && command !== 'send') { out(JSON.stringify({ ok: false, code: 'usage' })); return 2; }
  try {
    const batch = makeBatch(parseCliInput(flags), options.runtime);
    if (command === 'preview') { out(JSON.stringify({ ok: true, previewOnly: true, batch })); return 0; }
    const result = await transmit(batch, { env: options.env, fetchImpl: options.fetchImpl, timeoutMs: 1500 });
    out(JSON.stringify(result));
    return result.ok ? 0 : 2;
  } catch (error) {
    out(JSON.stringify({ ok: false, code: /^(duration|checks|failures|reviewRound|counts|event|payload|version|node|invalid)/.test(error.message)
      ? error.message : 'invalid_input' }));
    return 2;
  }
}
module.exports = { SCHEMA, ENDPOINT, status, bucket, makeEvent, makeBatch, transmit, classify, arm, parseCliInput, runCli };
