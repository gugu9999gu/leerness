'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  cp = require('node:child_process');
const source = path.resolve(__dirname, '..'),
  cli = path.join(source, 'bin/leerness.js');
const START = '<!-- leerness:glossary:start -->',
  END = '<!-- leerness:glossary:end -->',
  sample = 'Authored 원문 日本語 e\u0301 🐝';
function fixture(fn, { standalone = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-glossary-preserve-')),
    ws = path.join(root, '.leerness');
  fs.mkdirSync(ws);
  if (!standalone) fs.writeFileSync(path.join(ws, 'HARNESS_VERSION'), '2.0.0\n');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'glossary-preserve', dependencies: { react: '1.0.0' } })
  );
  const md = path.join(ws, 'glossary.md'),
    json = path.join(ws, 'glossary.json'),
    log = path.join(root, 'publications.jsonl'),
    hook = path.join(root, 'count.cjs');
  fs.writeFileSync(
    hook,
    `const fs = require('node:fs');
const storage = require(${JSON.stringify(path.join(source, 'lib/managed-text'))});
const publish = storage.publishTextEdit;
storage.publishTextEdit = (edit, file, text) => {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ file }) + '\\n');
  return publish(edit, file, text);
};
`
  );
  const run = (args = [], language = 'en') =>
    cp.spawnSync(
      process.execPath,
      ['--require', hook, cli, 'glossary', ...args, '--path', root, '--json', '--language', language],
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
        },
      }
    );
  const set = (text) => {
    fs.writeFileSync(md, text);
    fs.writeFileSync(json, '{"authored":"' + sample + '"}\r\n');
    for (const file of [md, json]) fs.utimesSync(file, 1, 1);
  };
  const stamp = () =>
    [md, json].map((file) => {
      try {
        const st = fs.statSync(file, { bigint: true });
        return { bytes: fs.readFileSync(file), mtimeNs: String(st.mtimeNs) };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    });
  const publications = () =>
    fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).length : 0;
  try {
    fn({ root, ws, md, json, run, set, stamp, publications });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
function success(r) {
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
}
function refused(f, args, language = 'en', code) {
  const before = f.stamp(),
    count = f.publications(),
    r = f.run(args, language);
  assert.ifError(r.error);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const data = JSON.parse(r.stdout);
  assert.equal(data.ok, false);
  if (code) assert.equal(data.code, code);
  assert.deepEqual(f.stamp(), before);
  assert.equal(f.publications(), count, 'refusal attempted a glossary publication');
  return data;
}
test('markerless authored Markdown is retained byte-for-byte before an appended managed block, including standalone fallback', () => {
  for (const standalone of [false, true])
    fixture(
      (f) => {
        const authored = Buffer.from('\ufeff# ' + sample + '\r\n\r\nNo final newline ' + sample);
        f.set(authored);
        success(f.run(['build']));
        assert.equal(f.publications(), 2, 'publication counter positive control');
        const after = fs.readFileSync(f.md);
        assert.deepEqual(after.subarray(0, authored.length), authored);
        assert.ok(after.toString('utf8').includes('\r\n' + START + '\r\n'));
        const once = f.stamp();
        success(f.run(['build']));
        assert.deepEqual(f.stamp(), once);
      },
      { standalone }
    );
});
test('missing, empty and BOM-only glossary files generate a normal single managed block', () => {
  for (const value of [null, '', '\ufeff'])
    fixture((f) => {
      if (value !== null) f.set(value);
      success(f.run(['build']));
      const text = fs.readFileSync(f.md, 'utf8');
      assert.equal(text.split(START).length - 1, 1);
      assert.equal(text.split(END).length - 1, 1);
      if (value === '\ufeff') assert.ok(text.startsWith('\ufeff'));
    });
});
test('managed replacement preserves CRLF inside a CRLF block and exact authored boundaries', () =>
  fixture((f) => {
    const prefix = '\ufeff' + sample + '\r\n',
      suffix = '\r\nAfter ' + sample + '\r\n';
    f.set(prefix + START + '\r\nOld generated block\r\n' + END + suffix);
    success(f.run(['build']));
    const text = fs.readFileSync(f.md, 'utf8');
    assert.ok(text.startsWith(prefix + START + '\r\n'));
    assert.ok(text.endsWith(END + suffix));
    assert.ok(!text.replace(/\r\n/g, '').includes('\n'));
  }));
test('LF inside a managed block and CRLF around it retain their distinct boundaries', () =>
  fixture((f) => {
    const prefix = '\ufeff' + sample + '\r\n',
      suffix = '\r\nAfter ' + sample + '\r\n';
    f.set(prefix + START + '\nOld generated block\n' + END + suffix);
    success(f.run(['build']));
    const text = fs.readFileSync(f.md, 'utf8');
    assert.ok(text.startsWith(prefix + START + '\n'));
    assert.ok(text.endsWith(END + suffix));
    assert.ok(!text.slice(prefix.length, text.indexOf(END)).includes('\r'));
  }));
const ambiguous = {
  startOnly: START + '\n' + sample,
  endOnly: sample + '\n' + END,
  reversed: END + '\n' + sample + '\n' + START,
  duplicateStart: START + '\n' + START + '\n' + END,
  duplicateEnd: START + '\n' + END + '\n' + END,
  inlineStart: sample + ' ' + START + '\n' + END,
  inlineEnd: START + '\n' + END + ' ' + sample,
  bothInline: '`' + START + '`\n`' + END + '`',
};
for (const [name, text] of Object.entries(ambiguous))
  for (const language of ['en', 'ko'])
    test(`${name} marker boundary is refused in ${language} with zero publications and unchanged bytes/mtime`, () =>
      fixture((f) => {
        f.set('\ufeff' + text + '\r\n');
        const data = refused(f, ['build'], language, 'glossary_markers_invalid');
        assert.match(data.error || data.message, language === 'en' ? /marker/i : /마커/);
      }));
test('an authored document near the byte limit is refused instead of losing text to make room', () =>
  fixture((f) => {
    const limit = require('../lib/managed-text').MAX_TEXT_BYTES;
    f.set(Buffer.from(sample + '\r\n' + 'a'.repeat(limit - Buffer.byteLength(sample + '\r\n') - 8)));
    const data = refused(f, ['build']);
    assert.match(data.error || data.message, /4 MiB|4MiB/);
  }));
for (const language of ['en', 'ko'])
  for (const args of [
    ['build', '--lang', 'bogus'],
    ['build', '--lang'],
    ['build', '--lang='],
    ['build', '--lang', 'en', '--lang', 'ko'],
    ['show', '--lang', 'en'],
  ])
    test(`${language} rejects ${args.join(' ')} before publication`, () =>
      fixture((f) => {
        f.set(sample + '\r\n');
        const data = refused(f, args, language);
        assert.match(data.error || data.message, language === 'en' ? /lang|option/i : /lang|옵션/);
      }));
test('ko/en/both select generated table columns while show uses the independent UI language', () =>
  fixture((f) => {
    for (const lang of ['ko', 'en', 'both']) {
      success(f.run(['build', '--lang', lang]));
      const row = fs
        .readFileSync(f.md, 'utf8')
        .split(/\r?\n/)
        .find((x) => x.startsWith('| react |'));
      const cells = row.split('|').map((x) => x.trim());
      assert.equal(Boolean(cells[2]), lang !== 'en');
      assert.equal(Boolean(cells[3]), lang !== 'ko');
    }
    const before = f.stamp();
    const en = success(f.run(['show'], 'en')),
      ko = success(f.run(['show'], 'ko'));
    assert.deepEqual(en, ko);
    assert.deepEqual(f.stamp(), before);
  }));
test('invalid default-build language does not create a workspace or either artifact', () =>
  fixture(
    (f) => {
      fs.rmdirSync(f.ws);
      const before = f.stamp();
      const r = f.run(['--lang=bogus']);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.equal(JSON.parse(r.stdout).ok, false);
      assert.ok(!fs.existsSync(f.ws));
      assert.deepEqual(f.stamp(), before);
      assert.equal(f.publications(), 0);
    },
    { standalone: true }
  ));
test('glossary help distinguishes build columns from read-only show UI language in both locales', () =>
  fixture((f) => {
    for (const language of ['en', 'ko']) {
      const r = cp.spawnSync(
        process.execPath,
        [cli, 'commands', '--json', '--language', language, '--path', f.root],
        {
          cwd: f.root,
          encoding: 'utf8',
          timeout: 60000,
          env: { ...process.env, LEERNESS_OFFLINE: '1', LEERNESS_INTERNAL: '1' },
        }
      );
      const commands = Object.values(JSON.parse(successRaw(r)).categories).flat();
      assert.ok(commands.some((c) => /^glossary build .*--lang ko\|en\|both/.test(c.cmd)));
      assert.ok(commands.some((c) => /^glossary show .*--language ko\|en/.test(c.cmd)));
    }
  }));
function successRaw(r) {
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}
test('dependency descriptions preserve valid Unicode at the original 160 UTF-16 unit boundary', () =>
  fixture((f) => {
    const dep = path.join(f.root, 'node_modules/local-boundary');
    fs.mkdirSync(dep, { recursive: true });
    fs.writeFileSync(
      path.join(f.root, 'package.json'),
      JSON.stringify({ name: 'glossary-preserve', dependencies: { 'local-boundary': '1.0.0' } })
    );
    for (const [description, expected] of [
      ['a'.repeat(158) + '🐝', 'a'.repeat(158) + '🐝'],
      ['a'.repeat(159) + '🐝', 'a'.repeat(159)],
      ['a'.repeat(160) + '🐝', 'a'.repeat(160)],
      ['a'.repeat(157) + '🐝x🐝', 'a'.repeat(157) + '🐝x'],
    ]) {
      fs.writeFileSync(
        path.join(dep, 'package.json'),
        JSON.stringify({ name: 'local-boundary', description })
      );
      success(f.run(['build']));
      const stored = JSON.parse(fs.readFileSync(f.json, 'utf8')),
        shown = success(f.run(['show']));
      for (const value of [stored.entries[0].plainKo, stored.entries[0].plainEn, shown.entries[0].plainEn]) {
        assert.equal(value, expected);
        assert.ok(value.length <= 160);
        assert.ok(!/[\uD800-\uDFFF]/u.test(value));
      }
      const bytes = fs.readFileSync(f.md);
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      assert.ok(bytes.toString('utf8').includes(expected));
      assert.ok(!bytes.toString('utf8').includes('\ufffd'));
    }
  }));
