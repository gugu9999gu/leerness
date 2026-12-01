'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const telemetry = require('../lib/telemetry-client');
const pkg = require('../package.json');

test('the candidate reports local-only delivery for every supported opt-in state', () => {
  const configurations = [
    {},
    { LEERNESS_TELEMETRY_OPT_IN: '1', LEERNESS_TELEMETRY_TOKEN: 'a'.repeat(64) },
    { LEERNESS_TELEMETRY_OPT_IN: '1', LEERNESS_OFFLINE: '1' },
    { LEERNESS_TELEMETRY_OPT_IN: '1', LEERNESS_TELEMETRY_DISABLE: '1' },
  ];
  for (const env of configurations) {
    const status = telemetry.status(env);
    assert.equal(status.ready, false);
    assert.equal(status.automatic, false);
    assert.equal(status.endpoint, null);
    assert.equal(status.retentionDays, null);
    const processRef = new EventEmitter();
    assert.equal(telemetry.arm(['handoff'], { env, processRef }), false);
    assert.equal(processRef.listenerCount('beforeExit'), 0);
  }
});

test('local preview returns the allowlisted event with the package version', async () => {
  let output;
  const log = value => { output = JSON.parse(value); };
  const code = await telemetry.runCli(['preview', '--event', 'handoff', '--duration-ms', '125'], { write: log, env: {} });
  assert.equal(code, 0);
  assert.equal(output.previewOnly, true);
  const event = output.batch.events[0];
  assert.equal(event.event, 'handoff');
  assert.equal(event.version, pkg.version);
  assert.equal(event.durationBucketMs, 500);
  assert.deepEqual(Object.keys(event).sort(), ['checks','durationBucketMs','event','failures','id','nodeMajor','outcome','platform','reviewRound','version']);
  assert.throws(() => telemetry.makeEvent({ event: 'handoff', filePath: 'private.txt' }), /payload_not_allowlisted/);
  assert.throws(() => telemetry.makeEvent({ checks: 1, failures: 2 }), /counts_inconsistent/);
});

test('preview and status omit credentials, and preview rejects raw content flags', async () => {
  const token = 'b'.repeat(64);
  const output = [];
  const options = {
    env: { LEERNESS_TELEMETRY_OPT_IN: '1', LEERNESS_TELEMETRY_TOKEN: token },
    write(value) { output.push(value); },
    fetchImpl() { assert.fail('Preview made a network request'); },
  };
  assert.equal(await telemetry.runCli(['status'], options), 0);
  assert.equal(await telemetry.runCli(['preview', '--event', 'migration'], options), 0);
  assert.equal(await telemetry.runCli(['preview', '--repo', 'private'], options), 2);
  assert.equal(JSON.parse(output.at(-1)).code, 'invalid_flags');
  assert.equal(output.some(value => value.includes(token)), false);
});

test('classification, duration buckets and payload validation work for local previews', () => {
  assert.equal(telemetry.classify(['handoff', '/example/path']), 'handoff');
  assert.equal(telemetry.classify(['session', 'close', '/example/path']), 'session-close');
  assert.equal(telemetry.classify(['update', '--check']), null);
  assert.equal(telemetry.classify(['telemetry', 'send']), null);
  assert.deepEqual([0, 100, 101, 501, 80000000].map(telemetry.bucket), [0, 100, 500, 1000, 86400000]);
  for (const key of ['source', 'cwd', 'repository', 'prompt', 'project', 'taskId', 'error', 'log', 'userId', 'token']) {
    assert.throws(() => telemetry.makeEvent({ event: 'task', [key]: 'private' }), /payload_not_allowlisted/);
  }
  assert.throws(() => telemetry.makeEvent({ event: 'upload' }), /event_invalid/);
  assert.throws(() => telemetry.makeEvent({ reviewRound: -1 }), /reviewRound_invalid/);
  assert.throws(() => telemetry.makeEvent({ durationMs: -1 }), /duration_invalid/);
});

test('both send entry points stop before a transport is called', async () => {
  let calls = 0;
  let reply;
  const options = {
    env: { LEERNESS_TELEMETRY_OPT_IN: '1', LEERNESS_TELEMETRY_TOKEN: 'a'.repeat(64) },
    fetchImpl() { calls++; throw Error('Unexpected fetch'); },
    write(value) { reply = JSON.parse(value); },
  };
  assert.deepEqual(await telemetry.transmit(telemetry.makeBatch({ event: 'task' }), options),
    { ok: false, code: 'transport_unavailable' });
  assert.equal(await telemetry.runCli(['send','--event','task'], options), 2);
  assert.deepEqual(reply, { ok: false, code: 'transport_unavailable' });
  assert.equal(calls, 0);
});
