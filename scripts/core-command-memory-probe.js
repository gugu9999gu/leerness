'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  cp = require('node:child_process');
const cli = path.resolve(__dirname, '../bin/leerness.js');
const sample = 'Original 한글 日本語 e\u0301 🐝';
function fixture(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-core-command-'));
  const workspace = path.join(root, '.leerness');
  fs.mkdirSync(workspace);
  fs.writeFileSync(path.join(workspace, 'HARNESS_VERSION'), '2.0.0\n');
  fs.writeFileSync(
    path.join(workspace, 'manifest.json'),
    JSON.stringify({ language: 'ko', authoringLanguage: 'en' })
  );
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'core-fixture', version: '1.0.0', dependencies: { 'local-first': '1' } })
  );
  const dep = path.join(root, 'node_modules/local-first');
  fs.mkdirSync(dep, { recursive: true });
  fs.writeFileSync(
    path.join(dep, 'package.json'),
    JSON.stringify({ name: 'local-first', description: sample })
  );
  const run = (args, { preload, ...options } = {}) =>
    cp.spawnSync(
      process.execPath,
      [...(preload ? ['--require', preload] : []), cli, ...args, '--path', root],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
        env: {
          ...process.env,
          LEERNESS_OFFLINE: '1',
          LEERNESS_INTERNAL: '1',
          LEERNESS_NO_AUTOCHCP: '1',
          LEERNESS_NO_STALE_CHECK: '1',
          LEERNESS_LANG: 'en',
        },
        ...options,
      }
    );
  try {
    fn({ root, workspace, run });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function success(r) {
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}
test('commands and both global help languages describe retained core reads', () =>
  fixture((f) => {
    for (const language of ['en', 'ko']) {
      const catalog = JSON.parse(success(f.run(['commands', '--json', '--language', language])));
      const commands = Object.values(catalog.categories)
        .flat()
        .map((x) => x.cmd);
      const help = success(f.run(['--help', '--language', language]));
      for (const name of [
        'status',
        'task list',
        'context packet',
        'context source',
        'context current',
        'context history',
      ]) {
        assert.ok(
          commands.some((x) => x === name || x.startsWith(name + ' ')),
          `${language} commands missing ${name}`
        );
        assert.ok(help.includes(name), `${language} help missing ${name}`);
      }
      for (const name of [
        'about',
        'brief show',
        'anchors status',
        'anchors draft',
        'api-skill list',
        'benchmark',
        'enforce status',
        'glossary',
      ]) {
        assert.ok(
          commands.some((x) => x === name || x.startsWith(name + ' ')),
          `${language} commands missing ${name}`
        );
        assert.ok(help.includes(name), `${language} help missing ${name}`);
      }
    }
  }));
test('English global loop help states the default total round limit separately from repeated failure STOP', () =>
  fixture((f) => {
    const help = success(f.run(['--help', '--language', 'en']));
    assert.match(help, /loop open\|round\|decide\|status[^\n]*default[^\n]*10/);
    assert.doesNotMatch(help, /loop open\|round\|decide\|status[^\n]*cap 3/);
  }));
test('two glossary builds preserve BOM, authored CRLF boundaries and multilingual descriptions', () =>
  fixture((f) => {
    success(f.run(['glossary', 'build', '--json']));
    const file = path.join(f.workspace, 'glossary.md'),
      json = path.join(f.workspace, 'glossary.json');
    const first = JSON.parse(fs.readFileSync(json));
    const prefix = '\ufeff' + sample + '\r\n',
      suffix = '\r\nAuthored appendix ' + sample + '\r\n';
    fs.writeFileSync(file, prefix + fs.readFileSync(file, 'utf8') + suffix);
    success(f.run(['glossary', 'build', '--json']));
    const text = fs.readFileSync(file, 'utf8'),
      second = JSON.parse(fs.readFileSync(json));
    assert.ok(text.startsWith(prefix));
    assert.ok(text.endsWith(suffix));
    assert.deepEqual(second.entries, first.entries);
    assert.equal(second.entries[0].plainEn, sample);
  }));
for (const target of ['glossary.md', 'glossary.json'])
  test(`glossary refuses invalid UTF-8 in ${target} before either publication`, () =>
    fixture((f) => {
      success(f.run(['glossary', 'build', '--json']));
      fs.writeFileSync(path.join(f.workspace, target), Buffer.from([0xff]));
      const before = ['glossary.md', 'glossary.json'].map((x) => fs.readFileSync(path.join(f.workspace, x)));
      const result = f.run(['glossary', 'build', '--json']);
      assert.notEqual(result.status, 0, result.stdout + result.stderr);
      for (let i = 0; i < 2; i++)
        assert.deepEqual(
          fs.readFileSync(path.join(f.workspace, ['glossary.md', 'glossary.json'][i])),
          before[i]
        );
      assert.match(result.stdout + result.stderr, /UTF-8|E_TEXT_ENCODING/);
    }));
test('glossary reports its confirmed first save if the second publication fails', () =>
  fixture((f) => {
    success(f.run(['glossary', 'build', '--json']));
    const json = path.join(f.workspace, 'glossary.json'),
      before = fs.readFileSync(json);
    fs.writeFileSync(
      path.join(f.root, 'node_modules/local-first/package.json'),
      JSON.stringify({ name: 'local-first', description: 'Changed ' + sample })
    );
    const preload = path.join(f.root, 'fail-glossary-json.cjs');
    fs.writeFileSync(
      preload,
      `const storage = require(${JSON.stringify(path.resolve(__dirname, '../lib/managed-text'))});
const publish = storage.publishTextEdit;
storage.publishTextEdit = (edit, file, text) => {
  if (file.endsWith('glossary.json')) throw new Error('injected second publication failure');
  return publish(edit, file, text);
};
`
    );
    const result = f.run(['glossary', 'build', '--json'], { preload });
    assert.notEqual(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /confirmed saves: glossary.md/);
    assert.ok(fs.readFileSync(path.join(f.workspace, 'glossary.md'), 'utf8').includes('Changed ' + sample));
    assert.deepEqual(fs.readFileSync(json), before);
  }));
