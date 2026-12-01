'use strict';
require('./temp-cleanup').trackTemp(module);
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),Module=require('node:module'),cp=require('node:child_process'),crypto=require('node:crypto');
const selectedSource=process.env.LEERNESS_DERIVED_TEST_SOURCE;
for(const key of Object.keys(process.env))if(/^(?:LEERNESS_|_LEERNESS_|CLAUDE_CODE_|CODEX_THREAD_ID$)/i.test(key))delete process.env[key];process.env.LEERNESS_INTERNAL='1';
const source=path.resolve(selectedSource||path.join(__dirname,'..')),cli=path.join(source,'bin/leerness.js'),mi=require(path.join(source,'lib/memory-input')),graph=require(path.join(source,'lib/graph')),toggles=require(path.join(source,'lib/toggles')),tech=require(path.join(source,'lib/tech-profile'));
const mod=new Module(cli,module);mod.filename=cli;mod.paths=Module._nodeModulePaths(path.dirname(cli));mod._compile(fs.readFileSync(cli,'utf8')+'\nconst originalRoadmapRenderer=_roadmapHTML;module.exports.derivedProbe={_recordHandoffFreshness,_sessionPresenceRecord,_sessionHostSalt,_agentReminderSignal,_latestHandoffFreshness,_getLastHandoffGap,_readSessionEntries,_sessionSignal,_sessionHostIdIfPresent,_roadmapData,_loadDecisions,_loadLessons,_parseFeatureGraph,_autoRoadmapConfig,_saveAutoRoadmapConfig,_autoRoadmap,roadmapAutoCmd,roadmapCmd,renderWith:fn=>{_roadmapHTML=fn?data=>{fn();return originalRoadmapRenderer(data);}:originalRoadmapRenderer;}};',cli);const api=mod.exports.derivedProbe;
const arena=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'t344d-'));let serial=0;
function fixture(){const root=path.join(arena,'p'+serial++),ws=path.join(root,'.leerness'),file=n=>path.join(ws,n),put=(n,b)=>{fs.mkdirSync(path.dirname(file(n)),{recursive:true});fs.writeFileSync(file(n),b);};put('HARNESS_VERSION',require(path.join(source,'package.json')).version+'\n');put('progress-tracker.md','# Tasks\n| ID | Status | Request | Evidence | Next Action | Updated |\n|---|---|---|---|---|---|\n| T-0001 | in-progress | Authored task | source | Keep next | 2026-11-05 |\n');for(const n of ['plan','rules','current-state','session-handoff','task-log','review-evidence','decisions','lessons','guideline'])put(n+'.md','# '+n+'\n');return{root,ws,file,put};}
function gap(f,name,body='Authored source\n'){f.put(name,body);const dir=fs.mkdtempSync(path.join(path.dirname(f.file(name)),'.'+path.basename(name)+'.publish-cas-'));fs.renameSync(f.file(name),path.join(dir,'before'));fs.writeFileSync(path.join(dir,'next'),'replacement');return dir;}
function digest(root){const values=[];function walk(dir){for(const n of fs.readdirSync(dir).sort()){const p=path.join(dir,n),s=fs.lstatSync(p,{bigint:true});values.push([path.relative(root,p),String(s.ino),String(s.mtimeNs),s.isFile()?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null]);if(s.isDirectory())walk(p);}}walk(root);return values;}
function quiet(fn,args=[]){const argv=process.argv,write=process.stdout.write;process.argv=['node',cli,...args];process.stdout.write=()=>true;try{return fn();}finally{process.argv=argv;process.stdout.write=write;api.renderWith(null);}}
function deps(extra={}){return{_roadmapData:api._roadmapData,_loadDecisions:api._loadDecisions,_loadLessons:api._loadLessons,_parseFeatureGraph:api._parseFeatureGraph,_loadToggles:toggles.loadToggles,_loadTechProfile:tech.loadTechProfile,quiet:true,...extra};}
function afterRead(target,change,fn){const open=fs.openSync,read=fs.readFileSync,close=fs.closeSync,handles=new Map();let reached=0;fs.openSync=function(file,...rest){const fd=open.call(this,file,...rest);handles.set(fd,path.resolve(String(file)));return fd;};fs.closeSync=function(fd){handles.delete(fd);return close.call(this,fd);};fs.readFileSync=function(file,...rest){const result=read.call(this,file,...rest);if(!reached&&(typeof file==='number'?handles.get(file):path.resolve(String(file)))===target){reached++;change();}return result;};try{return{result:fn(),reached};}finally{fs.openSync=open;fs.readFileSync=read;fs.closeSync=close;}}
function run(f,args){const env={...process.env};for(const k of Object.keys(env))if(/^(?:LEERNESS_|_LEERNESS_|GIT_|NODE_OPTIONS$|CODEX_THREAD_ID$|CLAUDE_CODE_)/i.test(k))delete env[k];Object.assign(env,{LEERNESS_OFFLINE:'1',LEERNESS_INTERNAL:'1',LEERNESS_NO_AUTO_ROADMAP:'1',LEERNESS_NO_ENV_DETECT:'1',LEERNESS_NO_AUTOCHCP:'1'});const r=cp.spawnSync(process.execPath,[cli,...args,'--path',f.root],{cwd:f.root,env,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});assert.equal(r.error,undefined);assert.equal(r.signal,null);return r;}
for(const n of ['small','large','split-utf8'])test('reminder retains bounded valid '+n+' display',()=>{const f=fixture(),body=n==='small'?'Authored reminder\n':n==='large'?'a'.repeat(70000):'a'.repeat(65535)+'한글';f.put('agent-reminders.md',body);const before=digest(f.root),r=api._agentReminderSignal(f.root);assert.equal(r.truncated,n!=='small');assert(r.head.length);assert(!r.head.join('').includes('\ufffd'));assert.deepEqual(digest(f.root),before);});
test('checked prefix uses at most64KiB per observation and keeps full-read limit',()=>{const f=fixture();f.put('agent-reminders.md','x'.repeat(70000));assert.equal(typeof mi.captureCheckedFilePrefix,'function');const read=fs.readSync;let bytes=0;fs.readSync=function(...args){const n=read.apply(this,args);bytes+=n;return n;};let input;try{input=mi.captureCheckedFilePrefix(f.file('agent-reminders.md'));}finally{fs.readSync=read;}assert.equal(input.bytes.length,65536);assert.equal(bytes,65536);assert.throws(()=>mi.captureCheckedFileInput(f.file('agent-reminders.md'),{maxBytes:65536}),{code:'E_STORE_LIMIT'});assert.throws(()=>mi.captureCheckedFilePrefix(f.file('agent-reminders.md'),65537),{code:'E_STORE_INVALID'});});
test('prefix assertion detects a suffix write when file metadata changes', () => {
  const f = fixture();
  f.put('agent-reminders.md', 'a'.repeat(70000));
  const file = f.file('agent-reminders.md');
  // A normal write can share the creation timestamp on coarse-resolution filesystems.
  const oldTime = new Date('2000-01-01T00:00:00Z');
  fs.utimesSync(file, oldTime, oldTime);
  const input = mi.captureCheckedFilePrefix(file);
  const before = fs.statSync(file, { bigint: true });
  const fd = fs.openSync(file, 'r+');
  try {
    assert.equal(fs.writeSync(fd, Buffer.from('b'), 0, 1, 69999), 1);
  } finally {
    fs.closeSync(fd);
  }
  const after = fs.statSync(file, { bigint: true });
  assert.equal(after.size, before.size);
  assert.notEqual(after.mtimeNs, before.mtimeNs);
  assert.throws(() => mi.assertCheckedFileCurrent(input, file), { code: 'E_STORE_CHANGED' });
});
test('prefix read failure closes the descriptor and preserves bytes',()=>{const f=fixture();f.put('agent-reminders.md','Authored');assert.equal(typeof mi.captureCheckedFilePrefix,'function');const open=fs.openSync,read=fs.readSync,close=fs.closeSync;let fd=null,closed=false;fs.openSync=function(...a){const value=open.apply(this,a);if(path.resolve(String(a[0]))===f.file('agent-reminders.md'))fd=value;return value;};fs.readSync=function(...a){if(a[0]===fd)throw Object.assign(new Error('fixture'),{code:'EIO'});return read.apply(this,a);};fs.closeSync=function(value){if(value===fd)closed=true;return close.call(this,value);};try{assert.throws(()=>mi.captureCheckedFilePrefix(f.file('agent-reminders.md')),{code:'E_STORE_UNREADABLE'});assert(closed);}finally{fs.openSync=open;fs.readSync=read;fs.closeSync=close;}assert.equal(fs.readFileSync(f.file('agent-reminders.md'),'utf8'),'Authored');});
for(const name of ['agent-reminders.md','cache/handoffs/unaddressed.json','last-handoff.json'])test('advisory refuses publication gap for '+name,()=>{const f=fixture();gap(f,name);const before=digest(f.root);assert.throws(()=>name==='agent-reminders.md'?api._agentReminderSignal(f.root):api._getLastHandoffGap(f.root),{code:'E_STORE_CHANGED'});assert.deepEqual(digest(f.root),before);});
test('reminder malformed UTF8 is not displayed as replacement text',()=>{const f=fixture();f.put('agent-reminders.md',Buffer.from([0x61,0xff]));const before=digest(f.root);const signal=api._agentReminderSignal(f.root);assert.equal(signal.unreadable,true);assert.equal(signal.lines,null);assert.deepEqual(signal.head,[]);assert.deepEqual(digest(f.root),before);});
test('reminder rejects hard links without modifying either name',()=>{const f=fixture();f.put('original.md','Authored');fs.linkSync(f.file('original.md'),f.file('agent-reminders.md'));const before=digest(f.root);assert.throws(()=>api._agentReminderSignal(f.root),{code:'E_STORE_INVALID'});assert.deepEqual(digest(f.root),before);});
for(const args of [['hook','session-start'],['handoff','--json'],['handoff','--inspect','--json']])test(args.join(' ')+' does not hide reminder read failure',()=>{const f=fixture();gap(f,'agent-reminders.md');const before=digest(f.root),r=run(f,args);assert.equal(r.status,1,r.stdout+r.stderr);const value=JSON.parse(r.stdout);if(args[0]==='hook')assert.match(value.hookSpecificOutput.additionalContext,/unavailable/);else assert(value.code);assert.deepEqual(digest(f.root),before);});
test('freshness uses checked file mtime instead of claimed last',()=>{const f=fixture();f.put('cache/handoffs/unaddressed.json',JSON.stringify({last:'2099-01-01T00:00:00.000Z',history:['kept']}));const file=f.file('cache/handoffs/unaddressed.json'),stamp=new Date('2020-01-01T00:00:00Z');fs.utimesSync(file,stamp,stamp);const r=api._latestHandoffFreshness(f.root);assert.equal(r.last,stamp.toISOString());assert.deepEqual(r.history,['kept']);});
for(const name of ['cache/handoffs/unaddressed.json','last-handoff.json'])test('freshness checks metadata and bytes together for '+name,()=>{const f=fixture();f.put(name,JSON.stringify({history:['before']}));const file=f.file(name);let reached=0;assert.throws(()=>afterRead(file,()=>{reached++;fs.writeFileSync(file,JSON.stringify({history:['independent']}));},()=>api._getLastHandoffGap(f.root)),{code:'E_STORE_CHANGED'});assert.equal(reached,1);assert.deepEqual(JSON.parse(fs.readFileSync(file)).history,['independent']);});
test('presence missing directory remains known empty',()=>{const f=fixture(),r=api._sessionSignal(f.root,{env:{},language:'en'});assert.equal(r.others,0);assert.equal(r.storeError,null);});
for(const mode of ['gap','invalid-json','hardlink'])test('presence marks unavailable record unknown: '+mode,()=>{const f=fixture(),name='cache/sessions/session-0001.json';if(mode==='gap')gap(f,name);else if(mode==='invalid-json')f.put(name,'{');else{f.put('original.json',JSON.stringify({sessionKey:'session-0001'}));fs.mkdirSync(path.dirname(f.file(name)),{recursive:true});fs.linkSync(f.file('original.json'),f.file(name));}const before=digest(f.root),r=api._sessionSignal(f.root,{env:{},language:'en'});assert.equal(r.others,null);assert(r.storeError);assert.deepEqual(digest(f.root),before);});
test('presence host metadata gap is unknown instead of another machine',()=>{const f=fixture();gap(f,'cache/sessions/.host-salt');const before=digest(f.root),r=api._sessionSignal(f.root,{env:{},language:'en'});assert.equal(r.others,null);assert(r.storeError);assert.deepEqual(digest(f.root),before);});
for(const name of ['feature-graph.md','skill-index.md','toggles.json','tech-profile.json'])test('graph publication refuses unavailable '+name,()=>{const f=fixture();gap(f,name);const out=path.join(f.root,'leerness.html');fs.writeFileSync(out,'Owner output');assert.throws(()=>graph.graphHtmlCmd(f.root,deps(),out));assert.equal(fs.readFileSync(out,'utf8'),'Owner output');});
for(const which of ['source','output'])test('graph refuses late '+which+' change',()=>{const f=fixture(),out=path.join(f.root,'leerness.html');fs.writeFileSync(out,'Owner output');const changed=deps({_loadDecisions:(root,reader)=>{if(which==='source')f.put('plan.md','# Independent plan\n');else fs.writeFileSync(out,'Independent output');return api._loadDecisions(root,reader);}});assert.throws(()=>graph.graphHtmlCmd(f.root,changed,out),{code:which==='source'?'E_STORE_CHANGED':'E_OUTPUT_CHANGED'});assert.equal(fs.readFileSync(out,'utf8'),which==='source'?'Owner output':'Independent output');});
for(const which of ['source','output'])test('roadmap refuses late '+which+' change',()=>{const f=fixture(),out=path.join(f.root,'roadmap.html');fs.writeFileSync(out,'Owner output');api.renderWith(()=>{if(which==='source')f.put('plan.md','# Independent plan\n');else fs.writeFileSync(out,'Independent output');});assert.throws(()=>quiet(()=>api.roadmapCmd(f.root),['--out',out]),{code:which==='source'?'E_STORE_CHANGED':'E_OUTPUT_CHANGED'});assert.equal(fs.readFileSync(out,'utf8'),which==='source'?'Owner output':'Independent output');});
test('graph normal HTML and injection neutralization remain valid', () => {
  const f = fixture(), out = path.join(f.root, 'leerness.html');
  const decision = 'Owner </script> source';
  f.put('decisions.md', decision);
  assert.ok(graph.graphHtmlCmd(f.root, deps(), out).ok);
  const text = fs.readFileSync(out, 'utf8');
  assert.equal((text.match(/<\/script>/g) || []).length, 1);
  const data = JSON.parse(/^var DATA = (.+);$/m.exec(text)[1]);
  assert.ok(data.roadmap.tasks.some(t => t.id === 'T-0001'));
  assert.equal(data.docs.files.find(f => f.key === 'decisions').text, decision);
});
for(const method of ['_autoRoadmapConfig','_saveAutoRoadmapConfig'])test(method+' preserves unresolved cache publication',()=>{const f=fixture(),dir=gap(f,'cache/auto-roadmap.json'),original=fs.readFileSync(path.join(dir,'before'));assert.throws(()=>method==='_autoRoadmapConfig'?api[method](f.root):api[method](f.root,{enabled:true}));assert.deepEqual(fs.readFileSync(path.join(dir,'before')),original);assert(!fs.existsSync(f.file('cache/auto-roadmap.json')));});
test('auto-graph refuses unavailable config instead of applying defaults',()=>{const f=fixture();gap(f,'cache/auto-roadmap.json');const out=path.join(f.root,'leerness.html');fs.writeFileSync(out,'Owner output');assert.equal(quiet(()=>api._autoRoadmap(f.root,'session-close',{quiet:true})),false);assert.equal(fs.readFileSync(out,'utf8'),'Owner output');});
test('auto-roadmap cache save binds deciding config snapshot',()=>{const f=fixture();f.put('cache/auto-roadmap.json',JSON.stringify({enabled:false,extension:'before'}));const snapshot=require(path.join(source,'lib/stored-read-snapshot')).createSnapshot(f.root),cfg=api._autoRoadmapConfig(f.root,snapshot);f.put('cache/auto-roadmap.json',JSON.stringify({enabled:false,extension:'independent'}));assert.throws(()=>api._saveAutoRoadmapConfig(f.root,{...cfg,enabled:true},snapshot),{code:'E_STORE_CHANGED'});assert.equal(JSON.parse(fs.readFileSync(f.file('cache/auto-roadmap.json'))).extension,'independent');});

function sessionWrite(fn) {
  const keys = ['LEERNESS_INTERNAL', 'LEERNESS_SESSION_ID', 'LEERNESS_NO_LOCK_WARN', 'CI', 'GITHUB_ACTIONS'];
  const prior = new Map(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  process.env.LEERNESS_SESSION_ID = 'session-0001';
  process.env.LEERNESS_NO_LOCK_WARN = '1';
  try { return fn(); } finally {
    for (const [key, value] of prior) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
for(const name of ['cache/handoffs/unaddressed.json','cache/sessions/session-0001.json'])test('metadata writer refuses publication gap for '+name,()=>{const f=fixture(),dir=gap(f,name),before=fs.readFileSync(path.join(dir,'before'));const r=name.includes('handoffs')?api._recordHandoffFreshness(f.root):sessionWrite(()=>api._sessionPresenceRecord(f.root,'handoff'));assert.equal(r.written,false);assert.match(r.reason,/unavailable/);assert.deepEqual(fs.readFileSync(path.join(dir,'before')),before);assert(!fs.existsSync(f.file(name)));});
for(const name of ['cache/handoffs/unaddressed.json','cache/sessions/session-0001.json'])test('metadata writer preserves corrupt prior '+name,()=>{const f=fixture();f.put(name,'{owner corruption');const r=name.includes('handoffs')?api._recordHandoffFreshness(f.root):sessionWrite(()=>api._sessionPresenceRecord(f.root,'handoff'));assert.equal(r.written,false);assert.equal(fs.readFileSync(f.file(name),'utf8'),'{owner corruption');});
test('host salt creation refuses a displaced original',()=>{const f=fixture(),dir=gap(f,'cache/sessions/.host-salt','a'.repeat(32));assert.throws(()=>api._sessionHostSalt(f.root),{code:'E_STORE_CHANGED'});assert.equal(fs.readFileSync(path.join(dir,'before'),'utf8'),'a'.repeat(32));assert(!fs.existsSync(f.file('cache/sessions/.host-salt')));});
test('normal freshness refresh preserves authored extension',()=>{const f=fixture();f.put('cache/handoffs/unaddressed.json',JSON.stringify({history:['kept'],extension:{authored:true}}));assert.equal(api._recordHandoffFreshness(f.root).written,true);const doc=JSON.parse(fs.readFileSync(f.file('cache/handoffs/unaddressed.json')));assert.deepEqual(doc.extension,{authored:true});assert.equal(doc.history[0],'kept');assert.equal(doc.history.length,2);});

for (const sub of ['on', 'off']) test('auto-roadmap first config write with missing cache parent: ' + sub, () => {
  const f = fixture();
  assert.equal(fs.existsSync(f.file('cache')), false);
  quiet(() => api.roadmapAutoCmd(f.root, sub), ['--on-every-change']);
  const config = JSON.parse(fs.readFileSync(f.file('cache/auto-roadmap.json'), 'utf8'));
  assert.equal(config.enabled, sub === 'on');
  assert.equal(config.onEveryChange, sub === 'on');
});
