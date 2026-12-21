'use strict';
require('./temp-cleanup').trackTemp(module);
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const git = require('../lib/git');

const arena = fs.mkdtempSync(path.join(os.tmpdir(), 'leerness-graph-view-'));
function write(root, rel, contents) {
  const target = path.join(root, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

test('offline graph projects dependencies and harness links without embedding private files or raw source', () => {
  const { graphHtmlCmd } = require('../lib/graph');
  const root = path.join(arena, 'plain');
  const out = path.join(root, 'snapshot.html');
  for (const rel of ['.env', '.env.local', '.env.sample', '.env.template', '.env.prod.example', 'src/.ENV.TEST']) {
    write(root, rel, 'private-fixture-only');
  }
  write(root, '.leerness/HARNESS_VERSION', '2.0.0');
  for (const dir of ['reviews', 'optimization', 'ci-evidence', 'preserved-docs-01', 'main-state-window-old']) {
    write(root, '.leerness/' + dir + '/ignored.bin', 'archive payload');
  }
  write(root, 'src/evidence/keep.js', 'module.exports = 1;');
  write(root, '.env.example', 'example-fixture-only');
  write(root, 'src/first.js', "const item = require('../lib/second'); // source-only-fixture");
  write(root, 'lib/second.js', 'module.exports = 1;');
  write(root, 'constructor/note.md', 'one');
  write(root, 'root/item.md', 'two');
  write(root, '.leerness/plan.md', '# 계획\n테스트 😀\n');
  const options = { quiet: true, _roadmapData: () => ({ tasks: [{ id: 'T-0001', request: 'src/first.js lib/second.js' }] }) };
  const first = graphHtmlCmd(root, options, out);
  const second = graphHtmlCmd(root, options, out);
  assert.equal(first.files, second.files, 'published snapshot and its output lock must not count as project sources');
  const html = fs.readFileSync(out, 'utf8');
  const data = JSON.parse(/^var DATA = (.+);$/m.exec(html)[1]);
  const files = [], ids = new Set();
  function visit(node) {
    assert.ok(!ids.has(node.id), node.id);
    ids.add(node.id);
    if (node.kind === 'file') files.push(node);
    else node.children.forEach(visit);
  }
  visit(data.volumeTree.root);
  assert.deepEqual(files.filter(f => /^\.env(?:\.|$)/i.test(f.name)).map(f => f.rel), ['.env.example']);
  for (const sample of ['private-fixture-only', 'example-fixture-only', 'source-only-fixture']) assert.ok(!html.includes(sample));
  assert.deepEqual(files.find(f => f.rel === 'src/first.js').reqs, ['lib/second.js']);
  assert.deepEqual(files.find(f => f.rel === 'lib/second.js').usedBy, ['src/first.js']);
  assert.ok(data.volumeTree.relations.some(r => r.kind === 'require' && r.source === 'd:src' && r.target === 'd:lib'));
  assert.ok(data.volumeTree.relations.some(r => r.kind === 'task' && r.samples.includes('T-0001')));
  assert.ok(files.some(f => f.rel === 'constructor/note.md'));
  assert.ok(files.every(f => !f.rel.endsWith('ignored.bin')));
  assert.ok(files.some(f => f.rel === 'src/evidence/keep.js'));
  assert.equal(data.volumeTree.truncatedScan, false);
  assert.equal(data.worktrees.length, 0);
  assert.equal(data.docs.spent, data.docs.files.reduce((sum, doc) => sum + Buffer.byteLength(doc.text), 0));
  assert.equal(data.generatorVersion, require('../package.json').version);
  assert.equal((html.match(/<\/script>/gi) || []).length, 1);
  assert.deepEqual([...html.matchAll(/<section class="view-pane(?: on)?" id="view-([a-z]+)"/g)].map(m => m[1]),
    ['overview', 'worktrees', 'volume', 'tree', 'roadmap', 'memory', 'ops', 'docs']);
});

test('132 worktrees across two repositories share a bounded inspection budget and resolve paths in their own repository', t => {
  const root = path.join(arena, 'multi');
  const repos = ['first', 'second'].map(name => path.join(root, name));
  const calls = [];
  const head = i => (i + 1).toString(16).padStart(40, '0');
  for (const repo of repos) {
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
    for (const name of ['item', 'other', 'committed']) write(repo, 'src/' + name + '.js', 'module.exports = 1;');
    for (let i = 1; i < 66; i++) fs.mkdirSync(path.join(arena, path.basename(repo) + '-' + i));
  }
  t.mock.method(git, 'gitSpawn', args => {
    const repo = args[1], suffix = path.basename(repo);
    const verb = ['rev-parse','for-each-ref','worktree','status','rev-list','show'].find(v => args.includes(v));
    calls.push(verb);
    const ok = stdout => ({ status: 0, stdout });
    switch (verb) {
      case 'rev-parse': return { status: 128 };
      case 'for-each-ref': return ok('main\t' + head(0) + '\t2026-01-02\t1767312000\tinitial\n');
      case 'worktree': return ok(Array.from({ length: 66 }, (_, i) =>
        'worktree ' + (i ? path.join(arena, suffix + '-' + i) : repo) + '\0HEAD ' + head(i) + '\0' +
        (i ? 'detached' : 'branch refs/heads/main') + '\0\0').join(''));
      case 'status': return ok(' M src/item.js\0 M src/other.js\0?? .env.sample\0');
      case 'rev-list': return ok('1\t2');
      case 'show': return ok(args.includes('--name-only') ? 'commit:' + head(0) + '\nsrc/committed.js\n' : '');
      default: throw new Error('unexpected graph Git invocation');
    }
  });
  const modulePath = require.resolve('../lib/graph-collectors');
  const cached = require.cache[modulePath];
  delete require.cache[modulePath];
  t.after(() => { if (cached) require.cache[modulePath] = cached; else delete require.cache[modulePath]; });
  const { collectWorktreesAndBranches, collectVolumeTree } = require(modulePath);
  const { worktrees, branches, gitRoot } = collectWorktreesAndBranches(root);
  const tree = collectVolumeTree(root, {}, [], [], {}, worktrees, gitRoot);
  const total = type => calls.filter(v => v === type).length;
  assert.equal(worktrees.length, 132);
  assert.equal(total('for-each-ref'), 2);
  assert.equal(total('worktree'), 2);
  assert.equal(total('status'), 16);
  assert.equal(total('rev-list'), 18);
  assert.ok(total('show') <= 6);
  assert.equal(worktrees.filter(w => w.dirty === null).length, 116);
  assert.ok(worktrees.some(w => w.ahead === null));
  for (const repo of repos) {
    const primary = worktrees.find(w => w.repoRoot === repo && w.isPrimary);
    assert.equal(primary.dirty, 3);
    assert.deepEqual(tree.wtTouchedFiles[primary.id], ['item', 'other', 'committed'].map(n => path.basename(repo) + '/src/' + n + '.js'));
    const folder = tree.root.children.find(n => n.rel === path.basename(repo));
    assert.equal(folder.dirtyFileCount, 2);
    assert.equal(folder.dirtyWorktreeCount, folder.worktrees.filter(w => w.dirty).length);
    const files = folder.children.flatMap(n => n.children || [n]);
    assert.equal(files.find(f => f.name === 'committed.js').dirtyFileCount, 0);
    assert.ok(branches.some(b => b.isMain && b.repoRoot === repo && b.worktree === primary.name));
  }
  assert.ok(!JSON.stringify(tree).includes('.env.sample'));
});

test('two modified paths in one checkout count as two files and one worktree', () => {
  const {collectVolumeTree} = require('../lib/graph-collectors');
  const root = fs.mkdtempSync(path.join(arena, 'counts-'));
  for (const file of ['a.js', 'b.js']) write(root, 'src/' + file, 'module.exports = 1;');
  const worktree = {id:'wt-1', name:'fixture', branch:'trunk', head:'', dirty:2, _gitRoot:root, _dirtyFiles:['src/a.js','src/b.js']};
  const volume = collectVolumeTree(root, {}, [], [], {}, [worktree], root);
  for (const node of [volume.root, volume.root.children[0]]) {
    assert.equal(node.dirtyFileCount, 2);
    assert.equal(node.dirtyWorktreeCount, 1);
    assert.deepEqual(node.worktrees.map(w => w.id), ['wt-1']);
  }
});

function auditFixture() {
  const { graphHtmlCmd } = require('../lib/graph');
  const { _parseFeatureGraph, _roadmapParseMilestones } = require('../lib/pure-utils');
  const root = fs.mkdtempSync(path.join(arena, 'audit-'));
  const store = (name, value) => write(root, '.leerness/' + name, JSON.stringify(value));
  write(root, '.leerness/HARNESS_VERSION', '2.0.0');
  const plan = '### M-0001. Ship\nStatus: planned\nDone-When: acceptance proof\nTasks:\n- [ ] T-0001\n\n### M-0002. Withdrawn\nStatus: dropped\n\n### M-0003. Pause\nStatus: on-hold\n';
  write(root, '.leerness/plan.md', plan);
  write(root, '.leerness/rules.md', 'policy\n'.repeat(18000));
  write(root, '.leerness/current-state.md', ('state\n'.repeat(14000)) + 'api_key=fixture-only-long-placeholder\nlast local line\n');
  write(root, '.leerness/LANGUAGE', 'ko');
  write(root, '.leerness/secret-policy.md', ['-----BEGIN', 'PRIVATE KEY-----'].join(' ') + '\nfixture text only\n');
  write(root, 'src/nested/item.js', "module.exports = [require('../../lib/a'),require('../../docs/b')];");
  write(root, 'lib/a.js', 'module.exports = 1;');
  write(root, 'docs/b.js', 'module.exports = 2;');
  write(root, '.leerness/skills/demo/SKILL.md', 'demo');
  store('previews.json', [{ id:'P-0001', title:'Offline preview', status:'approved', design:'Design detail', features:['Zoom'],
    history:[{at:'2026-01-01',event:'revision-requested',note:'Use corners'}] }]);
  store('bugfix-receipts.json', [{id:'T-0001', repro:'node check.js', rootCause:'Cause detail', siblingScope:{checked:['src/sibling.js']}, verifiedAt:'2026-01-02'}]);
  store('routing-log.json', [{tier:'low',task:'Inspect paths',reason:'Routing detail',signals:['local'],assignments:[{role:'reviewer',provider:'test'}]}]);
  store('user-requests.json', { requests:[{id:'UR-0001',text:'Request detail',linkedTaskIds:['T-0001'],status:'open'}] });
  write(root, '.leerness/feature-graph.md', '## F-0001 Feature detail\n- files: src/nested/item.js\n');
  write(root, '.leerness/reviews/review.md', '# Example review\nVerdict: pending\n');
  const data = { milestones:_roadmapParseMilestones(plan), tasks:[{id:'T-0001',request:'Check src/nested/item.js',evidence:'See M-0001 and D-0001'}],
    skills:[{name:'demo',source:'.leerness/skills/demo/SKILL.md'}] };
  const file = path.join(root, 'leerness.html');
  graphHtmlCmd(root, {quiet:true,_roadmapData:()=>data,_parseFeatureGraph,
    _loadLessons:()=>[{id:'L-0001',text:'Literal <audio> element'}],_loadDecisions:()=>[{id:'D-0001',decision:'Keep file'}],
    _toggleRegistry:{example:{desc:'Toggle detail'}},_loadTechProfile:()=>({current:{languages:[{id:'javascript',evidence:'package.json'}],services:[{id:'local'}]},history:[{at:'2026-01-02',addedLanguages:['javascript']}]})},file);
  const html = fs.readFileSync(file,'utf8');
  return {root,file,html,data:JSON.parse(/^var DATA = (.+);$/m.exec(html)[1])};
}

test('viewer prioritizes daily documents and projects checked operational and linked harness fields', () => {
  const { data, html, root } = auditFixture();
  const { buildDocsData } = require('../lib/graph');
  const docs = buildDocsData(root, 'now', {perCap:2048,totalCap:4096});
  assert.deepEqual(docs.files.slice(0,6).map(d=>d.key), ['state','plan','progress','handoff','previews','tasks']);
  assert.ok(docs.files.find(d=>d.key==='plan').text.includes('acceptance proof'));
  assert.ok(docs.spent <= 4096);
  assert.equal(docs.spent,docs.files.reduce((sum,d)=>sum+Buffer.byteLength(d.text),0));
  assert.equal(data.docs.files.filter(d=>d.guarded).length,1);
  assert.equal(data.docs.files.find(d=>d.guarded).localSource,undefined);
  assert.ok(data.docs.files.find(d=>d.key==='state').localSource.maskedLines.length > 0);
  assert.equal(data.ops.previews[0].revision,'Use corners');
  assert.equal(data.ops.bugfix[0].rootCauseText,'Cause detail');
  assert.deepEqual(data.ops.bugfix[0].siblingChecked,['src/sibling.js']);
  assert.equal(data.ops.routing[0].reason,'Routing detail');
  assert.equal(data.ops.requests[0].id,'UR-0001');
  assert.equal(data.ops.reviews[0].verdict,'Verdict: pending');
  assert.ok(data.nodes.some(n=>n.id==='F-0001'));
  assert.ok(data.roadmap.tasks[0].links.includes('M-0001') && data.roadmap.tasks[0].links.includes('D-0001'));
  assert.equal(data.roadmap.milestones[0].doneWhen,'acceptance proof');
  assert.ok(!html.includes('git -C leerness-pkg worktree prune'));
});

test('offline browser follows ops rows, navigation, document budgets and measured worktree states', {
  skip: !process.env.LEERNESS_TEST_PLAYWRIGHT || !process.env.LEERNESS_TEST_BROWSER ? 'Set LEERNESS_TEST_PLAYWRIGHT and LEERNESS_TEST_BROWSER for browser checks' : false,
}, async t => {
  const { chromium } = require(process.env.LEERNESS_TEST_PLAYWRIGHT);
  const { pathToFileURL } = require('node:url');
  const {root,file,html,data} = auditFixture();
  data.baseBranch = 'trunk';
  data.worktrees = [['unknown',null,null],['clean',0,0],['modified',2,3]].map(([name,dirty,ahead],i)=>({
    id:'wt-'+i,name,dirty,ahead,branch:name,group:'lw/active',subject:name,head:'abcd',oid:'1234',repoRoot:root,ageDays:1,path:root,taskRefs:[],
  }));
  fs.writeFileSync(file,html.replace(/^var DATA = .+;$/m,()=> 'var DATA = '+JSON.stringify(data).replace(/</g,'\\u003c')+';'));
  const browser = await chromium.launch({headless:true,executablePath:process.env.LEERNESS_TEST_BROWSER});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:900},offline:true});
  const errors = [], requests = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if (/^https?:/.test(r.url())) requests.push(r.url());});
  await page.goto(pathToFileURL(file).href);
  const view = id=>page.locator('#sideNav [data-view="'+id+'"]').click();
  const body = page.locator('#inspBody');
  const row = (viewId,attr)=>page.locator('#view-'+viewId+' ['+attr+']').first();
  assert.match(await page.locator('.rulebar').innerText(), /2\/3 점검 · 1 미조회/);
  assert.match(await page.locator('.rulebar').innerText(), /가드 제외 1건/);
  assert.match(await page.locator('#view-overview').innerText(), /trunk 대비/);
  assert.equal(await page.locator('#view-overview [data-ms-id="M-0002"]').count(),0);
  await view('worktrees');
  await page.locator('#expandAllGrps').click();
  for (const metric of ['dirty','ahead']) {
    await page.locator('#wtSortSel').selectOption(metric);
    assert.deepEqual(await page.locator('#view-worktrees [data-row-key]').evaluateAll(rows=>rows.map(r=>r.dataset.rowKey)),['wt-2','wt-1','wt-0']);
  }
  await page.locator('[data-wsub="cleanup"]').click();
  assert.match(await page.locator('[data-wsub="cleanup"]').innerText(), /후보 \(2\)/);
  await view('ops');
  assert.match(await page.locator('.drift-strip').innerText(), /가드 제외 1건/);
  for (const [text,expected] of [['example','Toggle detail'],['Offline preview','Use corners'],['node check.js','src/sibling.js'],['javascript','package.json'],['Inspect paths','Routing detail']]) {
    await page.locator('#view-ops [data-op]').filter({hasText:text}).first().click();
    assert.ok((await body.innerText()).includes(expected),text);
  }
  const bugTable = page.locator('.bug-table').locator('..');
  assert.ok(await bugTable.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await view('docs');
  assert.equal(await page.locator('#inspector').isVisible(),false);
  assert.ok(await page.locator('.doc-body').evaluate(el=>el.clientWidth>800));
  assert.match(await page.locator('[data-di]').filter({hasText:'프로젝트 언어'}).innerText(), /2 B/);
  await page.locator('#localDoc').setInputFiles(path.join(root,'.leerness/current-state.md'));
  await page.waitForFunction(()=>document.querySelector('#docContent')?.textContent.includes('last local line'));
  assert.ok(!(await page.locator('#docContent').innerText()).includes('fixture-only-long-placeholder'));
  await page.locator('#localDoc').setInputFiles({name:'current-state.md',mimeType:'text/plain',buffer:Buffer.from('DIFFERENT SOURCE')});
  await page.waitForFunction(()=>document.querySelector('#localDocStatus')?.textContent.includes('발췌'));
  assert.ok(!(await page.locator('#docContent').innerText()).includes('DIFFERENT SOURCE'));
  await view('roadmap');
  assert.equal(await page.locator('#view-roadmap [data-ms-id]').count(),1);
  await row('roadmap','data-ms-id').click();
  assert.match(await body.innerText(),/acceptance proof/);
  await body.locator('[data-jump-task="T-0001"]').click();
  assert.equal(await page.locator('#inspTitle').innerText(),'T-0001');
  assert.ok(await body.locator('[data-jump-plan="M-0001"]').count());
  assert.ok(await body.locator('[data-jump-dec="D-0001"]').count());
  await body.locator('[data-jump-vol-id="f:src/nested/item.js"]').click();
  const rootCrumb = page.locator('#view-volume [data-crumb-idx]').first();
  if(await rootCrumb.count()) await rootCrumb.click();
  const sector = page.locator('#view-volume [data-vol-click="d:src"]').first();
  {
    assert.equal(await sector.count(),1);
    await sector.dispatchEvent('click');
    const labels = await page.locator('.arc-label').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
    assert.ok(labels.length>0 && labels.length<=4);
    for (const [index,a] of labels.entries()) for (const b of labels.slice(index+1)) {
      assert.ok(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top);
    }
  }
  await view('tree');
  assert.equal(await body.locator('[data-jump-tree-id]').count(),0);
  assert.ok(await body.locator('[data-jump-vol-id]').count());
  await view('memory');
  assert.ok(!(await body.innerText()).includes('src/nested/item.js'));
  await page.locator('[data-msub="lessons"]').click();
  await row('memory','data-les-id').click();
  assert.match(await body.innerText(),/Literal <audio> element/);
  assert.equal(await body.locator('audio').count(),0);
  assert.match(await body.innerText(),/general/);
  await page.locator('[data-msub="skills"]').click();
  await row('memory','data-sk-id').click();
  assert.match(await body.innerText(),/SKILL\.md/);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#mobTabs [data-view="ops"]').click();
  await row('ops','data-op').click();
  assert.ok(await page.locator('#inspector.open').count());
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(()=>!document.querySelector('#inspector.open,#drawerBg.show'));
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
});

test('volume sectors, nested tiles and drilled tiles stay within their bounds', {
  skip: !process.env.LEERNESS_TEST_PLAYWRIGHT || !process.env.LEERNESS_TEST_BROWSER ? 'Set LEERNESS_TEST_PLAYWRIGHT and LEERNESS_TEST_BROWSER for browser checks' : false,
}, async t => {
  const { chromium } = require(process.env.LEERNESS_TEST_PLAYWRIGHT);
  const { pathToFileURL } = require('node:url');
  const { graphHtmlCmd } = require('../lib/graph');
  const root = fs.mkdtempSync(path.join(arena, 'volume-bounds-'));
  // Uneven weights put .github at a thin outer edge and small files beside much larger siblings.
  for (const [name, bytes] of Object.entries({
    'media/large.txt': 760000, 'media/small.txt': 512, 'scripts/tool.txt': 585000,
    'lib/library.txt': 248000, 'bin/cli.txt': 211000, 'assets/image.txt': 167000,
    'docs/guide.txt': 75000, '.github/workflows/build.yml': 6144, '.github/notice.md': 512,
  })) write(root, name, 'a'.repeat(bytes));
  const file = path.join(root, 'leerness.html');
  graphHtmlCmd(root, {quiet:true, _roadmapData:()=>({tasks:[{id:'T-0001',request:'Check media/small.txt'}]})}, file);
  const browser = await chromium.launch({executablePath:process.env.LEERNESS_TEST_BROWSER});
  t.after(() => browser.close());

  for (const viewport of [{width:1440,height:900}, {width:390,height:844}]) {
    const page = await browser.newPage({viewport,offline:true});
    await page.goto(pathToFileURL(file).href + '#volume');
    const stage = page.locator('#volStage');
    for (const metric of ['bytes','files','ontology']) {
      await page.locator('[data-vm="' + metric + '"]').click();
      for (const folder of ['root','.github','media']) {
        if (folder === 'root') {
          assert.equal(await stage.locator('[data-vol-sec="d:.github"]').count(), 1);
          assert.equal(await stage.locator('[data-vol-sec="d:media"] [data-vol-tile="f:media/small.txt"]').count(), 1);
        } else {
          await page.locator('[data-vol-row="d:' + folder + '"]').dispatchEvent('dblclick');
          assert.equal(await page.locator('.crumb-cur').innerText(), folder + '/');
          assert.equal(await stage.locator(':scope > [data-vol-tile]').count(), 2);
        }
        const failures = await stage.evaluate(stage => {
          const failures = [];
          for (const tile of stage.querySelectorAll('[data-vol-sec],[data-vol-tile],.vol-sector-hdr')) {
            const rect = tile.getBoundingClientRect();
            for (const container of new Set([stage, tile.parentElement])) {
              const box = container.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0 || rect.left < box.left - 0.02 || rect.top < box.top - 0.02 ||
                  rect.right > box.right + 0.02 || rect.bottom > box.bottom + 0.02) {
                failures.push({tile:tile.dataset.volSec || tile.dataset.volTile || tile.dataset.volClick, container:container.id || container.dataset.volSec});
              }
            }
          }
          return failures;
        });
        assert.deepEqual(failures, [], viewport.width + 'px · ' + metric + ' · ' + folder);
        if (folder !== 'root') await page.locator('#volUpBtn').click();
      }
    }
    await page.close();
  }
});
