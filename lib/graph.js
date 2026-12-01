 
 
 
 
 
 
 
'use strict';
const path = require('path');
const { createHash } = require('node:crypto');
const { absRoot, log, mkdirp, assertWriteAllowed } = require('./io');
const { createSnapshot } = require('./stored-read-snapshot');
const { readCheckedText } = require('./managed-text');
const { withStateLock } = require('./state-lock');
const { captureMemoryOutput, publishMemoryOutput } = require('./memory-output');
const { NONSECRET_KEYS } = require('./project-config');
 
 
const _redact = require('./pure-utils').redactSecrets;
 
const _hasCred = require('./pure-utils').hasCredentialMarker;

const { collectOpsData, collectWorktreesAndBranches, collectVolumeTree } = require('./graph-collectors');

const VOLUME_LIST_FIELDS = ['tasks', 'decisions', 'lessons', 'bugfix', 'worktrees', 'reqs', 'usedBy'];

// The CLI embeds its checked snapshot into this standalone offline viewer.
const TEMPLATE = String.raw`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>leerness — 하네스 · 워크트리 · 브랜치 통합 관제</title>
<style>
:root{
  --bg:#f5f4ef;
  --rail:#eae8e0;
  --sheet:#fcfbf8;
  --tint:#f1efe7;
  --row-hover:#eeece3;
  --row-sel:#e7f0fa;
  --ink:#1a2026;
  --ink-2:#36414c;
  --mut:#525d68;
  --line:#d2d0c7;
  --line-soft:#e4e1d8;
  --cobalt:#1d5fa7;
  --cobalt-hi:#154a84;
  --cobalt-bg:#eaf1f9;
  --cobalt-bd:#b7d0ec;
  --verm:#c83e2b;
  --verm-bg:#fcefed;
  --verm-bd:#eabeb7;
  --pine:#216e4e;
  --pine-bg:#ebf6f0;
  --pine-bd:#b4dbc8;
  --amber:#9e5a08;
  --amber-bg:#fbf4e6;
  --amber-bd:#e5cca0;
  --sans:"Pretendard Variable","Pretendard","Apple SD Gothic Neo","Malgun Gothic",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  --mono:ui-monospace,"Cascadia Code","SF Mono",Menlo,Consolas,monospace;
  --ease:cubic-bezier(.16,1,.3,1);
}
*{box-sizing:border-box;margin:0;padding:0}
::selection{background:#cfe1f5;color:var(--ink)}
html,body{height:100%;background:var(--bg);color:var(--ink);font:13.5px/1.5 var(--sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
button,input,select{font:inherit;color:inherit}
input{caret-color:var(--cobalt)}
a{color:var(--cobalt);text-underline-offset:3px}
:focus-visible{outline:2px solid var(--cobalt);outline-offset:2px}
.mono{font-family:var(--mono);font-size:12px;font-variant-numeric:tabular-nums}
.nw{white-space:nowrap}
.num{font-variant-numeric:tabular-nums}

/* Scrollbars — warm stone aligned */
::-webkit-scrollbar{width:8px;height:8px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:#cac6ba;border:2px solid transparent;background-clip:content-box;border-radius:4px}
::-webkit-scrollbar-thumb:hover{background:#9f9a8d;border:2px solid transparent;background-clip:content-box}

/* App Shell */
.app{display:grid;grid-template-rows:52px 1fr;grid-template-columns:minmax(0,1fr);width:100%;max-width:100vw;height:100vh;height:100dvh;overflow:hidden}

/* Top Swiss 3-Zone Header */
.topbar{background:var(--sheet);border-bottom:1px solid var(--line);display:grid;grid-template-columns:224px 1fr 348px;align-items:center;z-index:20}
.tb-brand{height:100%;padding:0 16px;background:var(--rail);border-right:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:8px}
.brand-lockup{display:flex;align-items:center;gap:8px}
.brand-mark{width:18px;height:18px;display:grid;place-items:center;color:var(--ink);flex:none}
.tb-brand h1{font-size:15.5px;font-weight:800;letter-spacing:-.02em;color:var(--ink)}
.tb-ver{font:12px var(--mono);color:var(--mut)}
.tb-mid{padding:0 20px;display:flex;align-items:center;justify-content:space-between;gap:14px;min-width:0}
.tb-coord{display:flex;align-items:center;gap:7px;font:12.5px var(--sans);color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tb-coord strong{color:var(--ink);font-size:13.5px;font-weight:700}
.tb-sep{color:var(--line)}
.search-wrap{position:relative;width:296px;max-width:44%;flex:none}
.search-wrap svg{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--mut);pointer-events:none}
.search-in{width:100%;height:32px;background:var(--bg);border:1px solid var(--line);border-radius:3px;padding:0 34px 0 30px;font-size:12.5px;color:var(--ink);transition:border-color 150ms var(--ease),background 150ms var(--ease)}
.search-in::placeholder{color:var(--mut)}
.search-in:focus{background:var(--sheet);border-color:var(--cobalt);outline:none}
.search-kbd{position:absolute;right:7px;top:50%;transform:translateY(-50%);font:12px var(--mono);color:var(--mut);border:1px solid var(--line);background:var(--sheet);padding:0 5px;border-radius:2px;pointer-events:none}
.tb-right{height:100%;padding:0 16px;border-left:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:10px;font:12px var(--sans);color:var(--mut)}
.seal{display:inline-flex;align-items:center;gap:6px;color:var(--pine);font-weight:700;white-space:nowrap}
.seal-dot{width:7px;height:7px;border-radius:50%;background:var(--pine);flex:none}
.insp-toggle-btn{display:none;align-items:center;gap:5px;padding:4px 10px;border:1px solid var(--line);background:var(--bg);border-radius:3px;font:600 12px var(--sans);color:var(--ink);cursor:pointer;white-space:nowrap}

/* Main 3-Column Workspace */
.workspace{display:grid;grid-template-columns:224px 1fr 348px;min-height:0;position:relative}

/* Left Stone Navigation Rail */
.rail{background:var(--rail);border-right:1px solid var(--line);padding:12px 10px;display:flex;flex-direction:column;gap:12px;overflow-y:auto}
.nav-list{display:flex;flex-direction:column;gap:2px}
.nav-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid transparent;border-radius:3px;background:transparent;color:var(--ink);font-size:13px;font-weight:500;cursor:pointer;text-align:left;transition:background 140ms var(--ease),color 140ms var(--ease)}
.nav-btn:hover{background:#dfddd4}
.nav-btn.on{background:var(--cobalt);color:#fff;font-weight:600}
.nav-btn .nl{display:flex;align-items:center;gap:8px;min-width:0}
.nav-btn .nl svg{flex:none;opacity:.85}
.nav-btn .nc{font:12px var(--mono);color:var(--mut);font-variant-numeric:tabular-nums;flex:none}
.nav-btn.on .nc{color:#dce9f8}

.rail-sec{border-top:1px solid var(--line);padding-top:10px}
.rail-h{font-size:12px;font-weight:700;color:var(--mut);padding:0 8px 6px;display:flex;justify-content:space-between;align-items:center}
.grp-btn{width:100%;display:flex;align-items:center;justify-content:space-between;padding:5.5px 8px;border:none;border-bottom:1px solid #dedcd3;background:transparent;color:var(--ink);font-size:12.5px;cursor:pointer;text-align:left;transition:background 120ms var(--ease)}
.grp-btn:hover{background:#e1dfd6}
.grp-btn.on{background:var(--cobalt-bg);color:var(--cobalt);font-weight:600}
.grp-btn .gc{font:600 12px var(--mono);color:var(--mut);font-variant-numeric:tabular-nums}
.grp-btn.on .gc{color:var(--cobalt)}

.rail-budget{margin-top:auto;border-top:1px solid var(--line);padding:10px 6px 2px;display:flex;flex-direction:column;gap:7px}
.b-line{display:flex;justify-content:space-between;align-items:baseline;gap:6px;font:12px var(--sans);color:var(--ink-2);white-space:nowrap}
.b-track{height:4px;background:#d6d3c9;overflow:hidden}
.b-track i{display:block;height:100%;background:var(--cobalt)}
.rail-meta{font:12px/1.55 var(--sans);color:var(--mut)}
.rail-meta code{font-family:var(--mono);font-size:11.5px;color:var(--ink);font-weight:600}

/* Mobile Controls Bar (hidden on desktop) */
.mob-bar{display:none;flex-direction:column;background:var(--rail);border-bottom:1px solid var(--line)}
.mob-tabs{display:flex;padding:6px 10px 5px;gap:4px;overflow-x:auto;white-space:nowrap}
.mob-tab{padding:5px 9px;border:1px solid var(--line);border-radius:3px;background:var(--sheet);font-size:12px;font-weight:500;color:var(--ink);cursor:pointer;flex:none}
.mob-tab.on{background:var(--cobalt);border-color:var(--cobalt);color:#fff;font-weight:600}
.mob-subbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 10px 7px;border-top:1px solid #dcd9cf}
.mob-grp-sel{flex:1;min-width:0;height:28px;border:1px solid var(--line);background:var(--sheet);padding:0 8px;border-radius:3px;font-size:12px;color:var(--ink)}
.mob-budget{font:11.5px var(--sans);color:var(--mut);white-space:nowrap}

/* Center Survey Canvas */
.main{overflow-y:auto;padding:14px 20px 24px;display:flex;flex-direction:column;gap:12px;min-width:0}

/* Views */
.view-pane{display:none;flex-direction:column;gap:12px;min-width:0;max-width:100%}
.view-pane.on{display:flex}
.view-pane.graph-pane{height:100%;gap:0}

/* Survey Sheet Container */
.sheet{background:var(--sheet);border:1px solid var(--line);min-width:0;max-width:100%}
.sheet-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.sheet-head h2,.sheet-head h3{font-size:14px;font-weight:700;letter-spacing:-.01em;color:var(--ink)}
.sheet-sub{font:12px var(--sans);color:var(--mut)}

/* Signature Move: Branch Divergence Elevation Ribbon */
.ribbon-box{background:var(--sheet);border:1px solid var(--line);padding:11px 14px 10px}
.ribbon-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap}
.ribbon-top h2{font-size:14px;font-weight:700;letter-spacing:-.01em}
.ribbon-legend{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.leg-btn{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border:1px solid var(--line);background:var(--bg);font-size:12px;color:var(--ink-2);cursor:pointer;border-radius:2px;transition:all 140ms var(--ease)}
.leg-btn:hover{border-color:var(--ink-2)}
.leg-btn.on{border-color:var(--cobalt);background:var(--cobalt-bg);color:var(--cobalt);font-weight:600}
.leg-dot{width:8px;height:8px;border-radius:50%;flex:none}
.ribbon-stage{position:relative;border:1px solid var(--line-soft);background:#faf9f4;overflow:hidden}
.ribbon-svg{width:100%;height:118px;display:block}
.ribbon-node{cursor:pointer}
.ribbon-node .rn-dot{transition:r 150ms var(--ease)}
.ribbon-node:hover .rn-ring{stroke-width:2.2}
.ribbon-tip{position:absolute;pointer-events:none;background:var(--ink);color:#fcfbf8;padding:7px 10px;border-radius:3px;font-size:12px;line-height:1.45;box-shadow:0 6px 20px rgba(26,32,38,.22);opacity:0;transform:translateY(3px);transition:opacity 120ms var(--ease),transform 120ms var(--ease);z-index:12;max-width:290px}
.ribbon-tip.show{opacity:1;transform:translateY(0)}
.ribbon-tip strong{display:block;font-size:12.5px;margin-bottom:2px}
.ribbon-tip .m{font:11.5px var(--mono);color:#c7d4e2}

/* Hairline 5-Cell Harness Rule Bar */
.rulebar{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border:1px solid var(--line);background:var(--sheet)}
.rcell{min-width:0;padding:8px 11px;border-right:1px solid var(--line);border-bottom:none;background:transparent;text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:2px;transition:background 130ms var(--ease)}
.rcell:last-child{border-right:none}
.rcell:hover{background:var(--tint)}
.rcell .rk{font-size:12px;font-weight:600;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rcell .rv{font:700 14.5px var(--sans);color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rcell .rv .mono{font-size:14.5px;font-weight:700}
.rcell .rs{font-size:11.5px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rcell .rv.c-verm{color:var(--verm)}
.rcell .rv.c-amber{color:var(--amber)}
.rcell .rv.c-pine{color:var(--pine)}

/* Filter Pills & Sort Controls */
.controls{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.chip-btn{padding:3.5px 8px;border:1px solid var(--line);background:var(--bg);color:var(--ink-2);font-size:12px;font-weight:500;border-radius:2px;cursor:pointer;transition:all 130ms var(--ease);font-variant-numeric:tabular-nums}
.chip-btn:hover{border-color:var(--mut);background:var(--tint)}
.chip-btn.on{border-color:var(--cobalt);background:var(--cobalt-bg);color:var(--cobalt);font-weight:600}
.sort-sel{height:28px;padding:0 8px;border:1px solid var(--line);background:var(--bg);font-size:12px;color:var(--ink);border-radius:2px;cursor:pointer}

/* Tables */
.tbl-scroll{overflow-x:auto}
table.grid-tbl{width:100%;border-collapse:collapse;font-size:12.5px}
table.grid-tbl th{text-align:left;padding:7px 11px;font-size:12px;font-weight:700;color:var(--mut);background:var(--tint);border-bottom:1px solid var(--line);white-space:nowrap}
table.grid-tbl td{padding:7.5px 11px;border-bottom:1px solid var(--line-soft);vertical-align:middle}
table.grid-tbl tbody tr{cursor:pointer;transition:background 110ms var(--ease)}
table.grid-tbl tbody tr:hover td{background:var(--row-hover)}
table.grid-tbl tbody tr.sel td{background:var(--row-sel)}
.wt-name{font-weight:700;color:var(--ink);display:flex;align-items:center;gap:6px;white-space:nowrap}
.wt-sub{display:block;font-size:12px;color:var(--mut);margin-top:1px;max-width:255px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pri-tag{font:600 10.5px var(--mono);padding:1px 5px;border:1px solid var(--cobalt-bd);background:var(--cobalt-bg);color:var(--cobalt)}

/* Status Badges */
.st{display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;font:600 11px var(--mono);border:1px solid transparent;border-radius:2px;white-space:nowrap;margin:1px 4px 1px 0}
.st-ko{font-family:var(--sans);font-size:11.5px}
.st-verm{color:var(--verm);background:var(--verm-bg);border-color:var(--verm-bd)}
.st-amber{color:var(--amber);background:var(--amber-bg);border-color:var(--amber-bd)}
.st-pine{color:var(--pine);background:var(--pine-bg);border-color:var(--pine-bd)}
.st-cobalt{color:var(--cobalt);background:var(--cobalt-bg);border-color:var(--cobalt-bd)}
.st-mut{color:var(--mut);background:var(--tint);border-color:var(--line)}

/* Collapse Footer Bar */
.fold-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 13px;background:var(--tint);border-top:1px solid var(--line);font-size:12px;color:var(--mut);flex-wrap:wrap}
.btn-link{border:1px solid var(--cobalt-bd);background:var(--cobalt-bg);color:var(--cobalt);padding:4px 10px;border-radius:2px;font-size:12px;font-weight:600;cursor:pointer;transition:background 130ms var(--ease)}
.btn-link:hover{background:#dce9f7}
.btn-sec{border:1px solid var(--line);background:var(--sheet);color:var(--ink);padding:4px 10px;border-radius:2px;font-size:12px;font-weight:600;cursor:pointer}
.btn-sec:hover{background:var(--tint)}

/* Split Overview Ledger */
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.ledger-list{display:flex;flex-direction:column}
.ledger-row{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8.5px 13px;border-bottom:1px solid var(--line-soft);cursor:pointer;transition:background 110ms var(--ease)}
.ledger-row:last-child{border-bottom:none}
.ledger-row:hover{background:var(--row-hover)}
.ledger-row.sel{background:var(--row-sel)}
.lr-main{min-width:0;flex:1}
.lr-title{font-size:12.5px;font-weight:600;color:var(--ink);line-height:1.4;word-break:break-word}
.lr-meta{font:12px var(--sans);color:var(--mut);margin-top:2px}

/* Group Accordion */
.grp-block{border:1px solid var(--line);background:var(--sheet)}
.grp-hdr{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 14px;background:var(--tint);border:none;border-bottom:1px solid transparent;cursor:pointer;text-align:left}
.grp-hdr[aria-expanded="true"]{border-bottom-color:var(--line)}
.grp-hdr-l{display:flex;align-items:center;gap:8px;font-weight:700;font-size:13px}
.grp-hdr-r{display:flex;align-items:center;gap:8px;font:12px var(--sans);color:var(--mut)}
.chev{display:inline-flex;align-items:center;justify-content:center;transition:transform 150ms var(--ease);color:var(--mut)}
.grp-hdr[aria-expanded="true"] .chev{transform:rotate(90deg);color:var(--ink)}

/* Sub-tabs */
.subtabs{display:inline-flex;border:1px solid var(--line);background:var(--bg);padding:2px;gap:2px}
.subtab{padding:5px 12px;border:none;background:transparent;color:var(--mut);font-size:12px;font-weight:600;cursor:pointer;border-radius:2px}
.subtab.on{background:var(--sheet);color:var(--ink);box-shadow:0 1px 2px rgba(26,32,38,.08)}

/* Progress Track */
.prog-wrap{display:flex;align-items:center;gap:8px;margin-top:5px}
.prog-track{flex:1;height:5px;background:var(--rail);overflow:hidden}
.prog-track i{display:block;height:100%;background:var(--cobalt)}
.prog-track.done i{background:var(--pine)}

/* Drift / Health Diagnostics Strip in Ops View */
.drift-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border:1px solid var(--line);background:var(--sheet)}
.dcell{padding:11px 14px;border-right:1px solid var(--line);display:flex;flex-direction:column;gap:3px}
.dcell:last-child{border-right:none}
.dcell .dk{font-size:12px;font-weight:600;color:var(--mut)}
.dcell .dv{font-size:15px;font-weight:700;color:var(--ink)}
.dcell .ds{font-size:12px;color:var(--mut)}

/* Folder Volume Treemap & Ontology Overlay View */
.vol-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;background:var(--sheet);border:1px solid var(--line);flex-wrap:wrap}
.vol-crumbs{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:13px;font-weight:700}
.crumb-btn{border:1px solid transparent;background:transparent;padding:3px 7px;border-radius:2px;cursor:pointer;color:var(--cobalt);font-weight:700;font-size:13px}
.crumb-btn:hover{background:var(--cobalt-bg);border-color:var(--cobalt-bd)}
.crumb-cur{padding:3px 6px;color:var(--ink)}
.crumb-sep{color:var(--mut);font-weight:400}
.vol-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.vol-layer-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:var(--tint);border:1px solid var(--line);border-top:none;flex-wrap:wrap;font-size:12px}
.vol-layers{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.layer-btn{display:inline-flex;align-items:center;gap:5px;padding:3.5px 9px;border:1px solid var(--line);background:var(--sheet);color:var(--ink-2);font-size:12px;font-weight:500;border-radius:2px;cursor:pointer;transition:all 130ms var(--ease)}
.layer-btn:hover{border-color:var(--mut)}
.layer-btn.on{border-color:var(--cobalt);background:var(--cobalt-bg);color:var(--cobalt);font-weight:600}
.layer-btn.off{opacity:.48}
.layer-sw{width:10px;height:3px;border-radius:1px;flex:none}
.layer-sw.dash{background:repeating-linear-gradient(to right,currentColor 0,currentColor 4px,transparent 4px,transparent 7px)}
.vol-summary{font-size:12px;color:var(--mut)}

.vol-stage-wrap{position:relative;border:1px solid var(--line);border-top:none;background:#fcfbf8;overflow:hidden}
.vol-stage{position:relative;width:100%;height:500px;user-select:none}
.vol-sector{position:absolute;border:1px solid #b8b4a8;background:#f7f5ee;overflow:hidden;transition:opacity 150ms var(--ease),border-color 150ms var(--ease)}
.vol-sector.dim{opacity:.46}
.vol-sector.hi{border-color:var(--cobalt);z-index:3}
.vol-sector-hdr{position:absolute;top:0;left:0;right:0;height:min(24px,100%);padding:0 min(7px,4%);background:#ece9df;border-bottom:1px solid #d2cfc4;display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;font-weight:700;color:var(--ink);cursor:pointer;overflow:hidden;white-space:nowrap}
.vol-sector-hdr:hover{background:#e3dfd3}
.vol-sector-hdr.sel{background:var(--cobalt);color:#fff;border-bottom-color:var(--cobalt)}
.vol-sector-hdr.sel .vs-meta{color:#dce9f8}
.vs-meta{font:500 11px var(--mono);color:var(--mut);flex:none}
.vol-tile{position:absolute;border:1px solid #d5d2c8;background:#fcfbf8;overflow:hidden;cursor:pointer;padding:5px 7px;display:flex;flex-direction:column;justify-content:space-between;transition:background 130ms var(--ease),border-color 130ms var(--ease),opacity 150ms var(--ease)}
.vol-tile:empty{padding:0}
.vol-sector.vol-sliver,.vol-sector.vol-sliver>.vol-sector-hdr,.vol-tile.vol-sliver{border:0;padding:0}
.vol-tile:hover{background:#f1f5fb;border-color:var(--cobalt);z-index:4}
.vol-tile.sel{background:#e3eefb;border-color:var(--cobalt);box-shadow:inset 0 0 0 1px var(--cobalt);z-index:5}
.vol-tile.rel-hi{border-color:var(--cobalt);background:#edf4fc;z-index:4}
.vol-tile.dim{opacity:.42}
.vol-tile.heat-dirty{background:#fcefed;border-color:#dfa59b}
.vol-tile.heat-dirty:hover,.vol-tile.heat-dirty.sel{background:#f8dfdb;border-color:var(--verm)}
.vol-tile.heat-wt{background:#eef4fb;border-color:#b7d0ec}
.vt-name{font-size:12px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25}
.vt-sub{font:11px var(--mono);color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.vt-badges{display:flex;align-items:center;gap:4px;margin-top:auto;flex-wrap:nowrap;overflow:hidden}
.vt-pill{font:600 10px var(--mono);padding:1px 4px;border-radius:2px;border:1px solid transparent;white-space:nowrap}
.vp-verm{color:var(--verm);background:#fff;border-color:var(--verm-bd)}
.vp-cob{color:var(--cobalt);background:#fff;border-color:var(--cobalt-bd)}
.vp-pine{color:var(--pine);background:#fff;border-color:var(--pine-bd)}

.vol-arcs-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:8}
.vol-tip{position:absolute;pointer-events:none;background:var(--ink);color:#fcfbf8;padding:8px 11px;border-radius:3px;font-size:12px;line-height:1.45;box-shadow:0 8px 24px rgba(26,32,38,.25);opacity:0;transform:translateY(3px);transition:opacity 120ms var(--ease),transform 120ms var(--ease);z-index:15;max-width:300px}
.vol-tip.show{opacity:1;transform:translateY(0)}
.vol-tip strong{display:block;font-size:12.5px;margin-bottom:2px}
.vol-tip .m{font:11.5px var(--mono);color:#c7d4e2}

.vol-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:var(--tint);border:1px solid var(--line);border-top:none;font-size:12px;color:var(--mut);flex-wrap:wrap}
.vol-rel-table{background:var(--sheet);border:1px solid var(--line)}

/* Folder & File Hierarchy Tree Explorer View */
.tree-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;background:var(--sheet);border-bottom:1px solid var(--line);flex-wrap:wrap}
.tree-filters{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 14px;background:var(--tint);border-bottom:1px solid var(--line);flex-wrap:wrap}
.tree-col-hdr,.tree-row{display:grid;grid-template-columns:minmax(0,1fr) 186px 124px 92px;align-items:center;gap:10px;padding:0 14px}
.tree-col-hdr{height:30px;background:var(--tint);border-bottom:1px solid var(--line);font-size:12px;font-weight:700;color:var(--mut)}
.tree-col-hdr .tr-r{text-align:right}
.tree-body{display:flex;flex-direction:column}
.tree-row{min-height:33px;border-bottom:1px solid var(--line-soft);cursor:pointer;transition:background 100ms var(--ease);position:relative}
.tree-row:last-child{border-bottom:none}
.tree-row:hover{background:var(--row-hover)}
.tree-row.sel{background:var(--row-sel)}
.tree-row.is-dir{background:#faf9f4}
.tree-row.is-dir:hover{background:#eeece3}
.tree-row.is-dir.sel{background:var(--row-sel)}
.tree-name-cell{display:flex;align-items:center;min-width:0;height:100%;gap:0;overflow:hidden}
.tree-guides{display:inline-flex;align-items:stretch;align-self:stretch;flex:none}
.tree-g{width:17px;position:relative;flex:none}
.tree-g::before{content:"";position:absolute;left:8px;top:0;bottom:0;width:1px;background:var(--line-soft)}
.tree-g.leaf::before{bottom:50%}
.tree-g.leaf::after{content:"";position:absolute;left:8px;top:50%;width:8px;height:1px;background:var(--line-soft)}
.tree-tog{width:20px;height:22px;border:none;background:transparent;display:inline-flex;align-items:center;justify-content:center;color:var(--mut);cursor:pointer;flex:none;border-radius:2px;margin-right:2px}
.tree-tog:hover{background:#e2dfd5;color:var(--ink)}
.tree-tog svg{transition:transform 140ms var(--ease)}
.tree-tog.open svg{transform:rotate(90deg);color:var(--ink)}
.tree-tog-sp{width:12px;flex:none}
.tree-ico{display:inline-flex;align-items:center;justify-content:center;flex:none;margin-right:6px;color:var(--mut)}
.tree-row.is-dir .tree-ico{color:var(--amber)}
.tree-row.sel .tree-ico{color:var(--cobalt)}
.tree-label{font-family:var(--mono);font-size:12.5px;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.tree-row.is-dir .tree-label{font-weight:700}
.tree-dir-cnt{font:11px var(--mono);color:var(--mut);margin-left:7px;flex:none}
.tree-mob-dirty{display:none}
.tree-sigs{display:flex;align-items:center;gap:4px;overflow:hidden;white-space:nowrap}
.tree-req-tag{font:11px var(--mono);color:var(--mut);padding:1px 4px;border:1px solid var(--line-soft);background:var(--bg);border-radius:2px}
.tree-vwrap{display:flex;align-items:center;justify-content:flex-end;gap:7px}
.tree-vtrack{width:46px;height:4px;background:#e1ded4;flex:none;overflow:hidden}
.tree-vtrack i{display:block;height:100%;background:var(--cobalt)}
.tree-vtrack.dirty i{background:var(--verm)}
.tree-vtrack.file i{background:#667584}
.tree-vkb{font:12px var(--mono);color:var(--ink-2);text-align:right;min-width:56px}
.tree-loc{font:11.5px var(--mono);color:var(--mut);text-align:right;white-space:nowrap}
.tree-more-row{display:flex;align-items:center;min-height:32px;padding:0 14px;border-bottom:1px solid var(--line-soft);background:var(--bg);font-size:12px;color:var(--mut)}
.tree-more-btn{border:1px solid var(--line);background:var(--sheet);color:var(--cobalt);font-size:12px;font-weight:600;padding:2px 9px;border-radius:2px;cursor:pointer;margin-left:4px}
.tree-more-btn:hover{border-color:var(--cobalt);background:var(--cobalt-bg)}
.tree-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;background:var(--tint);border-top:1px solid var(--line);font-size:12px;color:var(--mut);flex-wrap:wrap}
.tree-path-crumb{font:12px var(--mono);color:var(--ink);font-weight:600;word-break:break-all}

/* Hierarchical Node Tree Diagram Canvas */
.tree-canvas-wrap{position:relative;width:100%;height:560px;background:#faf9f4;overflow:hidden;user-select:none;cursor:grab;touch-action:none}
.tree-canvas-wrap.panning{cursor:grabbing}
.tree-svg{width:100%;height:100%;display:block}
.tnode{cursor:pointer}
.tnode:hover .tn-box{stroke:#1d5fa7;stroke-width:1.5}
.tnode-tog{cursor:pointer}
.tnode-tog:hover rect{fill:#1d5fa7;stroke:#1d5fa7}
.tnode-tog:hover text{fill:#fff}
.tnode-more{cursor:pointer}
.tnode-more:hover rect{fill:#e3eefb;stroke:#1d5fa7}
.tree-hud{position:absolute;right:12px;bottom:12px;display:inline-flex;align-items:center;gap:2px;background:rgba(252,251,248,.94);border:1px solid var(--line);padding:3px;border-radius:3px;box-shadow:0 2px 10px rgba(26,32,38,.08);z-index:8}
.tree-hud button{height:26px;min-width:26px;padding:0 7px;border:1px solid transparent;background:transparent;color:var(--ink);font:600 12px var(--sans);border-radius:2px;cursor:pointer}
.tree-hud button:hover{background:var(--tint);border-color:var(--line)}
.tree-hud .hud-pct{font:600 11.5px var(--mono);color:var(--mut);padding:0 5px;min-width:44px;text-align:center}
.tree-legend{position:absolute;left:12px;bottom:12px;display:inline-flex;align-items:center;gap:10px;background:rgba(252,251,248,.93);border:1px solid var(--line);padding:5px 10px;border-radius:3px;font-size:11.5px;color:var(--ink-2);z-index:8;flex-wrap:wrap;max-width:calc(100% - 210px)}
.tleg-it{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.tleg-box{width:11px;height:8px;border:1px solid #bdb9ad;background:#fcfbf8;border-radius:1.5px;flex:none}
.tleg-box.dir{border-color:#9e5a08;background:#faf4e8}
.tleg-box.dirty{border-color:#c83e2b;background:#fcefed}
.tleg-ln{width:14px;height:2px;background:#b9b5a9;flex:none}
.tleg-ln.dep{background:repeating-linear-gradient(to right,#1d5fa7 0,#1d5fa7 4px,transparent 4px,transparent 7px)}
.tree-tip{position:absolute;pointer-events:none;background:var(--ink);color:#fcfbf8;padding:8px 11px;border-radius:3px;font-size:12px;line-height:1.45;box-shadow:0 8px 24px rgba(26,32,38,.25);opacity:0;transform:translateY(3px);transition:opacity 120ms var(--ease),transform 120ms var(--ease);z-index:15;max-width:300px}
.tree-tip.show{opacity:1;transform:translateY(0)}
.tree-tip strong{display:block;font-size:12.5px;margin-bottom:2px}
.tree-tip .m{font:11.5px var(--mono);color:#c7d4e2}

/* Document Reader View */
.doc-banner{padding:10px 14px;background:var(--tint);border:1px solid var(--line);font-size:12.5px;color:var(--ink-2);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.doc-shell{display:grid;grid-template-columns:210px 1fr;border:1px solid var(--line);background:var(--sheet);min-height:540px}
.doc-nav{border-right:1px solid var(--line);background:var(--bg);padding:8px;display:flex;flex-direction:column;gap:2px}
.doc-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 10px;border:1px solid transparent;background:transparent;text-align:left;cursor:pointer;font-size:12.5px;color:var(--ink);border-radius:2px}
.doc-item:hover{background:#e7e5dc}
.doc-item.on{background:var(--sheet);border-color:var(--line);color:var(--cobalt);font-weight:700}
.doc-item .dm{font:11.5px var(--mono);color:var(--mut)}
.doc-body{padding:20px 26px;overflow-x:auto;min-width:0}
.doc-meta-hdr{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:16px;gap:10px;flex-wrap:wrap}
.doc-meta-hdr h2{font-size:16px;font-weight:700}
.doc-notice{padding:10px 13px;border:1px solid var(--amber-bd);background:var(--amber-bg);color:var(--amber);font-size:12.5px;margin-bottom:14px;line-height:1.55}
.doc-notice.guard{border-color:var(--verm-bd);background:var(--verm-bg);color:var(--verm)}
.md{max-width:72ch;color:var(--ink);font-size:14px;line-height:1.7}
.md h1,.md h2,.md h3,.md h4,.md h5,.md h6{color:var(--ink);line-height:1.35;margin:22px 0 8px;font-weight:700;letter-spacing:-.01em}
.md h1{font-size:19px;border-bottom:1px solid var(--line);padding-bottom:6px}
.md h2{font-size:16px}
.md h3{font-size:14.5px}
.md p{margin:0 0 11px;word-break:break-word}
.md ul,.md ol{margin:0 0 12px;padding-left:22px}
.md li{margin:4px 0}
.md pre{background:#f2f0e8;border:1px solid var(--line);padding:12px 14px;overflow:auto;margin:0 0 14px;font-size:12px;line-height:1.55}
.md code{font-family:var(--mono);font-size:12px;background:#efede4;padding:1px 4px;border-radius:2px;color:#1b4d85}
.md pre code{background:transparent;padding:0;color:var(--ink)}
.md table{border-collapse:collapse;margin:0 0 14px;display:block;overflow-x:auto;max-width:100%}
.md th,.md td{border:1px solid var(--line);padding:6px 10px;font-size:12.5px;text-align:left}
.md th{background:var(--tint);font-weight:700}

/* Right Detail Inspector */
.inspector{background:var(--sheet);border-left:1px solid var(--line);display:flex;flex-direction:column;overflow-y:auto;min-width:0}
.insp-head{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;align-items:flex-start;justify-content:space-between;gap:10px;background:var(--tint)}
.insp-head h2{font-size:15.5px;font-weight:700;word-break:break-word;line-height:1.35}
.insp-path{font:12px var(--mono);color:var(--mut);margin-top:3px;word-break:break-all}
.insp-close{display:none;border:1px solid var(--line);background:var(--sheet);width:36px;height:36px;border-radius:3px;cursor:pointer;place-items:center;flex:none;color:var(--ink)}
.insp-body{padding:15px 18px;display:flex;flex-direction:column;gap:14px}
.kv{display:grid;grid-template-columns:86px 1fr;gap:7px 10px;font-size:12.5px;padding-bottom:13px;border-bottom:1px solid var(--line)}
.kv dt{color:var(--mut);font-weight:500}
.kv dd{font-family:var(--sans);font-size:12.5px;color:var(--ink);word-break:break-word}
.insp-sec h3{font-size:12.5px;font-weight:700;color:var(--ink);margin-bottom:7px}
.insp-note{background:var(--bg);border:1px solid var(--line);padding:9px 11px;font-size:13px;line-height:1.55;color:var(--ink-2);word-break:break-word;white-space:pre-wrap}
.insp-warn{background:var(--amber-bg);border:1px solid var(--amber-bd);padding:9px 11px;font-size:12.5px;color:var(--amber);line-height:1.5}
.insp-links{display:flex;flex-direction:column;gap:5px}
.ilink{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 9px;background:var(--bg);border:1px solid var(--line);cursor:pointer;text-align:left;width:100%;font-size:12.5px;transition:border-color 120ms var(--ease)}
.ilink:hover{border-color:var(--cobalt);color:var(--cobalt)}
.cli-row{display:flex;align-items:center;justify-content:space-between;gap:8px;background:var(--bg);border:1px solid var(--line);padding:7px 9px;margin-bottom:6px}
.cli-row code{font:12px var(--mono);color:var(--ink);word-break:break-all;line-height:1.4}
.copy-btn{background:var(--cobalt);color:#fff;border:none;border-radius:2px;padding:5px 10px;font:600 12px var(--sans);cursor:pointer;flex:none;transition:background 130ms var(--ease)}
.copy-btn:hover{background:var(--cobalt-hi)}

/* Empty State */
.empty-box{padding:26px 18px;text-align:center;color:var(--mut);font-size:13px;display:flex;flex-direction:column;align-items:center;gap:10px}

/* Toast */
.toast{position:fixed;bottom:18px;right:18px;background:var(--ink);color:#fcfbf8;padding:9px 14px;border-radius:3px;font-size:12.5px;font-weight:500;box-shadow:0 8px 24px rgba(26,32,38,.25);opacity:0;transform:translateY(8px);pointer-events:none;transition:opacity 160ms var(--ease),transform 160ms var(--ease);z-index:60}
.toast.show{opacity:1;transform:translateY(0)}

/* Backdrop */
.drawer-bg{display:none;position:fixed;inset:0;background:rgba(26,32,38,.28);z-index:29}
.drawer-bg.show{display:block}

/* Responsive Breakpoints */
@media (max-width:1240px){
  .topbar{grid-template-columns:204px 1fr auto}
  .workspace{grid-template-columns:204px 1fr}
  .tb-right{border-left:none}
  .seal-ts{display:none}
  .insp-toggle-btn{display:inline-flex}
  .inspector{position:fixed;top:52px;right:0;bottom:0;width:360px;max-width:92vw;z-index:30;transform:translateX(100%);transition:transform 200ms var(--ease);box-shadow:-12px 0 36px rgba(26,32,38,.16)}
  .inspector.open{transform:translateX(0)}
  .insp-close{display:grid}
}
@media (max-width:860px){
  .app{grid-template-rows:auto auto 1fr;grid-template-columns:minmax(0,1fr)}
  .topbar{grid-template-columns:minmax(0,1fr) auto;padding:7px 12px;gap:6px;height:auto;width:100%;min-width:0}
  .tb-brand{background:transparent;border-right:none;padding:0;height:auto;min-width:0}
  .tb-mid{grid-column:1 / -1;padding:0;flex-wrap:wrap;min-width:0}
  .tb-coord{display:none}
  .search-wrap{width:100%;max-width:100%}
  .search-in{height:30px}
  .tb-right{padding:0;height:auto;grid-column:1 / -1;justify-content:space-between;min-width:0}
  .workspace{grid-template-columns:minmax(0,1fr);min-width:0}
  .rail{display:none}
  .mob-bar{display:flex;width:100%;min-width:0;overflow:hidden}
  .main{padding:10px 10px 24px;gap:10px;width:100%;min-width:0}
  .ribbon-box{padding:9px 10px 8px;min-width:0;max-width:100%}
  .ribbon-top{margin-bottom:6px;gap:6px}
  .ribbon-legend{gap:4px}
  .leg-btn{padding:2px 6px;font-size:11px}
  .ribbon-svg{height:104px;max-width:100%}
  .rulebar{grid-template-columns:repeat(3,minmax(0,1fr));width:100%;min-width:0}
  .rcell{padding:6px 7px;border-bottom:1px solid var(--line)}
  .rcell:nth-child(3n){border-right:none}
  .rcell:nth-child(4),.rcell:nth-child(5){border-bottom:none}
  .rcell:nth-child(5){grid-column:span 2;border-right:none}
  .rcell .rk{font-size:10.5px}
  .rcell .rv,.rcell .rv .mono{font-size:12.5px}
  .rcell .rs{font-size:10px}
  .tbl-scroll{width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
  .drift-strip{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dcell{border-bottom:1px solid var(--line)}
  .dcell:nth-child(2n){border-right:none}
  .two-col{grid-template-columns:minmax(0,1fr)}
  .doc-shell{grid-template-columns:minmax(0,1fr)}
  .doc-nav{border-right:none;border-bottom:1px solid var(--line);flex-direction:row;overflow-x:auto}
  .doc-item{flex:none}
  .doc-body{padding:14px 14px}
  .vol-stage{height:380px}
  .tree-col-hdr,.tree-row{grid-template-columns:minmax(0,1fr) 72px;padding:0 10px;gap:6px}
  .tree-col-hdr .tc-sigs,.tree-col-hdr .tc-loc,.tree-sigs,.tree-loc,.tree-vtrack{display:none}
  .tree-vkb{min-width:0;font-size:11.5px}
  .tree-g{width:13px}
  .tree-g::before{left:6px}
  .tree-g.leaf::after{left:6px;width:6px}
  .tree-dir-cnt{display:none}
  .tree-mob-dirty{display:inline-flex;margin-left:5px}
  .tree-canvas-wrap{height:430px}
  .tree-legend{display:none}
  .inspector{top:0;width:100%;max-width:100%}
}
@media (prefers-reduced-motion:reduce){
  *{transition:none!important;animation:none!important}
}
a[data-route]{color:inherit;text-decoration:none}
a[data-route]:hover,a[data-route]:focus-visible{text-decoration:underline}
#source-search{width:100%;border:1px solid var(--line);padding:.55rem;background:var(--paper);color:inherit;font:inherit}
body.reading-docs #inspector,body.reading-docs #openInspBtn{display:none}
@media(min-width:1241px){body.reading-docs .workspace{grid-template-columns:224px minmax(0,1fr)}}
.doc-body,.two-col>.sheet,.grp-block,.sheet{min-width:0}
.doc-body .md{overflow-x:auto}
@media(min-width:861px){
  .two-col{grid-template-columns:repeat(2,minmax(0,1fr))}
  .grp-block table,.sheet table.wt-table,.sheet table.bug-table{table-layout:fixed}
  .grp-block td,.sheet .wt-table td,.sheet .bug-table td{overflow-wrap:anywhere}
  .grp-block th:nth-last-child(3),.wt-table th:nth-last-child(3){width:18%}
  .grp-block th:nth-last-child(2),.wt-table th:nth-last-child(2){width:11%}
  .grp-block th:last-child,.wt-table th:last-child{width:98px}
  .wt-name,.wt-sub{max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis}
  .bug-table th:first-child{width:21%}.bug-table th:nth-child(n+3){width:55px}
  .bug-table th,.bug-table td{padding-inline:6px}
  .tree-row,.tree-col-hdr{box-sizing:border-box;width:100%;min-width:0;grid-template-columns:minmax(0,1fr) minmax(90px,22%) minmax(74px,15%) 68px}
}
</style>
</head>
<body>
<div class="app">
  <!-- Top 3-Zone Swiss Bar -->
  <header class="topbar">
    <div class="tb-brand">
      <div class="brand-lockup">
        <span class="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
            <rect x="1.5" y="1.5" width="13" height="13"/>
            <line x1="1.5" y1="6" x2="14.5" y2="6"/>
            <line x1="6" y1="6" x2="6" y2="14.5"/>
          </svg>
        </span>
        <h1><a href="#overview" data-route="overview" id="projTitle">leerness</a></h1>
      </div>
      <span class="tb-ver" id="projVer"></span>
    </div>

    <div class="tb-mid">
      <div class="tb-coord" id="topCoord"></div>
      <div class="search-wrap">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><line x1="10.5" y1="10.5" x2="14" y2="14"/></svg>
        <input id="globalSearch" class="search-in" type="search" placeholder="워크트리 · 브랜치 · 폴더 · 파일 · 태스크 검색…" autocomplete="off" aria-label="전역 검색">
        <span class="search-kbd" aria-hidden="true">/</span>
      </div>
    </div>

    <div class="tb-right">
      <span class="seal" title="정적 단일 파일 스냅샷 · 시크릿 마스킹 활성"><span class="seal-dot"></span><span>정적 스냅샷 · 가드 ON</span></span>
      <span class="seal-ts mono" id="snapDate"></span>
      <button type="button" class="insp-toggle-btn" id="openInspBtn">상세 패널</button>
    </div>
  </header>

  <!-- Mobile View & Origin Group Bar -->
  <div class="mob-bar">
    <div class="mob-tabs" id="mobTabs" role="tablist" aria-label="보기 전환"></div>
    <div class="mob-subbar">
      <select class="mob-grp-sel" id="mobGrpSel" aria-label="워크트리 출처 그룹 필터"></select>
      <span class="mob-budget" id="mobBudget"></span>
    </div>
  </div>

  <div class="workspace">
    <!-- Left Stone Rail -->
    <aside class="rail" aria-label="주 탐색 및 워크트리 출처">
      <nav class="nav-list" id="sideNav" role="tablist" aria-label="주 메뉴"></nav>

      <div class="rail-sec">
        <div class="rail-h"><span>워크트리 출처 그룹</span><span class="mono" id="railWtTotal"></span></div>
        <div id="railGroups"></div>
      </div>

      <div class="rail-budget">
        <div class="b-line"><a href="#documents" data-route="documents">문서·설정</a><span class="mono" id="railDocCap"></span></div>
        <div class="b-track"><i id="railDocBar" style="width:0%"></i></div>
        <div class="rail-meta">읽기 전용 · 오프라인 단일 파일<br>갱신: <code>leerness graph --html</code></div>
      </div>
    </aside>

    <!-- Center Survey Sheet -->
    <main class="main" id="mainArea">
      <section class="view-pane on" id="view-overview"></section>
      <section class="view-pane" id="view-worktrees"></section>
      <section class="view-pane" id="view-volume"></section>
      <section class="view-pane" id="view-tree"></section>
      <section class="view-pane" id="view-roadmap" data-v="roadmap"></section>
      <section class="view-pane" id="view-memory"></section>
      <section class="view-pane" id="view-ops" data-v="tech"></section>
      <section class="view-pane" id="view-docs" data-v="docs"></section>
    </main>

    <!-- Right Context Inspector -->
    <div class="drawer-bg" id="drawerBg"></div>
    <aside class="inspector" id="inspector" aria-label="선택 항목 상세 정보">
      <div class="insp-head">
        <div style="min-width:0">
          <h2 id="inspTitle">항목을 선택하세요</h2>
          <div class="insp-path" id="inspSub">워크트리, 브랜치, 폴더·파일 또는 태스크를 클릭하면 상세와 CLI 명령이 표시됩니다.</div>
        </div>
        <button type="button" class="insp-close" id="inspCloseBtn" aria-label="상세 패널 닫기">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/></svg>
        </button>
      </div>
      <div class="insp-body" id="inspBody"></div>
    </aside>
  </div>
</div>

<div class="toast" id="toast" role="status" aria-live="polite"></div>

<script>
var DATA = /*__DATA__*/null;
function mdEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
// URL 허용: http(s) · mailto · 페이지앵커 · 상대경로. 그 외 **스킴이 붙은 것은 전부 거부**(javascript:, data:, vbscript: …).
//   브라우저 URL 파서는 탭/개행/CR 을 **제거한 뒤** 스킴을 읽는다 — 실측으로 확인했다(java + 탭 + script:
//   를 href 에 넣으면 protocol 이 javascript: 로 나온다). 지금은 링크 토크나이저가 공백류를 배제해 그런
//   입력이 애초에 링크가 되지 않지만 그건 **우연한 안전**이다. 토크나이저를 나중에 넓히면 되살아난다.
//   (이 주석에 백틱을 쓰면 String.raw 템플릿이 거기서 끊긴다 — 바로 위에 적어 놓고 한 번 어겼다.)
//   판정 전에 브라우저와 같은 문자를 제거해, 우리가 보는 것과 브라우저가 보는 것을 일치시킨다.
//   탭·개행뿐 아니라 **C0 제어문자와 DEL 전부**를 제거한다 — 검수 실측에서 \x03·\x01·\x00·\x1F·\x7F 를
//   앞이나 중간에 끼우면 스킴 판정을 빠져나갔다. 브라우저는 그런 문자를 URL 에서 무시하거나 제거한다.
function mdUrl(u){var t=String(u||'').replace(/[\x00-\x1F\x7F]/g,'').trim();
  //   브라우저는 역슬래시를 슬래시처럼 읽는다 — 역슬래시 2개로 시작하는 값은 프로토콜 상대 URL 로 해석된다
  //   (검수 실측: file://host/share, HTTPS 페이지에서는 https://host/share). 종전엔 슬래시 2개만 막았다.
  if(/^[\\/]{2}/.test(t))return null;
  if(/^(https?:\/\/|mailto:|#)/i.test(t))return t;
  if(/^[a-z][a-z0-9+.\-]*:/i.test(t))return null;
  return t;}
function mdInline(s){
  // 코드스팬을 **먼저** 뽑아 자리표시자로 치환한다 — 안쪽의 * 나 [](…) 가 강조/링크로 해석되면 안 된다.
  //   자리표시자는 U+0001 로 감싼다(이스케이프된 본문에 절대 나타나지 않는 문자). 감싸는 문자를 빠뜨리면
  //   복원 정규식이 본문의 **모든 숫자**를 삼킨다 — 초안에서 실제로 그랬다.
  //   문서에 U+0001 이 실제로 들어 있으면 자리표시자와 충돌한다 — 먼저 지운다(표시용 텍스트라 무해).
  var out=mdEsc(s).replace(/[\x01\x02]/g,''),codes=[],links=[];
  out=out.replace(/\x60([^\x60]+)\x60/g,function(m,c){codes.push(c);return '\x01'+(codes.length-1)+'\x01';});
  //   수량자를 **유계**로 둔다. 종전 [^\]]* 는 닫히지 않은 대괄호마다 남은 문자열 전체를 다시 훑어 O(n²) 였다
  //   (실측: 64KB 입력 1,825ms · 최악 2,730ms — 그만큼 브라우저 메인 스레드가 멈춘다).
  //   상한을 넘는 링크는 링크가 되지 않고 글자로 남는다(계약상 안전한 쪽으로 실패한다).
  //   URL 상한은 **이스케이프 후** 길이에 걸린다 — 원문 796자짜리 정상 쿼리 URL 이 & → &amp; 팽창으로
  //   1,192자가 되어 거부됐다(검수 실측). 실측 비교로 라벨 300 / URL 4000 을 골랐다:
  //   최악 115ms(무계는 1,747ms)이고 그 URL 은 링크된다.
  out=out.replace(/\[([^\]\n]{0,300})\]\(([^)\s]{1,4000})\)/g,function(m,t,u){var v=mdUrl(u);
    if(v===null)return m;
    //   완성된 <a> 도 자리표시자로 빼 둔다 — 뒤따르는 강조 정규식이 href 안까지 다시 해석해
    //   href="https://a/<b>b</b>/c" 처럼 URL 을 훼손했다(검수 실측).
    links.push('<a href="'+v+'" target="_blank" rel="noopener noreferrer">'+t+'</a>');
    return '\x02'+(links.length-1)+'\x02';});
  out=out.replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>');
  out=out.replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<i>$2</i>');
  out=out.replace(/\x02(\d+)\x02/g,function(m,i){return links[i];});
  out=out.replace(/\x01(\d+)\x01/g,function(m,i){return '<code>'+codes[i]+'</code>';});
  return out;}
function mdRender(src){
  var ls=String(src||'').split(/\r?\n/),h='',i=0,list=null,olNext=0;
  function endList(){if(list){h+='</'+list+'>';list=null;}}
  function cells(r){return r.replace(/^\s*\|/,'').replace(/\|\s*$/,'').split('|').map(function(c){return c.trim();});}
  while(i<ls.length){
    var l=ls[i];
    if(/^\s*\x60{3,}/.test(l)){                       // 코드펜스 — 안쪽은 어떤 규칙도 적용하지 않는다
      endList();var buf=[];i++;
      while(i<ls.length&&!/^\s*\x60{3,}\s*$/.test(ls[i])){buf.push(ls[i]);i++;}
      i++;h+='<pre><code>'+mdEsc(buf.join('\n'))+'</code></pre>';continue;}
    var hd=l.match(/^(#{1,6})\s+(.*)$/);
    if(hd){endList();var n=hd[1].length;h+='<h'+n+'>'+mdInline(hd[2])+'</h'+n+'>';i++;continue;}
    if(l.indexOf('|')>=0&&i+1<ls.length&&ls[i+1].indexOf('|')>=0&&/^[\s:|\-]*-[\s:|\-]*$/.test(ls[i+1])){
      endList();
      //   구분행의 콜론을 문법으로는 받으면서 정렬을 버리면 사용자가 지정한 의미가 조용히 사라진다(검수 실측).
      //   받은 이상 반영한다 — 왼쪽/가운데/오른쪽. (이 템플릿 안 주석에는 백틱을 쓸 수 없다.)
      var al=cells(ls[i+1]).map(function(c){
        var lft=c.charAt(0)===':',rgt=c.charAt(c.length-1)===':';
        return lft&&rgt?' style="text-align:center"':(rgt?' style="text-align:right"':(lft?' style="text-align:left"':''));});
      var A=function(k){return al[k]||'';};
      h+='<table><thead><tr>'+cells(l).map(function(c,k){return '<th'+A(k)+'>'+mdInline(c)+'</th>';}).join('')+'</tr></thead><tbody>';
      i+=2;
      while(i<ls.length&&ls[i].indexOf('|')>=0&&ls[i].trim()!==''){
        h+='<tr>'+cells(ls[i]).map(function(c,k){return '<td'+A(k)+'>'+mdInline(c)+'</td>';}).join('')+'</tr>';i++;}
      h+='</tbody></table>';continue;}
    var ul=l.match(/^\s*[-*+]\s+(.*)$/),ol=l.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if(ul||ol){var want=ul?'ul':'ol';
      //   원문 번호를 지키지 않으면 "2. two" 가 브라우저에서 "1. two" 로, 1·3 이 1·2 로 표시된다
      //   — 문서의 의미가 조용히 바뀐다(검수 실측). 시작값은 ol start, 건너뛴 번호는 li value 로 보존한다.
      if(list!==want){endList();h+=want==='ol'?('<ol start="'+ol[1]+'">'):'<ul>';list=want;olNext=ol?parseInt(ol[1],10):0;}
      if(ul){h+='<li>'+mdInline(ul[1])+'</li>';}
      else{var num=parseInt(ol[1],10);h+=(num===olNext?'<li>':'<li value="'+num+'">')+mdInline(ol[2])+'</li>';olNext=num+1;}
      i++;continue;}
    if(!l.trim()){endList();i++;continue;}
    endList();h+='<p>'+mdInline(l)+'</p>';i++;}
  endList();return h;}
(function(){
  'use strict';

  function esc(s){
    return String(s == null ? '' : s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function kb(n){ return Math.round((n || 0) / 1024) + ' KB'; }

  var toastTimer = null;
  function showToast(msg){
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ el.classList.remove('show'); }, 1800);
  }
  function copyText(txt){
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(function(){ showToast('명령어가 복사되었습니다'); }, function(){ fallbackCopy(txt); });
    } else {
      fallbackCopy(txt);
    }
  }
  function fallbackCopy(txt){
    try{
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); var copied = document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(copied ? '명령어가 복사되었습니다' : '복사 권한이 필요합니다');
    }catch(e){ showToast('복사 권한이 필요합니다'); }
  }

  var ICONS = {
    overview: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="1.5" width="13" height="5"/><rect x="1.5" y="9" width="5.5" height="5.5"/><rect x="9" y="9" width="5.5" height="5.5"/></svg>',
    worktrees: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="4" cy="3.5" r="2"/><circle cx="4" cy="12.5" r="2"/><circle cx="12" cy="8" r="2"/><line x1="4" y1="5.5" x2="4" y2="10.5"/><path d="M4 5.5 C4 8, 7 8, 10 8"/></svg>',
    roadmap: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="2" y1="4" x2="10" y2="4"/><line x1="5" y1="8" x2="14" y2="8"/><line x1="2" y1="12" x2="8" y2="12"/></svg>',
    memory: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="2" width="11" height="12"/><line x1="5.5" y1="5.5" x2="10.5" y2="5.5"/><line x1="5.5" y1="8.5" x2="10.5" y2="8.5"/><line x1="5.5" y1="11.5" x2="8.5" y2="11.5"/></svg>',
    ops: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2 L13.5 4.2 V8.3 C13.5 11.4 11.1 13.4 8 14.5 C4.9 13.4 2.5 11.4 2.5 8.3 V4.2 Z"/><polyline points="5.6 8.2 7.3 9.9 10.6 6.4"/></svg>',
    volume: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="1.5" width="13" height="13"/><line x1="8" y1="1.5" x2="8" y2="14.5"/><line x1="8" y1="8.5" x2="14.5" y2="8.5"/><line x1="1.5" y1="10" x2="8" y2="10"/></svg>',
    tree: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="1.5" width="4.5" height="3.5"/><path d="M3.75 5 V12.5 H7.5 M3.75 8.5 H7.5"/><rect x="7.5" y="6.8" width="7" height="3.4"/><rect x="7.5" y="11" width="7" height="3.4"/></svg>',
    folder: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M1.5 3.5 H6 L7.5 5 H14.5 V13 H1.5 Z"/></svg>',
    folderOpen: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M1.5 3.5 H6 L7.5 5 H13.5 V7 M1.5 3.5 V13 H13 L14.8 7 H3.3 L1.5 13"/></svg>',
    fileCode: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M3 1.5 H9.8 L13 4.7 V14.5 H3 Z"/><polyline points="6.2 8.2 4.8 9.6 6.2 11"/><polyline points="9.8 8.2 11.2 9.6 9.8 11"/></svg>',
    fileDoc: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M3 1.5 H9.8 L13 4.7 V14.5 H3 Z"/><line x1="5.5" y1="8" x2="10.5" y2="8"/><line x1="5.5" y1="10.8" x2="9" y2="10.8"/></svg>',
    fileCfg: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><path d="M3 1.5 H9.8 L13 4.7 V14.5 H3 Z"/><circle cx="8" cy="9.5" r="2"/></svg>',
    docs: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 1.5 H9.8 L13 4.7 V14.5 H3 Z"/><polyline points="9.5 1.5 9.5 5 13 5"/></svg>',
    lock: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="7" width="10" height="7"/><path d="M5.5 7 V5 a2.5 2.5 0 0 1 5 0 V7"/></svg>',
    chev: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="6 3.5 10.5 8 6 12.5"/></svg>'
  };

  var state = {
    view: 'overview',
    query: '',
    wtGroup: 'all',
    triageFilter: 'priority',
    triageExpanded: false,
    wtSub: 'worktrees',
    wtSort: 'priority',
    wtExpandedGroups: { 'lw/active': true, 'primary/.claude': true },
    branchPrefix: 'all',
    taskLimit: 120,
    docQuery: '',
    taskStatus: 'all',
    showDoneMilestones: false,
    memSub: 'decisions',
    docIndex: 0,
    ribbonFilter: 'all',
    volMetric: 'bytes',
    volSort: 'bytes',
    volPath: ['d:.'],
    volSelectedId: null,
    volHoverId: null,
    volLayers: { require: true, ontology: true, worktree: true },
    treeView: 'node',
    treeMode: 'literal',
    treeFilter: 'all',
    treeSort: 'dirs-name',
    treeNodeShowDeps: true,
    treeExpanded: { 'fs:.': true, 'd:.': true },
    treeLimits: {},
    treeNodeLimits: { 'fs:.': 7 },
    treeCam: { x: 24, y: 20, s: 1, dirty: true },
    treeSelectedId: null,
    selectedKey: null,
    selectedItem: null
  };

  var BASE_BR = (DATA && DATA.baseBranch) || 'main';
  var NODES = (DATA && DATA.nodes) || [];
  var WTS = (DATA && DATA.worktrees) || [];
  var BRS = (DATA && DATA.branches) || [];
  var RD = (DATA && DATA.roadmap) || { milestones: [], tasks: [], skills: [], rules: [] };
  var DECISIONS = (DATA && DATA.decisions) || NODES.filter(function(n){ return n.type === 'decision'; });
  var LESSONS = (DATA && DATA.lessons) || NODES.filter(function(n){ return n.type === 'lesson'; });
  var RULES = (DATA && DATA.rules) || NODES.filter(function(n){ return n.type === 'rule'; });
  var SKILLS = (DATA && DATA.skills) || NODES.filter(function(n){ return n.type === 'skill'; });
  var OPS = (DATA && DATA.ops) || {};
  var TECH = (DATA && DATA.tech) || { current: { languages: [], services: [] }, history: [] };
  var DOCS = (DATA && DATA.docs) || { files: [] };
  var VOL = (DATA && DATA.volumeTree) || { root: { id: 'd:.', name: 'project', kind: 'dir', bytes: 0, files: 0, lines: 0, children: [] }, relations: [], wtTouchedFiles: {} };

  // Index every node in volume tree for O(1) lookup and ancestor paths
  var volById = Object.create(null);
  var volParent = Object.create(null);
  function indexVol(node, parentId){
    for (const key of ${JSON.stringify(VOLUME_LIST_FIELDS)}) {
      if (!node[key]) node[key] = [];
    }
    volById[node.id] = node;
    if(parentId) volParent[node.id] = parentId;
    (node.children || []).forEach(function(ch){ indexVol(ch, node.id); });
  }
  if(VOL.root) indexVol(VOL.root, null);
  function volAncestors(id){
    var chain = [];
    var cur = id;
    while(cur && volById[cur]){ chain.unshift(cur); cur = volParent[cur]; }
    return chain.length ? chain : ['d:.'];
  }

  // Build literal filesystem directory hierarchy dynamically from leaf file nodes (0 payload duplication!)
  var fsById = Object.create(null);
  var fsParent = Object.create(null);
  var FS_STATS = { totalDirs: 0, totalFiles: 0, maxDepth: 1, totalReqEdges: 0, ontFiles: 0, wtFiles: 0, dirtyFiles: 0 };
  var FS_ROOT = (function buildLiteralTree(){
    var allFiles = [];
    function collectFiles(n){
      if(!n) return;
      if(n.kind === 'file'){ allFiles.push(n); return; }
      (n.children || []).forEach(collectFiles);
    }
    collectFiles(VOL.root);

    var root = { id: 'fs:.', rel: '.', name: (VOL.root && VOL.root.name) || (DATA && DATA.project) || 'project', kind: 'dir', isLiteral: true, children: [], _dirs: Object.create(null) };
    allFiles.forEach(function(f){
      FS_STATS.totalFiles++;
      FS_STATS.totalReqEdges += (f.reqs ? f.reqs.length : 0);
      if((f.tasks && f.tasks.length) || (f.decisions && f.decisions.length) || (f.lessons && f.lessons.length) || (f.bugfix && f.bugfix.length)) FS_STATS.ontFiles++;
      if(f.worktrees && f.worktrees.length) FS_STATS.wtFiles++;
      if(f.dirtyFileCount > 0) FS_STATS.dirtyFiles++;

      var segs = String(f.rel || f.name).split('/');
      if(segs.length > FS_STATS.maxDepth) FS_STATS.maxDepth = segs.length;
      var cur = root;
      var acc = '';
      for(var i = 0; i < segs.length - 1; i++){
        var seg = segs[i];
        acc = acc ? (acc + '/' + seg) : seg;
        if(!cur._dirs[seg]){
          var dn = { id: 'fs:' + acc, rel: acc, name: seg + '/', kind: 'dir', isLiteral: true, children: [], _dirs: Object.create(null) };
          cur._dirs[seg] = dn;
          cur.children.push(dn);
          FS_STATS.totalDirs++;
        }
        cur = cur._dirs[seg];
      }
      cur.children.push(f);
    });

    function rollupFs(node, pid){
      fsById[node.id] = node;
      if(pid) fsParent[node.id] = pid;
      if(node.kind === 'file') return node;
      var bytes = 0, lines = 0, files = 0, dirCount = 0, dirtyFileCount = 0;
      var tSet = {}, dSet = {}, lSet = {}, bSet = {}, wtMap = {}, reqSet = {}, usedSet = Object.create(null);
      (node.children || []).forEach(function(ch){
        rollupFs(ch, node.id);
        if(ch.kind === 'dir') dirCount += 1 + (ch.dirCount || 0);
        bytes += ch.bytes || 0;
        lines += ch.lines || 0;
        files += ch.files || 1;
        dirtyFileCount += ch.dirtyFileCount || 0;
        (ch.tasks || []).forEach(function(x){ tSet[x] = true; });
        (ch.decisions || []).forEach(function(x){ dSet[x] = true; });
        (ch.lessons || []).forEach(function(x){ lSet[x] = true; });
        (ch.bugfix || []).forEach(function(x){ bSet[x] = true; });
        (ch.reqs || []).forEach(function(x){ reqSet[x] = true; });
        (ch.usedBy || []).forEach(function(x){ usedSet[x] = true; });
        (ch.worktrees || []).forEach(function(w){ if(!wtMap[w.id] || !wtMap[w.id].dirty) wtMap[w.id] = w; });
      });
      node.bytes = bytes;
      node.lines = lines;
      node.files = files;
      node.dirCount = dirCount;
      node.dirtyFileCount = dirtyFileCount;
      node.tasks = Object.keys(tSet);
      node.decisions = Object.keys(dSet);
      node.lessons = Object.keys(lSet);
      node.bugfix = Object.keys(bSet);
      node.reqs = Object.keys(reqSet);
      node.usedBy = Object.keys(usedSet);
      node.worktrees = Object.keys(wtMap).map(function(k){ return wtMap[k]; });
      node.dirtyWorktreeCount = node.worktrees.filter(function(w){ return w.dirty; }).length;
      node.ontCount = node.tasks.length + node.decisions.length + node.lessons.length + node.bugfix.length;
      delete node._dirs;
      return node;
    }
    return rollupFs(root, null);
  })();

  function fsAncestors(id){
    var chain = [];
    var cur = id;
    while(cur && fsById[cur]){ chain.unshift(cur); cur = fsParent[cur]; }
    return chain.length ? chain : ['fs:.'];
  }
  function findAnyTreeNode(id){
    return fsById[id] || volById[id] || null;
  }
  function resetDefaultTreeExpansion(){
    var exp = { 'fs:.': true, 'd:.': true };
    var lim = Object.create(null);
    var nlim = { 'fs:.': 7 };
    var topDirs = (FS_ROOT.children || []).filter(function(c){ return c.kind === 'dir'; });
    var picked = topDirs.slice().sort(function(a, b){
      var sa = (a.dirtyFileCount > 0 ? 500 : 0) + (/^(src|lib|app|bin|packages|\.github|\.leerness)\/?$/.test(a.name) ? 200 : 0) + Math.min(100, a.files || 0);
      var sb = (b.dirtyFileCount > 0 ? 500 : 0) + (/^(src|lib|app|bin|packages|\.github|\.leerness)\/?$/.test(b.name) ? 200 : 0) + Math.min(100, b.files || 0);
      return sb - sa;
    }).slice(0, 4);
    picked.forEach(function(d){
      exp[d.id] = true;
      nlim[d.id] = d.files > 50 ? 3 : 4;
      lim[d.id] = 14;
      var wf = (d.children || []).find(function(c){ return c.kind === 'dir' && (c.name === 'workflows/' || c.dirtyFileCount > 0); });
      if(wf) exp[wf.id] = true;
    });
    ((VOL.root && VOL.root.children) || []).slice(0, 4).forEach(function(d){
      if(d.kind === 'dir'){ exp[d.id] = true; nlim[d.id] = 4; }
    });
    state.treeExpanded = exp;
    state.treeLimits = lim;
    state.treeNodeLimits = nlim;
  }
  resetDefaultTreeExpansion();

  function wtPriority(w){
    var s = 0;
    if(w.dirty > 0) s += 1000 + w.dirty * 20;
    if(w.isPrimary) s += 420;
    if(w.ageDays <= 3) s += 300 - w.ageDays * 20;
    else if(w.ageDays <= 7) s += 180 - w.ageDays * 10;
    if(w.group === 'lw/active') s += 90;
    if(w.detached && w.dirty > 0) s += 120;
    if(w.prunable) s += 80;
    return s;
  }
  WTS.forEach(function(w){ w._prio = wtPriority(w); });

  var KNOWN_GROUPS = {
    'lw/active': 'lw/ 활성 개발',
    'primary/.claude': 'primary · .claude',
    'linked/active': '연결 워크트리',
    'codex/release': 'codex/release',
    'codex/stabilize': 'codex/stabilize',
    'codex/acceptance': 'codex/acceptance',
    'codex/other': 'codex/아카이브'
  };
  var groupCounts = Object.create(null);
  WTS.forEach(function(w){ var g = w.group || 'linked/active'; groupCounts[g] = (groupCounts[g] || 0) + 1; });
  var GROUP_META = ['lw/active', 'primary/.claude', 'linked/active', 'codex/release', 'codex/stabilize', 'codex/acceptance', 'codex/other']
    .filter(function(id){ return groupCounts[id]; })
    .map(function(id){ return { id: id, label: KNOWN_GROUPS[id] || id }; });
  Object.keys(groupCounts).forEach(function(id){
    if(!KNOWN_GROUPS[id]) GROUP_META.push({ id: id, label: id });
  });

  var dirtyWts = WTS.filter(function(w){ return w.dirty > 0; });
  var detachedWts = WTS.filter(function(w){ return w.detached; });
  var recentWts = WTS.filter(function(w){ return w.ageDays <= 7; });
  var dupHeadWts = WTS.filter(function(w){ return w.sharedHeadCount > 1; });
  var tasksByStatus = Object.create(null);
  (RD.tasks || []).forEach(function(t){ var st = t.status || 'requested'; tasksByStatus[st] = (tasksByStatus[st] || 0) + 1; });
  var togglesObj = (DATA && DATA.toggles) || {};
  var toggleReg = (DATA && DATA.toggleRegistry) || {};
  var toggleKeys = Object.keys(toggleReg).length ? Object.keys(toggleReg) : Object.keys(togglesObj);
  var togglesOn = toggleKeys.filter(function(k){ return togglesObj[k] !== undefined ? (togglesObj[k] === true) : !(toggleReg[k] && toggleReg[k].defaultOff); }).length;
  var driftLevel = OPS.driftLevel || 'healthy';
  var driftScore = driftLevel === 'unknown' ? '—' : OPS.driftScore;
  var driftKo = driftLevel === 'unknown' ? '미조회' : driftLevel === 'critical' ? '위험' : (driftLevel === 'attention' ? '주의' : '정상');

  document.getElementById('projTitle').textContent = 'leerness';
  document.getElementById('projVer').textContent = 'v' + DATA.generatorVersion;
  document.getElementById('projVer').title = DATA.version ? '프로젝트 하네스 v' + DATA.version : '';
  document.getElementById('snapDate').textContent = String((DATA && DATA.generatedAt) || '').slice(0, 10);
  var volTotalFiles = (VOL.root && VOL.root.files) || 0;
  var volTotalMb = ((VOL.root && VOL.root.bytes) ? ((VOL.root.bytes / (1024 * 1024)).toFixed(1) + ' MB') : '0 MB');
  document.getElementById('topCoord').innerHTML =
    '<strong>' + esc(DATA.project || 'leerness') + '</strong>' +
    '<span class="tb-sep">/</span><span>워크트리 <span class="mono">' + WTS.length + '</span></span>' +
    '<span class="tb-sep">·</span><span>브랜치 <span class="mono">' + BRS.length + '</span></span>' +
    '<span class="tb-sep">·</span><span>파일 <span class="mono">' + volTotalFiles.toLocaleString() + (VOL.truncatedScan ? '+' : '') + ' · ' + volTotalMb + '</span></span>' +
    '<span class="tb-sep">·</span><span>태스크 <span class="mono">' + (RD.tasks || []).length + '</span></span>';

  document.getElementById('railWtTotal').textContent = WTS.length;
  var guardedDocs = (DOCS.files || []).filter(function(f){ return f.guarded; }).length;
  var docSpent = DOCS.spent || 0;
  var docCap = DOCS.totalCap || 524288;
  var docCapText = Math.round(docSpent / 1024) + ' / ' + Math.round(docCap / 1024) + ' KB';
  document.getElementById('railDocCap').textContent = docCapText;
  document.getElementById('railDocBar').style.width = Math.min(100, Math.round(docSpent / docCap * 100)) + '%';
  document.getElementById('mobBudget').innerHTML = '문서 <span class="mono">' + docCapText + '</span>';

  var VIEWS = [
    { id: 'overview', label: '전체 개요', count: WTS.length, icon: ICONS.overview },
    { id: 'worktrees', label: '워크트리 · 브랜치', count: WTS.length + '/' + BRS.length, icon: ICONS.worktrees },
    { id: 'volume', label: '폴더 부피트리', count: volTotalFiles, icon: ICONS.volume },
    { id: 'tree', label: '폴더 · 파일 계층', count: FS_STATS.totalDirs + '/' + FS_STATS.totalFiles, icon: ICONS.tree },
    { id: 'roadmap', label: '로드맵 · 태스크', count: (RD.tasks || []).length, icon: ICONS.roadmap },
    { id: 'memory', label: '기억 · 규칙 · 스킬', count: DECISIONS.length + LESSONS.length + RULES.length + SKILLS.length, icon: ICONS.memory },
    { id: 'ops', label: '운영 · 게이트 · 기술', count: toggleKeys.length, icon: ICONS.ops },
    { id: 'docs', label: '문서 리더', count: (DOCS.files || []).length, icon: ICONS.docs }
  ];

  function renderNav(){
    var nav = document.getElementById('sideNav');
    nav.innerHTML = VIEWS.map(function(v){
      return '<button type="button" class="nav-btn' + (state.view === v.id ? ' on' : '') + '" data-view="' + v.id + '" role="tab" aria-selected="' + (state.view === v.id) + '">' +
        '<span class="nl">' + v.icon + '<span>' + esc(v.label) + '</span></span>' +
        '<span class="nc">' + esc(v.count) + '</span></button>';
    }).join('');
    nav.querySelectorAll('.nav-btn').forEach(function(b){
      b.onclick = function(){ switchView(b.getAttribute('data-view')); };
    });

    var mob = document.getElementById('mobTabs');
    mob.innerHTML = VIEWS.map(function(v){
      return '<button type="button" class="mob-tab' + (state.view === v.id ? ' on' : '') + '" data-view="' + v.id + '">' + esc(v.label) + '</button>';
    }).join('');
    mob.querySelectorAll('.mob-tab').forEach(function(b){
      b.onclick = function(){ switchView(b.getAttribute('data-view')); };
    });

    // Populate mobile origin group dropdown
    var mgs = document.getElementById('mobGrpSel');
    mgs.innerHTML = '<option value="all"' + (state.wtGroup === 'all' ? ' selected' : '') + '>출처: 전체 워크트리 (' + WTS.length + ')</option>' +
      GROUP_META.filter(function(g){ return groupCounts[g.id]; }).map(function(g){
        return '<option value="' + esc(g.id) + '"' + (state.wtGroup === g.id ? ' selected' : '') + '>' + esc(g.label) + ' (' + groupCounts[g.id] + ')</option>';
      }).join('');
    mgs.onchange = function(){
      state.wtGroup = mgs.value;
      if(state.wtGroup !== 'all') state.wtExpandedGroups[state.wtGroup] = true;
      if(state.view !== 'overview' && state.view !== 'worktrees') switchView('worktrees');
      else { renderNav(); renderCurrentView(); }
    };

    var rg = document.getElementById('railGroups');
    var allBtn = '<button type="button" class="grp-btn' + (state.wtGroup === 'all' ? ' on' : '') + '" data-grp="all"><span>전체 출처</span><span class="gc">' + WTS.length + '</span></button>';
    rg.innerHTML = allBtn + GROUP_META.map(function(g){
      var c = groupCounts[g.id] || 0;
      if(!c) return '';
      return '<button type="button" class="grp-btn' + (state.wtGroup === g.id ? ' on' : '') + '" data-grp="' + g.id + '"><span>' + esc(g.label) + '</span><span class="gc">' + c + '</span></button>';
    }).join('');
    rg.querySelectorAll('.grp-btn').forEach(function(b){
      b.onclick = function(){
        var g = b.getAttribute('data-grp');
        state.wtGroup = g;
        if(g !== 'all') state.wtExpandedGroups[g] = true;
        if(state.view !== 'overview' && state.view !== 'worktrees') switchView('worktrees');
        else { renderNav(); renderCurrentView(); }
      };
    });
  }

  function setRoute(route){
    if(location.hash.slice(1) !== route) history.pushState(null, '', '#' + route);
  }
  function openRoute(){
    var parts = location.hash.slice(1).split('/');
    var alias = parts.shift(), key;
    try { key = decodeURIComponent(parts.join('/')); } catch { key = ''; }
    var view = alias === 'tasks' || alias === 'plan' ? 'roadmap' : (alias === 'documents' ? 'docs' : alias);
    if(!VIEWS.some(function(v){ return v.id === view; })) view = 'overview';
    if(view === 'docs' && key){
      state.docIndex = Math.max(0, DOCS.files.findIndex(function(d){ return d.key === key; }));
      state.docQuery = '';
    }
    var items = alias === 'tasks' ? RD.tasks : RD.milestones;
    var index = key && Array.isArray(items) ? items.findIndex(function(item){ return item.id === key; }) : -1;
    if(view === 'roadmap' && index >= 0){
      state.taskLimit = Math.max(state.taskLimit, index + 1);
      state.showDoneMilestones = true;
      state.taskStatus = 'all'; state.query = ''; searchEl.value = '';
    }
    switchView(view, true);
    if(view === 'roadmap' && index >= 0){
      var attr = alias === 'tasks' ? 'data-tk-id' : 'data-ms-id';
      var row = Array.from(document.querySelectorAll('#view-roadmap [' + attr + ']')).find(function(r){ return r.getAttribute(attr) === key; });
      if(row){ row.click(); row.scrollIntoView({block:'nearest'}); }
    } else if(alias === 'tasks'){
      document.getElementById('task-ledger').scrollIntoView({block:'start'});
    }
  }
  function clearInspector(){
    state.selectedKey = null;
    state.selectedItem = null;
    document.getElementById('inspTitle').textContent = '선택한 항목 없음';
    document.getElementById('inspSub').textContent = '항목을 선택하면 상세가 표시됩니다.';
    document.getElementById('inspBody').replaceChildren();
    closeInspectorDrawer();
  }
  function switchView(v, fromRoute){
    closeInspectorDrawer();
    if(!fromRoute) setRoute(v);
    var previous = state.view;
    var item = state.selectedItem;
    state.view = v;
    document.body.classList.toggle('reading-docs', v === 'docs');
    if(previous !== v){
      if(item && item.kind === 'volume' && ['volume', 'tree'].includes(previous) && ['volume', 'tree'].includes(v)){
        inspectVolumeNode(item.data, false);
      } else if(item && item.kind === 'worktree' && ['overview', 'worktrees'].includes(previous) && ['overview', 'worktrees'].includes(v)){
        inspectWorktree(item.data, false);
      } else {
        clearInspector();
      }
    }
    document.querySelectorAll('.view-pane').forEach(function(p){ p.classList.toggle('on', p.id === 'view-' + v); });
    renderNav();
    renderCurrentView();
  }

  function matchesQuery(text){
    if(!state.query) return true;
    return String(text || '').toLowerCase().indexOf(state.query) >= 0;
  }

  function statusTag(w){
    var out = w.dirty == null ? '<span class="st st-mut">미조회</span>' : '';
    if(w.dirty > 0) out += '<span class="st st-verm">' + w.dirty + ' DIRTY</span>';
    if(w.detached) out += '<span class="st st-amber">DETACHED</span>';
    if(w.dirty === 0 && !w.detached){
      if(w.ageDays > 21) out += '<span class="st st-mut">STALE ' + w.ageDays + 'd</span>';
      else out += '<span class="st st-pine">CLEAN</span>';
    }
    if(w.sharedHeadCount > 1) out += '<span class="st st-cobalt st-ko">중복<span class="mono">×' + w.sharedHeadCount + '</span></span>';
    return out;
  }

  function taskStatusClass(st){
    if(st === 'done' || st === 'verified' || st === 'completed') return 'st-pine';
    if(st === 'in-progress' || st === 'in_progress') return 'st-cobalt';
    if(st === 'blocked') return 'st-verm';
    if(st === 'waiting') return 'st-amber';
    return 'st-mut';
  }

  function openInspectorDrawer(){
    document.getElementById('inspector').classList.add('open');
    document.getElementById('drawerBg').classList.add('show');
  }
  function closeInspectorDrawer(){
    document.getElementById('inspector').classList.remove('open');
    document.getElementById('drawerBg').classList.remove('show');
  }
  document.getElementById('openInspBtn').onclick = openInspectorDrawer;
  document.getElementById('inspCloseBtn').onclick = closeInspectorDrawer;
  document.getElementById('drawerBg').onclick = closeInspectorDrawer;

  function shellArg(value){
    var arg = String(value);
    if(/^[A-Za-z0-9_./:-]+$/.test(arg)) return arg;
    // A copied command is intended for the platform that generated this snapshot.
    return "'" + arg.replace(/'/g, DATA.windows ? "''" : "'\"'\"'") + "'";
  }

  function renderCliBlock(cmds){
    if(!cmds || !cmds.length) return '';
    return '<div class="insp-sec"><h3>CLI 명령 (읽기 전용 · 클릭 복사)</h3>' +
      cmds.map(function(c, idx){
        return '<div class="cli-row"><code>' + esc(c) + '</code><button type="button" class="copy-btn" data-copy-idx="' + idx + '">복사</button></div>';
      }).join('') + '</div>';
  }

  function inspectWorktree(w, openDrawer){
    state.selectedKey = w.id;
    state.selectedItem = { kind: 'worktree', data: w };
    document.getElementById('inspTitle').textContent = w.name;
    document.getElementById('inspSub').textContent = w.path;
    var peers = WTS.filter(function(x){ return w.oid && x.oid === w.oid && x.repoRoot === w.repoRoot && x.id !== w.id; });
    var cmds = [
      'git -C ' + shellArg(w.path) + ' status -sb',
      'leerness handoff ' + shellArg(w.path)
    ];
    cmds.push('git -C ' + shellArg(w.path) + ' log -n 5 --oneline');

    var h = '';
    if(w.dirty > 0 || peers.length > 0){
      var warns = [];
      if(w.dirty > 0) warns.push('미커밋 변경 ' + w.dirty + '개(수정 ' + w.modified + ', 미추적 ' + w.untracked + ')가 남아 있습니다.');
      if(peers.length > 0) warns.push('동일 HEAD(' + w.head + ') 체크아웃: ' + peers.slice(0, 3).map(function(p){ return p.name; }).join(', ') + (peers.length > 3 ? ' 외 ' + (peers.length - 3) + '곳' : ''));
      h += '<div class="insp-warn">' + esc(warns.join(' ')) + '</div>';
    }
    h += '<dl class="kv">' +
      '<dt>브랜치</dt><dd><span class="mono">' + esc(w.branch || '(detached HEAD)') + '</span></dd>' +
      '<dt>HEAD</dt><dd><span class="mono">' + esc(w.head) + '</span> · <span class="mono">' + esc(w.date || '-') + '</span></dd>' +
      '<dt>' + esc(w.baseBranch) + ' 대비</dt><dd><span class="mono">' + (w.ahead == null ? '미조회' : '+' + w.ahead) + (w.behind ? ' / -' + w.behind : '') + '</span> 커밋</dd>' +
      '<dt>출처 그룹</dt><dd><span class="mono">' + esc(w.group) + '</span></dd>' +
      '<dt>워크트리 하네스</dt><dd>' + (w.hasLeerness ? ('<span class="mono">.leerness</span> 보유' + (w.handoffAgeDays != null ? ' · 핸드오프 <span class="mono">' + w.handoffAgeDays + '</span>일 전' : '')) : '하네스 미감지') + '</dd>' +
      '</dl>';

    h += '<div class="insp-sec"><h3>최근 커밋</h3><div class="insp-note">' + esc(w.subject || '(커밋 메시지 없음)') + '</div></div>';

    if(peers.length){
      h += '<div class="insp-sec"><h3>동일 커밋 워크트리 (<span class="mono">' + peers.length + '</span>)</h3><div class="insp-links">' +
        peers.slice(0, 5).map(function(p){
          return '<button type="button" class="ilink" data-jump-wt="' + esc(p.id) + '"><span>' + esc(p.name) + '</span><span class="mono">' + esc(p.branch || 'detached') + '</span></button>';
        }).join('') + '</div></div>';
    }
    if(w.taskIds && w.taskIds.length){
      h += '<div class="insp-sec"><h3>연결된 태스크 참조</h3><div class="insp-links">' +
        w.taskIds.map(function(tid){
          var t = (RD.tasks || []).find(function(x){ return x.id === tid; });
          return '<button type="button" class="ilink" data-jump-task="' + esc(tid) + '"><span><span class="mono">' + esc(tid) + '</span>' + (t ? ' · ' + esc(t.request).slice(0, 32) : '') + '</span><span class="mono">' + esc(t ? t.status : 'ref') + '</span></button>';
        }).join('') + '</div></div>';
    }
    var wtFiles = (VOL.wtTouchedFiles && VOL.wtTouchedFiles[w.id]) || [];
    if(wtFiles.length){
      h += '<div class="insp-sec"><h3>최근 변경 파일 (<span class="mono">' + wtFiles.length + '</span>) · 계층 · 부피트리 연동</h3><div class="insp-links">' +
        wtFiles.slice(0, 5).map(function(fp){
          return '<div style="display:flex;gap:4px">' +
            '<button type="button" class="ilink" style="flex:1;min-width:0" data-jump-tree-file="' + esc(fp) + '"><span class="mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(fp) + '</span><span class="nw">계층 →</span></button>' +
            '<button type="button" class="btn-sec nw" data-jump-vol-file="' + esc(fp) + '" title="부피트리에서 위치 보기">부피</button>' +
          '</div>';
        }).join('') + '</div></div>';
    }
    h += renderCliBlock(cmds);
    var body = document.getElementById('inspBody');
    body.innerHTML = h;
    bindInspectorActions(body, cmds);
    highlightSelectedRows();
    if(openDrawer && window.innerWidth <= 1240) openInspectorDrawer();
  }

  function inspectBranch(b, openDrawer){
    state.selectedKey = 'br:' + b.name;
    state.selectedItem = { kind: 'branch', data: b };
    document.getElementById('inspTitle').textContent = b.name;
    document.getElementById('inspSub').textContent = '로컬 브랜치 · HEAD ' + b.head;
    var cmds = [
      'git -C ' + shellArg(b.repoRoot) + ' log -n 8 --oneline ' + shellArg('refs/heads/' + b.refName) + ' --',
      'git -C ' + shellArg(b.repoRoot) + ' diff --stat ' + shellArg('refs/heads/' + b.baseBranch + '...refs/heads/' + b.refName) + ' --'
    ];
    var linkedWt = WTS.find(function(w){ return w.branch === b.refName && w.repoRoot === b.repoRoot; });
    var h = '<dl class="kv">' +
      '<dt>접두 분류</dt><dd><span class="mono">' + esc(b.prefix) + '/</span></dd>' +
      '<dt>최근 커밋일</dt><dd><span class="mono">' + esc(b.date) + '</span> (' + b.ageDays + '일 전)</dd>' +
      '<dt>체크아웃</dt><dd>' + (linkedWt ? '<span class="mono">' + esc(linkedWt.name) + '</span>' : '워크트리 미연결') + '</dd>' +
      '</dl>' +
      '<div class="insp-sec"><h3>최근 커밋 메시지</h3><div class="insp-note">' + esc(b.subject || '-') + '</div></div>';
    if(linkedWt){
      h += '<div class="insp-sec"><h3>연결 워크트리</h3><div class="insp-links">' +
        '<button type="button" class="ilink" data-jump-wt="' + esc(linkedWt.id) + '"><span>' + esc(linkedWt.name) + '</span><span class="mono">' + (linkedWt.dirty == null ? '미조회' : linkedWt.dirty ? linkedWt.dirty + ' dirty' : 'clean') + '</span></button>' +
        '</div></div>';
    }
    h += renderCliBlock(cmds);
    var body = document.getElementById('inspBody');
    body.innerHTML = h;
    bindInspectorActions(body, cmds);
    highlightSelectedRows();
    if(openDrawer && window.innerWidth <= 1240) openInspectorDrawer();
  }

  function inspectGeneric(title, subtitle, kvPairs, noteTitle, noteText, cmds, neighbors, openDrawer){
    state.selectedItem = { kind: 'detail' };
    document.getElementById('inspTitle').textContent = title;
    document.getElementById('inspSub').textContent = subtitle || '';
    var h = '';
    if(kvPairs && kvPairs.length){
      h += '<dl class="kv">' + kvPairs.map(function(p){ return '<dt>' + esc(p[0]) + '</dt><dd>' + p[1] + '</dd>'; }).join('') + '</dl>';
    }
    if(noteText){
      h += '<div class="insp-sec"><h3>' + esc(noteTitle || '상세 내용') + '</h3><div class="insp-note">' + esc(noteText) + '</div></div>';
    }
    if(neighbors && neighbors.length){
      h += '<div class="insp-sec"><h3>연결된 노드 (<span class="mono">' + neighbors.length + '</span>)</h3><div class="insp-links">' +
        neighbors.map(function(n){
          return '<button type="button" class="ilink" data-jump-' + (n.jump || 'vol-id') + '="' + esc(n.id) + '"><span>' + esc(n.label || n.name || n.id) + '</span><span class="mono">' + esc(n.type || n.kind || '') + '</span></button>';
        }).join('') + '</div></div>';
    }
    h += renderCliBlock(cmds);
    var body = document.getElementById('inspBody');
    body.innerHTML = h;
    bindInspectorActions(body, cmds);
    highlightSelectedRows();
    if(openDrawer && window.innerWidth <= 1240) openInspectorDrawer();
  }

  function jumpToVolumeNode(rawId){
    var targetId = rawId;
    if(targetId === 'fs:.') targetId = 'd:.';
    else if(targetId && targetId.indexOf('fs:') === 0){
      var rel = targetId.slice(3);
      if(volById['d:' + rel]) targetId = 'd:' + rel;
      else if(volById['d:' + rel.split('/')[0]]) targetId = 'd:' + rel.split('/')[0];
      else targetId = 'd:.';
    }
    var node = volById[targetId];
    if(!node) return;
    var anc = volAncestors(node.id);
    if(node.kind === 'file') state.volPath = anc.length > 1 ? anc.slice(0, anc.length - 1) : ['d:.'];
    else state.volPath = anc.length > 2 ? anc.slice(0, anc.length - 1) : ['d:.'];
    state.volSelectedId = node.id;
    if(state.view !== 'volume') switchView('volume');
    else renderVolume();
    inspectVolumeNode(node, true);
  }

  function jumpToTreeNode(rawId){
    var targetId = rawId;
    if(targetId === 'd:.') targetId = 'fs:.';
    else if(targetId && targetId.indexOf('d:') === 0){
      var dRel = targetId.slice(2);
      if(fsById['fs:' + dRel]){
        state.treeMode = 'literal';
        targetId = 'fs:' + dRel;
      } else if(volById[targetId]){
        state.treeMode = 'domain';
      }
    } else if(targetId && targetId.indexOf('fs:') === 0){
      state.treeMode = 'literal';
    }
    var useLiteral = state.treeMode === 'literal';
    var node = useLiteral ? fsById[targetId] : volById[targetId];
    if(!node){
      node = fsById[targetId] || volById[targetId];
      if(!node) return;
      state.treeMode = fsById[targetId] ? 'literal' : 'domain';
      useLiteral = state.treeMode === 'literal';
    }
    // Reset restrictive filters/query if needed so jumped item is guaranteed visible
    state.treeFilter = 'all';
    if(state.query){
      state.query = '';
      var se = document.getElementById('globalSearch');
      if(se) se.value = '';
    }
    var anc = useLiteral ? fsAncestors(node.id) : volAncestors(node.id);
    anc.forEach(function(aid){ state.treeExpanded[aid] = true; });
    if(anc.length >= 2){
      var parentId = anc[anc.length - 2];
      state.treeLimits[parentId] = 9999;
    }
    state.treeSelectedId = node.id;
    state.treeFocusTarget = node.id;
    if(state.view !== 'tree') switchView('tree');
    else renderTree();
    inspectVolumeNode(node, true);
    if(state.treeView === 'list'){
      setTimeout(function(){
        var row = document.querySelector('#view-tree [data-tree-id="' + CSS.escape(node.id) + '"]');
        if(row && row.scrollIntoView) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 30);
    }
  }

  function bindInspectorActions(container, cmds){
    container.querySelectorAll('[data-copy-idx]').forEach(function(btn){
      btn.onclick = function(){ copyText(cmds[Number(btn.getAttribute('data-copy-idx'))] || ''); };
    });
    container.querySelectorAll('[data-jump-wt]').forEach(function(btn){
      btn.onclick = function(){
        var id = btn.getAttribute('data-jump-wt');
        var found = WTS.find(function(x){ return x.id === id; });
        if(found) inspectWorktree(found, true);
      };
    });
    ['task', 'plan'].forEach(function(kind){
      container.querySelectorAll('[data-jump-' + kind + ']').forEach(function(btn){
        btn.onclick = function(){
          setRoute((kind === 'task' ? 'tasks/' : 'plan/') + encodeURIComponent(btn.getAttribute('data-jump-' + kind)));
          openRoute();
        };
      });
    });
    container.querySelectorAll('[data-jump-vol-id]').forEach(function(btn){
      btn.onclick = function(){ jumpToVolumeNode(btn.getAttribute('data-jump-vol-id')); };
    });
    container.querySelectorAll('[data-jump-vol-file]').forEach(function(btn){
      btn.onclick = function(){ jumpToVolumeNode('f:' + btn.getAttribute('data-jump-vol-file')); };
    });
    container.querySelectorAll('[data-jump-tree-id]').forEach(function(btn){
      btn.onclick = function(){ jumpToTreeNode(btn.getAttribute('data-jump-tree-id')); };
    });
    container.querySelectorAll('[data-jump-tree-file]').forEach(function(btn){
      btn.onclick = function(){ jumpToTreeNode('f:' + btn.getAttribute('data-jump-tree-file')); };
    });
    container.querySelectorAll('[data-jump-dep-file]').forEach(function(btn){
      btn.onclick = function(){
        var fid = 'f:' + btn.getAttribute('data-jump-dep-file');
        if(state.view === 'tree') jumpToTreeNode(fid);
        else jumpToVolumeNode(fid);
      };
    });
    container.querySelectorAll('[data-drill-vol]').forEach(function(btn){
      btn.onclick = function(){
        var vid = btn.getAttribute('data-drill-vol');
        var node = volById[vid];
        if(node && node.kind === 'dir' && node.children && node.children.length){
          state.volPath = volAncestors(node.id);
          state.volSelectedId = null;
          if(state.view !== 'volume') switchView('volume');
          else renderVolume();
        }
      };
    });
    container.querySelectorAll('[data-jump-dec]').forEach(function(btn){
      btn.onclick = function(){
        var did = btn.getAttribute('data-jump-dec');
        var d = DECISIONS.find(function(x){ return x.id === did; });
        if(d){ state.memSub = 'decisions'; switchView('memory'); state.selectedKey = 'dec:' + d.id; inspectGeneric(d.id, '결정 기록', [['날짜', '<span class="mono">' + esc((d.detail && d.detail.date) || '-') + '</span>']], '결정 및 근거', ((d.detail && d.detail.decision) || d.label) + (d.detail && d.detail.reason ? '\n\n이유: ' + d.detail.reason : ''), ['leerness decision list --json'], [], true); }
      };
    });
  }

  function highlightSelectedRows(){
    document.querySelectorAll('[data-row-key]').forEach(function(el){
      el.classList.toggle('sel', el.getAttribute('data-row-key') === state.selectedKey);
    });
  }

  // ── VIEW 1: OVERVIEW (Piecewise Swiss Elevation Ribbon + Zero-Truncation Rulebar) ──
  function buildRibbonSvg(){
    if(!WTS.length){
      return '<div class="empty-box" style="padding:18px 14px"><div>연결된 Git 워크트리가 감지되지 않았습니다 — Git 저장소에서 <code>leerness graph --html</code>을 실행하면 브랜치 분기 편차 리본이 표시됩니다.</div></div>';
    }
    var isMobile = window.innerWidth <= 860;
    var VW = isMobile ? 380 : 820;
    var VH = isMobile ? 104 : 118;
    var BASE_Y = VH - 20;

    // Select featured nodes (ALL dirty + primary + recent lw/ + .claude + detached)
    var featured;
    if(state.ribbonFilter === 'dirty'){
      featured = WTS.filter(function(w){ return w.dirty > 0; });
    } else if(state.ribbonFilter === 'recent'){
      featured = WTS.filter(function(w){ return w.ageDays <= 7; }).sort(function(a, b){ return b._prio - a._prio; }).slice(0, isMobile ? 9 : 15);
    } else if(state.ribbonFilter === 'detached'){
      featured = WTS.filter(function(w){ return w.detached; }).sort(function(a, b){ return b._prio - a._prio; }).slice(0, isMobile ? 9 : 14);
    } else {
      var picked = new Map();
      WTS.filter(function(w){ return w.dirty > 0 || w.isPrimary; }).forEach(function(w){ picked.set(w.id, w); });
      WTS.filter(function(w){ return w.group === 'lw/active' && !w.detached && w.dirty === 0; }).sort(function(a, b){ return b._prio - a._prio; }).slice(0, isMobile ? 4 : 7).forEach(function(w){ picked.set(w.id, w); });
      WTS.filter(function(w){ return w.group === 'primary/.claude' && !w.detached && w.dirty === 0; }).sort(function(a, b){ return (b.ahead ?? -1) - (a.ahead ?? -1); }).slice(0, isMobile ? 3 : 5).forEach(function(w){ picked.set(w.id, w); });
      WTS.filter(function(w){ return w.detached && w.dirty === 0; }).sort(function(a, b){ return b._prio - a._prio; }).slice(0, isMobile ? 2 : 4).forEach(function(w){ picked.set(w.id, w); });
      featured = Array.from(picked.values());
    }
    // Sort strictly ascending by ahead (tie-break by name) so horizontal order is always monotonic!
    featured = featured.filter(function(w){ return w.ahead != null && w.baseBranch === BASE_BR; }).sort(function(a, b){ return (a.ahead - b.ahead) || a.name.localeCompare(b.name); });

    // Piecewise Swiss cartographic broken scale:
    // Zone 0: main(0) at left datum
    // Zone 1: mid cluster (+100..+300) spans 22%..48% of plot width
    // Zone 2: upper cluster (+1200..+1500) spans 58%..95% of plot width
    var xLeft = isMobile ? 48 : 66;
    var xRight = VW - (isMobile ? 16 : 24);
    var plotW = xRight - xLeft;
    var midVals = featured.filter(function(w){ return w.ahead > 0 && w.ahead <= 500; }).map(function(w){ return w.ahead; });
    var hiVals = featured.filter(function(w){ return w.ahead > 500; }).map(function(w){ return w.ahead; });
    var midMin = midVals.length ? Math.min.apply(null, midVals) : 0;
    var midMax = midVals.length ? Math.max.apply(null, midVals) : 0;
    var hiMin = hiVals.length ? Math.min.apply(null, hiVals) : 0;
    var hiMax = hiVals.length ? Math.max.apply(null, hiVals) : 0;

    function xPos(ahead){
      if(ahead <= 0) return xLeft;
      if(ahead <= 500){
        var t1 = midMax > midMin ? (ahead - midMin) / (midMax - midMin) : 0.5;
        return Math.round(xLeft + plotW * (0.20 + t1 * 0.25));
      }
      var t2 = hiMax > hiMin ? (ahead - hiMin) / (hiMax - hiMin) : 0.5;
      return Math.round(xLeft + plotW * (0.58 + t2 * 0.36));
    }

    var lanes = isMobile
      ? { dirty: 22, lw: 42, primary: 60, detached: 74 }
      : { dirty: 24, lw: 46, primary: 67, detached: 84 };

    // Spread colliding points forward/backward while strictly preserving monotonic ahead order per lane
    var byLane = { dirty: [], lw: [], primary: [], detached: [] };
    featured.forEach(function(w){
      var lk = w.dirty > 0 ? 'dirty' : (w.detached ? 'detached' : (w.group === 'lw/active' ? 'lw' : 'primary'));
      byLane[lk].push({ w: w, x: xPos(w.ahead), y: lanes[lk], lane: lk });
    });
    var minGap = isMobile ? 16 : 24;
    var pts = [];
    Object.keys(byLane).forEach(function(lk){
      var arr = byLane[lk];
      for(var i = 1; i < arr.length; i++){
        if(arr[i].x - arr[i - 1].x < minGap) arr[i].x = arr[i - 1].x + minGap;
      }
      if(arr.length && arr[arr.length - 1].x > xRight - 6){
        var shift = arr[arr.length - 1].x - (xRight - 6);
        for(var j = arr.length - 1; j >= 0; j--){
          if(j === arr.length - 1) arr[j].x -= shift;
          else if(arr[j + 1].x - arr[j].x < minGap) arr[j].x = arr[j + 1].x - minGap;
        }
      }
      pts = pts.concat(arr);
    });

    // Compute true data-driven tick coordinates
    var z1Center = Math.round(xLeft + plotW * 0.325);
    var z2Center = Math.round(xLeft + plotW * 0.76);
    var brk1 = Math.round(xLeft + plotW * 0.11);
    var brk2 = Math.round(xLeft + plotW * 0.51);

    var svg = '<svg class="ribbon-svg" viewBox="0 0 ' + VW + ' ' + VH + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="기준 브랜치 대비 워크트리 분기 편차 리본">';
    // Vertical survey grid ticks
    [xLeft + Math.round(plotW * 0.20), xLeft + Math.round(plotW * 0.45), xLeft + Math.round(plotW * 0.58), xLeft + Math.round(plotW * 0.94)].forEach(function(gx){
      svg += '<line x1="' + gx + '" y1="6" x2="' + gx + '" y2="' + BASE_Y + '" stroke="#e8e5dc" stroke-width="1"/>';
    });
    [lanes.dirty, lanes.lw, lanes.primary, lanes.detached].forEach(function(gy){
      svg += '<line x1="' + xLeft + '" y1="' + gy + '" x2="' + xRight + '" y2="' + gy + '" stroke="#efede5" stroke-width="1" stroke-dasharray="3 3"/>';
    });

    // Left lane labels
    var lf = isMobile ? '8.5' : '9.5';
    svg += '<text x="6" y="' + (lanes.dirty + 3) + '" font-size="' + lf + '" font-weight="700" fill="#c83e2b" font-family="ui-monospace,monospace">DIRTY</text>';
    svg += '<text x="6" y="' + (lanes.lw + 3) + '" font-size="' + lf + '" font-weight="700" fill="#1d5fa7" font-family="ui-monospace,monospace">lw/</text>';
    svg += '<text x="6" y="' + (lanes.primary + 3) + '" font-size="' + lf + '" font-weight="700" fill="#216e4e" font-family="ui-monospace,monospace">.claude</text>';
    svg += '<text x="6" y="' + (lanes.detached + 3) + '" font-size="' + lf + '" font-weight="700" fill="#9e5a08" font-family="ui-monospace,monospace">DETACH</text>';

    // Main datum line with Swiss scale-break chevrons (//)
    svg += '<line x1="' + xLeft + '" y1="' + BASE_Y + '" x2="' + xRight + '" y2="' + BASE_Y + '" stroke="#1a2026" stroke-width="1.5"/>';
    [brk1, brk2].forEach(function(bx){
      svg += '<rect x="' + (bx - 4) + '" y="' + (BASE_Y - 4) + '" width="8" height="8" fill="#faf9f4"/>';
      svg += '<line x1="' + (bx - 4) + '" y1="' + (BASE_Y + 4) + '" x2="' + (bx - 1) + '" y2="' + (BASE_Y - 4) + '" stroke="#525d68" stroke-width="1.2"/>';
      svg += '<line x1="' + (bx + 1) + '" y1="' + (BASE_Y + 4) + '" x2="' + (bx + 4) + '" y2="' + (BASE_Y - 4) + '" stroke="#525d68" stroke-width="1.2"/>';
    });
    svg += '<circle cx="' + xLeft + '" cy="' + BASE_Y + '" r="3.5" fill="#1a2026"/>';
    var tf = isMobile ? '9' : '10';
    svg += '<text x="' + xLeft + '" y="' + (VH - 5) + '" text-anchor="middle" font-size="' + tf + '" font-weight="700" fill="#1a2026" font-family="ui-monospace,monospace">' + esc(BASE_BR) + '</text>';
    if(midVals.length){
      svg += '<text x="' + z1Center + '" y="' + (VH - 5) + '" text-anchor="middle" font-size="' + tf + '" fill="#525d68" font-family="ui-monospace,monospace">+' + midMin + (midMax > midMin ? '~' + midMax : '') + (isMobile ? '' : '') + '</text>';
    }
    if(hiVals.length){
      svg += '<text x="' + z2Center + '" y="' + (VH - 5) + '" text-anchor="middle" font-size="' + tf + '" fill="#525d68" font-family="ui-monospace,monospace">+' + hiMin + (hiMax > hiMin ? '~' + hiMax : '') + (isMobile ? '' : '') + '</text>';
    }

    // Elevation curves branching from main datum
    var laneCol = { dirty: '#c83e2b', lw: '#1d5fa7', primary: '#216e4e', detached: '#9e5a08' };
    ['detached', 'primary', 'lw', 'dirty'].forEach(function(lk){
      var lpts = byLane[lk];
      if(!lpts.length) return;
      var first = lpts[0], last = lpts[lpts.length - 1];
      var bx = Math.max(xLeft + 10, first.x - (isMobile ? 22 : 38));
      svg += '<path d="M' + bx + ' ' + BASE_Y + ' C' + (bx + 14) + ' ' + BASE_Y + ', ' + (bx + 14) + ' ' + first.y + ', ' + first.x + ' ' + first.y + ' L' + last.x + ' ' + last.y + '" fill="none" stroke="' + laneCol[lk] + '" stroke-width="' + (lk === 'dirty' ? '1.8' : '1.4') + '" opacity="0.76"' + (lk === 'detached' ? ' stroke-dasharray="4 3"' : '') + '/>';
    });

    // Draw nodes first, then haloed labels on top so labels NEVER sit underneath lines/dots!
    pts.forEach(function(p){
      var col = laneCol[p.lane];
      var r = p.w.dirty > 0 ? (isMobile ? 4.8 : 5.6) : (p.w.isPrimary ? 5 : 3.8);
      var isSel = state.selectedKey === p.w.id;
      svg += '<g class="ribbon-node" data-rib-wt="' + esc(p.w.id) + '" tabindex="0" role="button" aria-label="' + esc(p.w.name) + '">';
      if(p.w.dirty > 0 || isSel){
        svg += '<circle class="rn-ring" cx="' + p.x + '" cy="' + p.y + '" r="' + (r + 3.5) + '" fill="none" stroke="' + (isSel ? '#1d5fa7' : col) + '" stroke-width="' + (isSel ? '2' : '1.2') + '" opacity="0.85"/>';
      }
      svg += '<circle class="rn-dot" cx="' + p.x + '" cy="' + p.y + '" r="' + r + '" fill="' + col + '" stroke="#fcfbf8" stroke-width="1.2"/>';
      svg += '</g>';
    });

    // Deterministic zero-overlap haloed labels for ALL dirty worktrees (works on both desktop and 390px mobile!)
    var dirtyPts = byLane.dirty;
    var labelFont = isMobile ? 8.5 : 10.5;
    var charW = isMobile ? 5.1 : 6.3;
    var placed = [];
    dirtyPts.forEach(function(p, idx){
      var txt = p.w.name + (p.w.dirty == null ? '' : ' (' + p.w.dirty + ')');
      var wEst = txt.length * charW;
      var ty = 11.5;
      var lx;
      if(idx === dirtyPts.length - 1 && dirtyPts.length >= 2 && (p.x - dirtyPts[idx - 1].x) < (isMobile ? 95 : 130)){
        // Rightmost of an adjacent pair: place right of its dot (clamped to xRight)
        lx = Math.min(xRight - wEst, p.x + 7);
      } else if(idx < dirtyPts.length - 1 && (dirtyPts[idx + 1].x - p.x) < (isMobile ? 95 : 130)){
        // Left of an adjacent pair: place to the left of its dot
        lx = Math.max(xLeft, p.x - wEst - 7);
      } else {
        // Standalone dirty node: center cleanly above its dot
        lx = Math.max(xLeft, Math.min(xRight - wEst, p.x - wEst / 2));
      }
      // Enforce strict >= 8px horizontal clearance against every previously placed label
      for(var k = 0; k < placed.length; k++){
        var prev = placed[k];
        if(lx < prev.r + 8){
          if(prev.r + 8 + wEst <= xRight){
            lx = prev.r + 8;
          } else {
            // Pull previous label slightly left if needed to guarantee zero overlap within xLeft..xRight
            var need = (prev.r + 8 + wEst) - xRight;
            prev.l = Math.max(xLeft, prev.l - need);
            prev.r = prev.l + prev.w;
            lx = Math.min(xRight - wEst, prev.r + 8);
          }
        }
      }
      placed.push({ l: lx, r: lx + wEst, w: wEst, y: ty, txt: txt });
    });
    placed.forEach(function(lb){
      svg += '<text x="' + Math.round(lb.l) + '" y="' + lb.y + '" text-anchor="start" font-size="' + labelFont + '" font-weight="700" fill="#c83e2b" stroke="#faf9f4" stroke-width="3.2" paint-order="stroke" font-family="ui-monospace,monospace" style="pointer-events:none">' + esc(lb.txt) + '</text>';
    });

    svg += '</svg>';
    return svg;
  }

  function activeMilestone(m){ return !['done', 'completed', 'dropped', 'on-hold', 'cancelled', 'canceled'].includes(m.status); }

  function renderOverview(){
    var el = document.getElementById('view-overview');

    var list = WTS.filter(function(w){
      if(state.wtGroup !== 'all' && w.group !== state.wtGroup) return false;
      if(state.triageFilter === 'dirty' && w.dirty <= 0) return false;
      if(state.triageFilter === 'detached' && !w.detached) return false;
      if(state.triageFilter === 'dup' && w.sharedHeadCount <= 1) return false;
      if(state.triageFilter === 'recent' && w.ageDays > 7) return false;
      return matchesQuery(w.name + ' ' + w.branch + ' ' + w.subject + ' ' + w.head + ' ' + w.group);
    }).sort(function(a, b){ return b._prio - a._prio; });

    var limit = state.triageExpanded ? 60 : 6;
    var shown = list.slice(0, limit);
    var hiddenCount = Math.max(0, list.length - shown.length);

    var inProgCount = (tasksByStatus['in-progress'] || 0) + (tasksByStatus['in_progress'] || 0);
    var doneCount = (tasksByStatus['done'] || 0) + (tasksByStatus['completed'] || 0) + (tasksByStatus['verified'] || 0);
    var hAgeNum = OPS.handoffAgeDays != null ? OPS.handoffAgeDays : null;
    var checkedWts = WTS.filter(function(w){ return w.dirty != null; }).length;

    var h = '';
    h += '<section class="ribbon-box">' +
      '<div class="ribbon-top">' +
        '<h2>브랜치 분기 편차 리본 (<span class="mono">' + esc(BASE_BR) + '</span> 기준선)</h2>' +
        '<div class="ribbon-legend">' +
          '<button type="button" class="leg-btn' + (state.ribbonFilter === 'all' ? ' on' : '') + '" data-rib="all">전체 주요 분기</button>' +
          '<button type="button" class="leg-btn' + (state.ribbonFilter === 'dirty' ? ' on' : '') + '" data-rib="dirty"><span class="leg-dot" style="background:var(--verm)"></span>미커밋 변경 (<span class="mono">' + dirtyWts.length + '</span>)</button>' +
          '<button type="button" class="leg-btn' + (state.ribbonFilter === 'recent' ? ' on' : '') + '" data-rib="recent"><span class="leg-dot" style="background:var(--cobalt)"></span>최근 7일 (<span class="mono">' + recentWts.length + '</span>)</button>' +
          '<button type="button" class="leg-btn' + (state.ribbonFilter === 'detached' ? ' on' : '') + '" data-rib="detached"><span class="leg-dot" style="background:var(--amber)"></span>Detached (<span class="mono">' + detachedWts.length + '</span>)</button>' +
        '</div>' +
      '</div>' +
      '<div class="ribbon-stage" id="ribbonStage">' + buildRibbonSvg() + '<div class="ribbon-tip" id="ribbonTip"></div></div>' +
    '</section>';

    // 5-cell harness rulebar — zero truncation, explicit main-repo scope + drift score surfaced!
    h += '<section class="rulebar" aria-label="하네스 핵심 신호">' +
      '<button type="button" class="rcell" data-go-view="worktrees"><span class="rk">주의 워크트리</span><span class="rv c-verm"><span class="mono">' + dirtyWts.length + '</span> dirty</span><span class="rs">' + checkedWts + '/' + WTS.length + ' 점검 · ' + (WTS.length - checkedWts) + ' 미조회</span></button>' +
      '<button type="button" class="rcell" data-go-view="roadmap"><span class="rk">태스크 진행</span><span class="rv"><span class="mono">' + inProgCount + ' / ' + (RD.tasks || []).length + '</span></span><span class="rs">완료 ' + doneCount + ' · 마일스톤 ' + (RD.milestones || []).length + '</span></button>' +
      '<button type="button" class="rcell" data-go-view="ops"><span class="rk">메인 핸드오프 · 드리프트</span><span class="rv ' + ((hAgeNum || 0) > 5 ? 'c-amber' : 'c-pine') + '">' + (hAgeNum != null ? '<span class="mono">' + hAgeNum + '</span>일 전' : '-') + '</span><span class="rs">드리프트 ' + esc(driftKo) + ' (' + driftScore + '점)</span></button>' +
      '<button type="button" class="rcell" data-go-view="ops"><span class="rk">게이트 · 토글</span><span class="rv c-pine"><span class="mono">' + togglesOn + '</span> ON / <span class="mono">' + (toggleKeys.length - togglesOn) + '</span> OFF</span><span class="rs">미리보기 ' + (OPS.previews || []).length + ' · Probe ' + (OPS.bugfix || []).length + '</span></button>' +
      '<button type="button" class="rcell" data-go-view="docs"><span class="rk">문서 · 시크릿 가드</span><span class="rv"><span class="mono">' + kb(docSpent) + '</span></span><span class="rs">상한 ' + kb(docCap) + ' · 가드 제외 ' + guardedDocs + '건</span></button>' +
    '</section>';

    // Prioritized Triage Table — top 6 rows + fold-bar cleanly inside 1440x900 first viewport!
    h += '<section class="sheet">' +
      '<div class="sheet-head">' +
        '<div><h3>우선 점검 워크트리 트리아지</h3>' + (state.wtGroup !== 'all' ? '<span class="sheet-sub">출처 필터: <span class="mono">' + esc(state.wtGroup) + '</span></span>' : '') + '</div>' +
        '<div class="controls">' +
          '<button type="button" class="chip-btn' + (state.triageFilter === 'priority' ? ' on' : '') + '" data-tf="priority">주의 우선</button>' +
          '<button type="button" class="chip-btn' + (state.triageFilter === 'dirty' ? ' on' : '') + '" data-tf="dirty">미커밋 변경 (' + dirtyWts.length + ')</button>' +
          '<button type="button" class="chip-btn' + (state.triageFilter === 'detached' ? ' on' : '') + '" data-tf="detached">Detached (' + detachedWts.length + ')</button>' +
          '<button type="button" class="chip-btn' + (state.triageFilter === 'dup' ? ' on' : '') + '" data-tf="dup">동일 HEAD (' + dupHeadWts.length + ')</button>' +
          '<button type="button" class="chip-btn' + (state.triageFilter === 'recent' ? ' on' : '') + '" data-tf="recent">최근 7일 (' + recentWts.length + ')</button>' +
        '</div>' +
      '</div>';

    if(!shown.length){
      h += '<div class="empty-box"><div>조건에 일치하는 워크트리가 없습니다.</div><button type="button" class="btn-link" id="resetOvFilter">필터 · 검색 초기화</button></div>';
    } else {
      h += '<div class="tbl-scroll"><table class="grid-tbl wt-table"><thead><tr><th>워크트리 / 최근 커밋</th><th>브랜치 · HEAD</th><th>상태 신호</th><th>' + esc(BASE_BR) + ' 대비</th><th>갱신일</th></tr></thead><tbody>' +
        shown.map(function(w){
          return '<tr data-row-key="' + esc(w.id) + '" data-wt-id="' + esc(w.id) + '" class="' + (state.selectedKey === w.id ? 'sel' : '') + '">' +
            '<td><div class="wt-name">' + esc(w.name) + (w.isPrimary ? '<span class="pri-tag">MAIN REPO</span>' : '') + '</div><span class="wt-sub">' + esc(w.subject) + '</span></td>' +
            '<td class="mono">' + esc(w.branch || '(detached)') + '<br><span style="color:var(--mut)">' + esc(w.head) + ' · ' + esc(w.group) + '</span></td>' +
            '<td>' + statusTag(w) + '</td>' +
            '<td class="mono nw">' + (w.ahead == null ? '미조회' : '+' + w.ahead) + (w.behind > 0 ? ' / -' + w.behind : '') + '</td>' +
            '<td class="mono nw">' + esc(w.date || '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      h += '<div class="fold-bar">' +
        '<span>표시 <span class="mono">' + shown.length + ' / ' + list.length + '</span>건' + (hiddenCount > 0 ? ' (나머지 <span class="mono">' + hiddenCount + '</span>건 접혀 있음)' : '') + ' · <span class="mono">j/k</span> 이동</span>' +
        '<div style="display:flex;gap:6px">' +
          (hiddenCount > 0 || state.triageExpanded ? '<button type="button" class="btn-sec" id="toggleTriageFold">' + (state.triageExpanded ? '상위 6건만 접기' : '더 보기 (+' + Math.min(54, hiddenCount) + ')') + '</button>' : '') +
          '<button type="button" class="btn-link" data-go-view="worktrees">워크트리 · 브랜치 전체 보기</button>' +
        '</div></div>';
    }
    h += '</section>';

    // Below-the-fold Cross-linked Harness Ledger
    var activeTasks = (RD.tasks || []).filter(function(t){ return t.status === 'in-progress' || t.status === 'blocked' || t.status === 'planned'; }).slice(0, 5);
    var activeMilestones = (RD.milestones || []).filter(activeMilestone).slice(0, 4);
    var recentDecs = DECISIONS.slice(-5).reverse();

    h += '<section class="two-col">' +
      '<div class="sheet">' +
        '<div class="sheet-head"><h3>진행 · 예정 마일스톤 및 태스크</h3><button type="button" class="btn-sec" data-go-view="roadmap">로드맵 열기</button></div>' +
        '<div class="ledger-list">' +
          activeMilestones.map(function(m){
            var pg = Math.max(0, Math.min(100, parseInt(m.progress, 10) || 0));
            return '<div class="ledger-row" data-ms-id="' + esc(m.id) + '">' +
              '<div class="lr-main"><div class="lr-title"><span class="mono">' + esc(m.id) + '</span> · ' + esc(m.title) + '</div>' +
              '<div class="prog-wrap"><div class="prog-track"><i style="width:' + Math.min(100, pg) + '%"></i></div><span class="mono">' + pg + '%</span></div></div>' +
              '<span class="st ' + taskStatusClass(m.status) + '">' + esc(m.status || 'planned') + '</span></div>';
          }).join('') +
          activeTasks.slice(0, 3).map(function(t){
            return '<div class="ledger-row" data-tk-id="' + esc(t.id) + '">' +
              '<div class="lr-main"><div class="lr-title"><span class="mono">' + esc(t.id) + '</span> · ' + esc(t.request) + '</div></div>' +
              '<span class="st ' + taskStatusClass(t.status) + '">' + esc(t.status) + '</span></div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="sheet">' +
        '<div class="sheet-head"><h3>최근 결정 기록 · 활성 규칙</h3><button type="button" class="btn-sec" data-go-view="memory">기억 전체</button></div>' +
        '<div class="ledger-list">' +
          recentDecs.map(function(d){
            return '<div class="ledger-row" data-dec-id="' + esc(d.id) + '">' +
              '<div class="lr-main"><div class="lr-title">' + esc(d.label) + '</div><div class="lr-meta"><span class="mono">' + esc(d.id) + '</span> · <span class="mono">' + esc((d.detail && d.detail.date) || '-') + '</span></div></div>' +
              '<span class="st st-cobalt st-ko">결정</span></div>';
          }).join('') +
          RULES.slice(0, 2).map(function(r){
            return '<div class="ledger-row" data-rule-id="' + esc(r.id) + '">' +
              '<div class="lr-main"><div class="lr-title">' + esc(r.label) + '</div><div class="lr-meta"><span class="mono">' + esc(r.id) + '</span> · <span class="mono">' + esc((r.detail && r.detail.trigger) || 'always') + '</span></div></div>' +
              '<span class="st st-pine st-ko">규칙</span></div>';
          }).join('') +
        '</div>' +
      '</div>' +
    '</section>';

    el.innerHTML = h;

    el.querySelectorAll('[data-go-view]').forEach(function(b){ b.onclick = function(){ switchView(b.getAttribute('data-go-view')); }; });
    el.querySelectorAll('[data-rib]').forEach(function(b){
      b.onclick = function(){ state.ribbonFilter = b.getAttribute('data-rib'); renderOverview(); };
    });
    el.querySelectorAll('[data-tf]').forEach(function(b){
      b.onclick = function(){ state.triageFilter = b.getAttribute('data-tf'); state.triageExpanded = false; renderOverview(); };
    });
    var rst = el.querySelector('#resetOvFilter');
    if(rst) rst.onclick = function(){ state.triageFilter = 'priority'; state.wtGroup = 'all'; state.query = ''; document.getElementById('globalSearch').value = ''; renderNav(); renderOverview(); };
    var fld = el.querySelector('#toggleTriageFold');
    if(fld) fld.onclick = function(){ state.triageExpanded = !state.triageExpanded; renderOverview(); };

    var stage = el.querySelector('#ribbonStage');
    var tip = el.querySelector('#ribbonTip');
    el.querySelectorAll('[data-rib-wt]').forEach(function(node){
      var wid = node.getAttribute('data-rib-wt');
      var w = WTS.find(function(x){ return x.id === wid; });
      if(!w) return;
      node.addEventListener('mouseenter', function(){
        tip.innerHTML = '<strong>' + esc(w.name) + '</strong><div class="m">' + esc(w.branch || '(detached)') + ' · ' + (w.ahead == null ? '미조회' : '+' + w.ahead) + ' · ' + (w.dirty == null ? '미조회' : w.dirty ? w.dirty + ' dirty' : 'clean') + ' · ' + esc(w.date) + '</div><div>' + esc(w.subject).slice(0, 68) + '</div>';
        var sr = stage.getBoundingClientRect();
        var nr = node.getBoundingClientRect();
        var left = Math.max(8, Math.min(sr.width - 286, nr.left - sr.left - 20));
        var top = Math.max(4, nr.top - sr.top - 64);
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
        tip.classList.add('show');
      });
      node.addEventListener('mouseleave', function(){ tip.classList.remove('show'); });
      node.addEventListener('click', function(){ inspectWorktree(w, true); renderOverview(); });
      node.addEventListener('keydown', function(ev){ if(ev.key === 'Enter' || ev.key === ' '){ ev.preventDefault(); inspectWorktree(w, true); renderOverview(); } });
    });

    el.querySelectorAll('[data-wt-id]').forEach(function(tr){
      tr.onclick = function(){
        var w = WTS.find(function(x){ return x.id === tr.getAttribute('data-wt-id'); });
        if(w) inspectWorktree(w, true);
      };
    });
    el.querySelectorAll('[data-ms-id]').forEach(function(r){
      r.onclick = function(){
        var m = (RD.milestones || []).find(function(x){ return x.id === r.getAttribute('data-ms-id'); });
        if(m) inspectMilestone(m);
      };
    });
    el.querySelectorAll('[data-tk-id]').forEach(function(r){
      r.onclick = function(){
        var t = (RD.tasks || []).find(function(x){ return x.id === r.getAttribute('data-tk-id'); });
        if(t) inspectTask(t);
      };
    });
    el.querySelectorAll('[data-dec-id]').forEach(function(r){
      r.onclick = function(){
        var d = DECISIONS.find(function(x){ return x.id === r.getAttribute('data-dec-id'); });
        if(d) inspectGeneric(d.id, '아키텍처 · 운영 결정', [['날짜', '<span class="mono">' + esc((d.detail && d.detail.date) || '-') + '</span>']], '결정 및 근거', ((d.detail && d.detail.decision) || d.label) + (d.detail && d.detail.reason ? '\n\n근거: ' + d.detail.reason : ''), ['leerness decision list --json'], [], true);
      };
    });
    el.querySelectorAll('[data-rule-id]').forEach(function(r){
      r.onclick = function(){
        var ru = RULES.find(function(x){ return x.id === r.getAttribute('data-rule-id'); });
        if(ru) inspectGeneric(ru.id, '사용자 영구 룰', [['상태', '<span class="mono">' + esc(ru.status || 'active') + '</span>'], ['트리거', '<span class="mono">' + esc((ru.detail && ru.detail.trigger) || '-') + '</span>']], '규칙 본문', (ru.detail && ru.detail.rule) || ru.label, ['leerness rule list'], [], true);
      };
    });
  }

  // ── VIEW 2: WORKTREES & BRANCHES ──
    var headMap = Object.create(null);
    WTS.forEach(function(w){ if(w.oid){ var key = w.repoRoot + ':' + w.oid; (headMap[key] = headMap[key] || []).push(w); } });
    var dupPairs = Object.keys(headMap).filter(function(k){ return headMap[k].length > 1; }).map(function(k){ return { head: headMap[k][0].head, items: headMap[k] }; });
  function renderWorktrees(){
    var el = document.getElementById('view-worktrees');
    var h = '<div class="sheet-head" style="background:var(--sheet);border:1px solid var(--line)">' +
      '<div class="subtabs">' +
        '<button type="button" class="subtab' + (state.wtSub === 'worktrees' ? ' on' : '') + '" data-wsub="worktrees">워크트리 (' + WTS.length + ')</button>' +
        '<button type="button" class="subtab' + (state.wtSub === 'branches' ? ' on' : '') + '" data-wsub="branches">로컬 브랜치 (' + BRS.length + ')</button>' +
        '<button type="button" class="subtab' + (state.wtSub === 'cleanup' ? ' on' : '') + '" data-wsub="cleanup">충돌 · 정리 후보 (' + (dirtyWts.length + detachedWts.length + dupPairs.length) + ')</button>' +
      '</div>' +
      '<div class="controls">' +
        (state.wtSub === 'worktrees'
          ? '<select class="sort-sel" id="wtSortSel" aria-label="정렬 기준">' +
              '<option value="priority"' + (state.wtSort === 'priority' ? ' selected' : '') + '>정렬: 주의 우선순위</option>' +
              '<option value="date"' + (state.wtSort === 'date' ? ' selected' : '') + '>정렬: 최근 커밋순</option>' +
              '<option value="dirty"' + (state.wtSort === 'dirty' ? ' selected' : '') + '>정렬: 미커밋 변경순</option>' +
              '<option value="ahead"' + (state.wtSort === 'ahead' ? ' selected' : '') + '>정렬: ' + esc(BASE_BR) + ' 편차순</option>' +
            '</select>' +
            '<button type="button" class="btn-sec" id="expandAllGrps">모든 그룹 펼치기</button>'
          : '') +
      '</div></div>';

    if(state.wtSub === 'worktrees'){
      var sortFn = function(a, b){
        if(state.wtSort === 'date') return String(b.date).localeCompare(String(a.date));
        if(state.wtSort === 'dirty') return (b.dirty ?? -1) - (a.dirty ?? -1) || b._prio - a._prio;
        if(state.wtSort === 'ahead') return (b.ahead ?? -1) - (a.ahead ?? -1);
        return b._prio - a._prio;
      };
      var anyRendered = false;
      GROUP_META.forEach(function(gm){
        if(state.wtGroup !== 'all' && state.wtGroup !== gm.id) return;
        var rows = WTS.filter(function(w){
          return w.group === gm.id && matchesQuery(w.name + ' ' + w.branch + ' ' + w.subject + ' ' + w.head + ' ' + w.path);
        }).sort(sortFn);
        if(!rows.length) return;
        anyRendered = true;
        var isOpen = !!state.wtExpandedGroups[gm.id] || !!state.query || state.wtGroup === gm.id;
        var gDirty = rows.filter(function(x){ return x.dirty > 0; }).length;
        var gDet = rows.filter(function(x){ return x.detached; }).length;
        h += '<div class="grp-block">' +
          '<button type="button" class="grp-hdr" data-toggle-grp="' + gm.id + '" aria-expanded="' + isOpen + '">' +
            '<span class="grp-hdr-l"><span class="chev">' + ICONS.chev + '</span><span>' + esc(gm.label) + '</span></span>' +
            '<span class="grp-hdr-r">' +
              (gDirty ? '<span class="st st-verm">' + gDirty + ' DIRTY</span>' : '') +
              (gDet ? '<span class="st st-amber">' + gDet + ' DETACHED</span>' : '') +
              '<span><span class="mono">' + rows.length + '</span>곳</span>' +
            '</span>' +
          '</button>';
        if(isOpen){
          h += '<div class="tbl-scroll"><table class="grid-tbl wt-table"><thead><tr><th>워크트리 / 최근 커밋</th><th>브랜치 · HEAD</th><th>상태</th><th>편차</th><th>갱신일</th></tr></thead><tbody>' +
            rows.map(function(w){
              return '<tr data-row-key="' + esc(w.id) + '" data-wt-id="' + esc(w.id) + '" class="' + (state.selectedKey === w.id ? 'sel' : '') + '">' +
                '<td><div class="wt-name">' + esc(w.name) + '</div><span class="wt-sub">' + esc(w.subject) + '</span></td>' +
                '<td class="mono">' + esc(w.branch || '(detached)') + '<br><span style="color:var(--mut)">' + esc(w.head) + '</span></td>' +
                '<td>' + statusTag(w) + '</td>' +
                '<td class="mono nw">' + (w.ahead == null ? '미조회' : '+' + w.ahead) + '</td>' +
                '<td class="mono nw">' + esc(w.date || '-') + '</td></tr>';
            }).join('') + '</tbody></table></div>';
        }
        h += '</div>';
      });
      if(!anyRendered) h += '<div class="sheet empty-box"><div>검색 조건에 맞는 워크트리가 없습니다.</div></div>';
    } else if(state.wtSub === 'branches'){
      var pCounts = Object.create(null);
      BRS.forEach(function(b){ pCounts[b.prefix] = (pCounts[b.prefix] || 0) + 1; });
      var prefixes = Object.keys(pCounts).sort(function(a, b){ return pCounts[b] - pCounts[a]; }).slice(0, 10);
      var filtered = BRS.filter(function(b){
        if(state.branchPrefix !== 'all' && b.prefix !== state.branchPrefix) return false;
        return matchesQuery(b.name + ' ' + b.head + ' ' + b.subject + ' ' + (b.worktree || ''));
      });
      h += '<div class="sheet">' +
        '<div class="sheet-head"><h2>로컬 브랜치 목록 (<span class="mono">' + filtered.length + ' / ' + BRS.length + '</span>)</h2>' +
        '<div class="controls">' +
          '<button type="button" class="chip-btn' + (state.branchPrefix === 'all' ? ' on' : '') + '" data-bpre="all">전체 (' + BRS.length + ')</button>' +
          prefixes.map(function(p){
            return '<button type="button" class="chip-btn' + (state.branchPrefix === p ? ' on' : '') + '" data-bpre="' + esc(p) + '">' + esc(p) + '/ (' + pCounts[p] + ')</button>';
          }).join('') +
        '</div></div>' +
        '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>브랜치명</th><th>연결 워크트리</th><th>HEAD</th><th>갱신일</th><th>최근 커밋</th></tr></thead><tbody>' +
        filtered.slice(0, 120).map(function(b){
          return '<tr data-row-key="br:' + esc(b.name) + '" data-br-name="' + esc(b.name) + '" class="' + (state.selectedKey === 'br:' + b.name ? 'sel' : '') + '">' +
            '<td class="mono" style="font-weight:600">' + esc(b.name) + (b.isMain ? ' <span class="st st-cobalt">BASE</span>' : '') + '</td>' +
            '<td>' + (b.worktree ? '<span class="st st-pine">' + esc(b.worktree) + '</span>' : '<span style="color:var(--mut)">-</span>') + '</td>' +
            '<td class="mono nw">' + esc(b.head) + '</td>' +
            '<td class="mono nw">' + esc(b.date) + '</td>' +
            '<td><span class="wt-sub" style="max-width:260px">' + esc(b.subject) + '</span></td></tr>';
        }).join('') + '</tbody></table></div>' +
        (filtered.length > 120 ? '<div class="fold-bar"><span>상위 120개 표시 (전체 ' + filtered.length + '개 — 검색으로 좁혀 보세요)</span></div>' : '') +
      '</div>';
    } else {
      h += '<section class="two-col">' +
        '<div class="sheet"><div class="sheet-head"><h2>미커밋 변경 보유 (<span class="mono">' + dirtyWts.length + '</span>)</h2><span class="sheet-sub">병합·삭제 전 점검 필수</span></div><div class="ledger-list">' +
        dirtyWts.map(function(w){
          return '<div class="ledger-row" data-wt-id="' + esc(w.id) + '"><div class="lr-main"><div class="lr-title">' + esc(w.name) + '</div><div class="lr-meta"><span class="mono">' + esc(w.branch || '(detached)') + '</span> · 수정 ' + w.modified + ', 미추적 ' + w.untracked + '</div></div><span class="st st-verm">' + w.dirty + ' DIRTY</span></div>';
        }).join('') + '</div></div>' +
        '<div class="sheet"><div class="sheet-head"><h2>동일 HEAD 중복 체크아웃 (<span class="mono">' + dupPairs.length + '</span> 커밋)</h2><span class="sheet-sub">불필요한 사본 정리 후보</span></div><div class="ledger-list">' +
        dupPairs.slice(0, 10).map(function(p){
          return '<div class="ledger-row" data-wt-id="' + esc(p.items[0].id) + '"><div class="lr-main"><div class="lr-title">' + p.items.map(function(x){ return esc(x.name); }).join(' ↔ ') + '</div><div class="lr-meta">HEAD <span class="mono">' + esc(p.head) + '</span> · <span class="mono">' + esc(p.items[0].date) + '</span></div></div><span class="st st-cobalt">×' + p.items.length + '</span></div>';
        }).join('') + '</div></div>' +
      '</section>';
      h += '<div class="sheet"><div class="sheet-head"><h3>Detached HEAD 워크트리 (<span class="mono">' + detachedWts.length + '</span>)</h3><button type="button" class="btn-link" id="copyPruneBtn"><span class="mono">git worktree prune --dry-run</span> 복사</button></div>' +
        '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>워크트리</th><th>출처</th><th>HEAD</th><th>상태</th><th>갱신일</th></tr></thead><tbody>' +
        detachedWts.map(function(w){
          return '<tr data-wt-id="' + esc(w.id) + '"><td><strong>' + esc(w.name) + '</strong></td><td class="mono">' + esc(w.group) + '</td><td class="mono nw">' + esc(w.head) + '</td><td>' + statusTag(w) + '</td><td class="mono nw">' + esc(w.date) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }

    el.innerHTML = h;
    el.querySelectorAll('[data-wsub]').forEach(function(b){ b.onclick = function(){ if(state.wtSub !== b.dataset.wsub) clearInspector(); state.wtSub = b.dataset.wsub; renderWorktrees(); }; });
    var sel = el.querySelector('#wtSortSel');
    if(sel) sel.onchange = function(){ state.wtSort = sel.value; renderWorktrees(); };
    var exp = el.querySelector('#expandAllGrps');
    if(exp) exp.onclick = function(){ GROUP_META.forEach(function(g){ state.wtExpandedGroups[g.id] = true; }); renderWorktrees(); };
    el.querySelectorAll('[data-toggle-grp]').forEach(function(b){
      b.onclick = function(){ var gid = b.getAttribute('data-toggle-grp'); state.wtExpandedGroups[gid] = !state.wtExpandedGroups[gid]; renderWorktrees(); };
    });
    el.querySelectorAll('[data-bpre]').forEach(function(b){ b.onclick = function(){ state.branchPrefix = b.getAttribute('data-bpre'); renderWorktrees(); }; });
    el.querySelectorAll('[data-wt-id]').forEach(function(r){
      r.onclick = function(){ var w = WTS.find(function(x){ return x.id === r.getAttribute('data-wt-id'); }); if(w) inspectWorktree(w, true); };
    });
    el.querySelectorAll('[data-br-name]').forEach(function(r){
      r.onclick = function(){ var b = BRS.find(function(x){ return x.name === r.getAttribute('data-br-name'); }); if(b) inspectBranch(b, true); };
    });
    var pruneBtn = el.querySelector('#copyPruneBtn');
    if(pruneBtn) pruneBtn.onclick = function(){ copyText('git worktree prune --dry-run'); };
  }

  // ── VIEW 3: ROADMAP & TASKS ──
  function inspectMilestone(m){
    setRoute('plan/' + encodeURIComponent(m.id));
    state.selectedKey = m.id;
    var neighbors = (RD.tasks || []).filter(function(t){ return (t.links || []).includes(m.id); })
      .map(function(t){ return {id:t.id, label:t.id + ' · ' + t.request.slice(0, 60), jump:'task', type:'태스크'}; });
    inspectGeneric(m.id + ' · ' + m.title, '마일스톤', [['상태', esc(m.status || 'planned')], ['진행률', esc(m.progress || 0) + '%'], ['완료 기준', esc(m.doneWhen || '미기재')]],
      '다음 액션', m.nextAction || '', ['leerness plan list --json'], neighbors, true);
  }
  function inspectTask(t){
    setRoute('tasks/' + encodeURIComponent(t.id));
    state.selectedKey = 'task:' + t.id;
    var links = (t.links || []).map(function(id){
      var plan = (RD.milestones || []).find(function(m){ return m.id === id; });
      return {id:id, label:id + (plan ? ' · ' + plan.title : ''), jump:plan ? 'plan' : 'dec', type:plan ? '마일스톤' : '결정'};
    });
    var paths = Object.values(volById).filter(function(n){ return n !== VOL.root && (n.tasks || []).includes(t.id); });
    paths.sort(function(a,b){ return Number(b.kind === 'file') - Number(a.kind === 'file') || a.rel.localeCompare(b.rel); });
    inspectGeneric(t.id, '하네스 태스크', [['상태', esc(t.status || 'requested')], ['연결 경로', String(paths.length)]],
      '요청 · 증거 · 다음 작업', [t.request, t.evidence && '증거 · ' + t.evidence, t.nextAction && '다음 · ' + t.nextAction, t.updated && '갱신 · ' + t.updated].filter(Boolean).join('\n\n'),
      ['leerness verify-claim ' + shellArg(t.id), 'leerness task list --json'], links.concat(paths.map(function(n){ return {id:n.id,label:n.rel,kind:n.kind}; })), true);
  }
  function renderRoadmap(){
    var el = document.getElementById('view-roadmap');
    var ms = (RD.milestones || []).filter(function(m){ return matchesQuery(m.id + ' ' + m.title + ' ' + m.status + ' ' + m.nextAction); });
    var activeMs = ms.filter(activeMilestone);
    var doneMs = ms.filter(function(m){ return m.status === 'done' || m.status === 'completed'; });
    var shownMs = state.showDoneMilestones ? ms : activeMs;

    var statusOrder = ['in-progress', 'blocked', 'waiting', 'planned', 'requested', 'done', 'completed', 'verified'];
    var filteredTasks = (RD.tasks || []).filter(function(t){
      if(state.taskStatus !== 'all' && (t.status || 'requested') !== state.taskStatus) return false;
      return matchesQuery(t.id + ' ' + t.request + ' ' + t.status);
    });

    var h = '<section class="sheet">' +
      '<div class="sheet-head"><h2><a href="#plan" data-route="plan">마일스톤</a> (활성 ' + activeMs.length + ' · 완료 ' + doneMs.length + ' · 보류·중단 ' + (ms.length - activeMs.length - doneMs.length) + ')</h2>' +
      '<button type="button" class="btn-sec" id="toggleDoneMs">' + (state.showDoneMilestones ? '활성만 보기' : '전체 보기 (' + ms.length + ')') + '</button></div>' +
      '<div class="ledger-list">' +
      shownMs.map(function(m){
        var pg = Math.max(0, Math.min(100, parseInt(m.progress, 10) || 0));
        var isDone = m.status === 'done' || m.status === 'completed';
        return '<div class="ledger-row" data-ms-id="' + esc(m.id) + '">' +
          '<div class="lr-main"><div class="lr-title"><span class="mono">' + esc(m.id) + '</span> · ' + esc(m.title) + '</div>' +
          '<div class="prog-wrap"><div class="prog-track' + (isDone ? ' done' : '') + '"><i style="width:' + Math.min(100, pg) + '%"></i></div><span class="mono">' + pg + '%</span></div>' +
          (m.nextAction ? '<div class="lr-meta">다음: ' + esc(m.nextAction) + '</div>' : '') + '</div>' +
          '<span class="st ' + taskStatusClass(m.status) + '">' + esc(m.status || 'planned') + '</span></div>';
      }).join('') + '</div></section>';

    h += '<section class="sheet">' +
      '<div class="sheet-head"><h3 id="task-ledger"><a href="#tasks" data-route="tasks">태스크 파이프라인</a> (<span class="mono">' + filteredTasks.length + ' / ' + (RD.tasks || []).length + '</span>)</h3>' +
      '<div class="controls"><button type="button" class="chip-btn' + (state.taskStatus === 'all' ? ' on' : '') + '" data-ts="all">전체 (' + (RD.tasks || []).length + ')</button>' +
      statusOrder.filter(function(s){ return tasksByStatus[s]; }).map(function(s){
        return '<button type="button" class="chip-btn' + (state.taskStatus === s ? ' on' : '') + '" data-ts="' + s + '">' + s + ' (' + tasksByStatus[s] + ')</button>';
      }).join('') + '</div></div>' +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>ID</th><th>상태</th><th>요청 내용</th></tr></thead><tbody>' +
      filteredTasks.slice(0, state.taskLimit).map(function(t){
        return '<tr data-row-key="task:' + esc(t.id) + '" data-tk-id="' + esc(t.id) + '" class="' + (state.selectedKey === 'task:' + t.id ? 'sel' : '') + '">' +
          '<td class="mono nw" style="font-weight:700">' + esc(t.id) + '</td>' +
          '<td><span class="st ' + taskStatusClass(t.status) + '">' + esc(t.status || 'requested') + '</span></td>' +
          '<td>' + esc(t.request) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (filteredTasks.length > state.taskLimit ? '<button type="button" class="fold-bar" id="moreTasks">다음 태스크 보기 (' + state.taskLimit + ' / ' + filteredTasks.length + ')</button>' : '') +
      '</section>';

    el.innerHTML = h;
    var more = el.querySelector('#moreTasks');
    if(more) more.onclick = function(){ state.taskLimit += 120; renderRoadmap(); };
    var tbtn = el.querySelector('#toggleDoneMs');
    if(tbtn) tbtn.onclick = function(){ state.showDoneMilestones = !state.showDoneMilestones; renderRoadmap(); };
    el.querySelectorAll('[data-ts]').forEach(function(b){ b.onclick = function(){ state.taskStatus = b.getAttribute('data-ts'); renderRoadmap(); }; });
    el.querySelectorAll('[data-ms-id]').forEach(function(r){
      r.onclick = function(){
        var m = (RD.milestones || []).find(function(x){ return x.id === r.getAttribute('data-ms-id'); });
        if(m) inspectMilestone(m);
      };
    });
    el.querySelectorAll('[data-tk-id]').forEach(function(r){
      r.onclick = function(){
        var t = (RD.tasks || []).find(function(x){ return x.id === r.getAttribute('data-tk-id'); });
        if(t) inspectTask(t);
      };
    });
  }

  // ── VIEW 4: MEMORY, RULES & SKILLS ──
  function renderMemory(){
    var el = document.getElementById('view-memory');
    var h = '<div class="sheet-head" style="background:var(--sheet);border:1px solid var(--line)">' +
      '<div class="subtabs">' +
        '<button type="button" class="subtab' + (state.memSub === 'decisions' ? ' on' : '') + '" data-msub="decisions">결정 기록 (' + DECISIONS.length + ')</button>' +
        '<button type="button" class="subtab' + (state.memSub === 'lessons' ? ' on' : '') + '" data-msub="lessons">영구 교훈 (' + LESSONS.length + ')</button>' +
        '<button type="button" class="subtab' + (state.memSub === 'rules' ? ' on' : '') + '" data-msub="rules">사용자 규칙 (' + RULES.length + ')</button>' +
        '<button type="button" class="subtab' + (state.memSub === 'skills' ? ' on' : '') + '" data-msub="skills">스킬 (' + SKILLS.length + ')</button>' +
      '</div></div>';

    if(state.memSub === 'decisions'){
      var ds = DECISIONS.filter(function(d){ return matchesQuery(d.id + ' ' + d.label + ' ' + JSON.stringify(d.detail || {})); }).slice().reverse();
      h += '<div class="sheet"><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>ID</th><th>날짜</th><th>결정 내용</th></tr></thead><tbody>' +
        ds.map(function(d){
          return '<tr data-row-key="dec:' + esc(d.id) + '" data-dec-id="' + esc(d.id) + '"><td class="mono nw" style="font-weight:700">' + esc(d.id) + '</td><td class="mono nw">' + esc((d.detail && d.detail.date) || '-') + '</td><td>' + esc(d.label) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    } else if(state.memSub === 'lessons'){
      var ls = LESSONS.filter(function(l){ return matchesQuery(l.id + ' ' + l.label + ' ' + JSON.stringify(l.detail || {})); }).slice().reverse();
      h += '<div class="sheet"><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>ID</th><th>태그</th><th>날짜</th><th>교훈</th></tr></thead><tbody>' +
        ls.map(function(l){
          return '<tr data-row-key="les:' + esc(l.id) + '" data-les-id="' + esc(l.id) + '"><td class="mono nw" style="font-weight:700">' + esc(l.id) + '</td><td><span class="st st-amber">' + esc((l.detail && l.detail.tag) || 'general') + '</span></td><td class="mono nw">' + esc((l.detail && l.detail.date) || '-') + '</td><td>' + esc(l.label) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    } else if(state.memSub === 'rules'){
      h += '<div class="sheet"><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>ID</th><th>트리거</th><th>상태</th><th>규칙 내용</th></tr></thead><tbody>' +
        RULES.map(function(r){
          return '<tr data-row-key="rule:' + esc(r.id) + '" data-rule-id="' + esc(r.id) + '"><td class="mono nw" style="font-weight:700">' + esc(r.id) + '</td><td class="mono nw">' + esc((r.detail && r.detail.trigger) || '-') + '</td><td><span class="st st-pine">' + esc(r.status || 'active') + '</span></td><td>' + esc(r.label) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    } else {
      h += '<div class="sheet"><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>스킬</th><th>카테고리</th><th>설명</th></tr></thead><tbody>' +
        SKILLS.map(function(s){
          return '<tr data-row-key="sk:' + esc(s.id) + '" data-sk-id="' + esc(s.id) + '"><td class="mono nw" style="font-weight:700">' + esc(s.label) + '</td><td><span class="st st-cobalt">' + esc((s.detail && s.detail.category) || 'skill') + '</span></td><td>' + esc((s.detail && s.detail.description) || '-') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }

    el.innerHTML = h;
    el.querySelectorAll('[data-msub]').forEach(function(b){ b.onclick = function(){ if(state.memSub !== b.dataset.msub) clearInspector(); state.memSub = b.dataset.msub; renderMemory(); }; });
    el.querySelectorAll('[data-dec-id]').forEach(function(r){
      r.onclick = function(){
        var d = DECISIONS.find(function(x){ return x.id === r.getAttribute('data-dec-id'); });
        if(d){ state.selectedKey = 'dec:' + d.id; inspectGeneric(d.id, '결정 기록', [['날짜', '<span class="mono">' + esc((d.detail && d.detail.date) || '-') + '</span>']], '결정 및 근거', ((d.detail && d.detail.decision) || d.label) + (d.detail && d.detail.reason ? '\n\n이유: ' + d.detail.reason : '') + (d.detail && d.detail.impact ? '\n\n영향: ' + d.detail.impact : ''), ['leerness decision list --json'], [], true); }
      };
    });
    el.querySelectorAll('[data-les-id]').forEach(function(r){
      r.onclick = function(){
        var l = LESSONS.find(function(x){ return x.id === r.getAttribute('data-les-id'); });
        if(l){ state.selectedKey = 'les:' + l.id; inspectGeneric(l.id, '영구 교훈', [['태그', '<span class="mono">' + esc((l.detail && l.detail.tag) || 'general') + '</span>'], ['날짜', '<span class="mono">' + esc((l.detail && l.detail.date) || '-') + '</span>']], '교훈 본문', (l.detail && l.detail.lesson) || l.label, ['leerness lesson list --json'], [], true); }
      };
    });
    el.querySelectorAll('[data-rule-id]').forEach(function(r){
      r.onclick = function(){
        var ru = RULES.find(function(x){ return x.id === r.getAttribute('data-rule-id'); });
        if(ru){ state.selectedKey = 'rule:' + ru.id; inspectGeneric(ru.id, '사용자 영구 규칙', [['트리거', '<span class="mono">' + esc((ru.detail && ru.detail.trigger) || '-') + '</span>'], ['상태', '<span class="mono">' + esc(ru.status || 'active') + '</span>']], '규칙 원문', (ru.detail && ru.detail.rule) || ru.label, ['leerness rule list', 'leerness rule pause ' + shellArg(ru.id)], [], true); }
      };
    });
    el.querySelectorAll('[data-sk-id]').forEach(function(r){
      r.onclick = function(){
        var s = SKILLS.find(function(x){ return x.id === r.getAttribute('data-sk-id'); });
        if(s){ state.selectedKey = 'sk:' + s.id; inspectGeneric(s.label, '설치된 스킬', [['ID', '<span class="mono">' + esc(s.id) + '</span>'], ['분류', '<span class="mono">' + esc((s.detail && s.detail.category) || 'skill') + '</span>'], ['소스 경로', esc(s.detail.source || '미기재')]], '설명', (s.detail && s.detail.description) || '-', ['leerness skill list'], volById['f:' + s.detail.source] ? [volById['f:' + s.detail.source]] : [], true); }
      };
    });
  }

  // ── VIEW 5: OPERATIONS, GATES, DRIFT & TECH ──
  function renderOps(){
    var el = document.getElementById('view-ops');
    var curTech = (TECH && TECH.current) || { languages: [], services: [] };
    var histTech = (TECH && TECH.history) || [];
    var details = [];
    function row(kind, title, fields, note, cmds){
      var index = details.push({kind:kind, title:title, fields:fields, note:note, cmds:cmds}) - 1;
      return ' tabindex="0" data-op="' + index + '" data-row-key="op:' + index + '"';
    }
    function recordSection(title, rows, total){
      var stored = rows.length;
      rows = rows.filter(function(r){ return matchesQuery([r.title, r.meta, r.note].concat(r.fields.flat()).join(' ')); });
      return '<details class="sheet"' + (state.query && rows.length ? ' open' : '') + '><summary class="sheet-head">' + esc(title) + ' (' + rows.length + ((total || stored) > rows.length ? ' / ' + (total || stored) : '') + ')</summary>' +
        (rows.length ? '<div class="ledger-list">' + rows.map(function(r){
          return '<div class="ledger-row" role="button"' + row(title, r.title, r.fields, r.note, r.cmds || []) + '><div class="lr-main"><div class="lr-title">' + esc(r.title) + '</div><div class="lr-meta">' + esc(r.meta || '') + '</div></div></div>';
        }).join('') + '</div>' : '<div class="empty-box">기록 없음</div>') + '</details>';
    }
    var previews = OPS.previews || [];
    var bugfix = OPS.bugfix || [];
    var routing = OPS.routing || [];
    var driftColor = driftLevel === 'critical' ? 'var(--verm)' : (driftLevel === 'attention' ? 'var(--amber)' : 'var(--pine)');

    var h = '<div class="doc-banner"><span><strong>읽기 전용 운영 스냅샷</strong> — 게이트 판정과 토글 변경은 정적 HTML이 아니라 CLI(<code>leerness gate</code> · <code>leerness toggle set</code>)가 수행합니다.</span>' +
      '<div style="display:flex;gap:6px"><button type="button" class="btn-sec" data-copy-cmd="leerness drift check .">드리프트 점검 복사</button><button type="button" class="btn-link" data-copy-cmd="leerness session close .">세션 마감 복사</button></div></div>';

    // Dedicated Drift & Harness Health Band (surfaced explicitly per A2 / PRODUCT.md)
    h += '<section class="sheet">' +
      '<div class="sheet-head"><h2>하네스 드리프트 · 건강 진단</h2><span class="sheet-sub">메인 저장소 기준 · 자동 복구 CLI 지원</span></div>' +
      '<div class="drift-strip">' +
        '<div class="dcell"><span class="dk">드리프트 등급</span><span class="dv" style="color:' + driftColor + '">' + esc(driftKo) + ' (<span class="mono">' + esc(driftLevel) + '</span>)</span><span class="ds">임계치 30점 이하 권장</span></div>' +
        '<div class="dcell"><span class="dk">드리프트 점수</span><span class="dv"><span class="mono">' + driftScore + ' / 100</span></span><span class="ds">핸드오프·진행표 신선도 합산</span></div>' +
        '<div class="dcell"><span class="dk">메인 핸드오프 경과</span><span class="dv" style="color:' + ((OPS.handoffAgeDays || 0) > 5 ? 'var(--amber)' : 'var(--pine)') + '"><span class="mono">' + (OPS.handoffAgeDays != null ? OPS.handoffAgeDays : '-') + '</span>일 전</span><span class="ds">갱신: <span class="mono">leerness session close .</span></span></div>' +
        '<div class="dcell"><span class="dk">보안 · 자격증명 가드</span><span class="dv" style="color:var(--pine)">활성 (문서 가드 제외 <span class="mono">' + guardedDocs + '</span>건)</span><span class="ds">전 문자열 시크릿 마스킹 적용</span></div>' +
      '</div></section>';

    // Feature Toggles Table
    h += '<section class="sheet"><div class="sheet-head"><h3>기능 토글 및 게이트 상태 (<span class="mono">' + togglesOn + '</span> ON / <span class="mono">' + (toggleKeys.length - togglesOn) + '</span> OFF)</h3><span class="sheet-sub">상태 변경은 우측 명령 복사 후 터미널에서 실행</span></div>' +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>상태</th><th>토글 ID</th><th>설명</th><th>전환 명령</th></tr></thead><tbody>' +
      toggleKeys.map(function(id){
        var on = togglesObj[id] !== undefined ? (togglesObj[id] === true) : !(toggleReg[id] && toggleReg[id].defaultOff);
        var m = toggleReg[id] || {};
        var cmd = 'leerness toggle set ' + shellArg(id) + ' ' + (on ? 'off' : 'on');
        return '<tr' + row('기능 토글', id, [['현재 상태', on ? 'ON' : 'OFF'], ['기본값', m.defaultOff ? 'OFF' : 'ON']], m.desc, [cmd]) + '><td><span class="st ' + (on ? 'st-pine' : 'st-mut') + '">' + (on ? 'ON' : 'OFF') + '</span></td>' +
          '<td class="mono nw" style="font-weight:700">' + esc(id) + '</td>' +
          '<td>' + esc(m.desc || '-') + '</td>' +
          '<td class="nw"><button type="button" class="btn-sec" data-copy-cmd="' + esc(cmd) + '">' + esc(on ? 'OFF 명령 복사' : 'ON 명령 복사') + '</button></td></tr>';
      }).join('') + '</tbody></table></div></section>';

    h += '<section class="two-col">' +
      '<div class="sheet"><div class="sheet-head"><h3>기능 미리보기 승인 상태 (<span class="mono">' + previews.length + '</span>)</h3><span class="sheet-sub mono">previews.json</span></div>' +
      (previews.length
        ? '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>ID</th><th>상태</th><th>제목</th></tr></thead><tbody>' +
          previews.map(function(p){
            var cls = p.status === 'approved' ? 'st-pine' : (p.status === 'proposed' || p.status === 'revision-requested' ? 'st-amber' : 'st-mut');
            return '<tr' + row('기능 미리보기', p.id + ' · ' + p.title,
              [['상태', p.status], ['기능', p.features], ['시안', p.mockup], ['수정 요청', p.revisionsCount], ['최근 수정', p.revision], ['갱신일', p.updatedAt]],
              p.design, ['leerness preview show ' + shellArg(p.id)]) + '><td class="mono nw">' + esc(p.id) + '</td><td><span class="st ' + cls + '">' + esc(p.status) + '</span></td><td>' + esc(p.title) + '</td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<div class="empty-box">등록된 미리보기 기록이 없습니다.</div>') +
      '</div>' +
      '<div class="sheet"><div class="sheet-head"><h3>Bugfix Probe 영수증 (<span class="mono">' + bugfix.length + '</span>)</h3><span class="sheet-sub">근본원인 · 형제범위 검증</span></div>' +
      (bugfix.length
        ? '<div class="tbl-scroll"><table class="grid-tbl bug-table"><thead><tr><th>Task</th><th>재현 Probe</th><th>원인</th><th>형제</th></tr></thead><tbody>' +
          bugfix.map(function(b){
            return '<tr' + row('Bugfix Probe', b.id, [['재현', b.repro], ['형제 검사', b.siblingChecked], ['해당 없음 사유', b.siblingNA], ['기준 측정', b.baselineAt], ['검증 시각', b.verifiedAt]],
              b.rootCauseText, ['leerness bugfix list --json']) + '><td class="mono nw">' + esc(b.id) + '</td><td class="mono">' + esc(b.repro) + '</td>' +
              '<td><span class="st st-ko ' + (b.rootCause ? 'st-pine' : 'st-amber') + '">' + (b.rootCause ? '기록' : '미기록') + '</span></td>' +
              '<td><span class="st st-ko ' + (b.siblingScope ? 'st-pine' : 'st-amber') + '">' + (b.siblingScope ? '완료' : '미기록') + '</span></td></tr>';
          }).join('') + '</tbody></table></div>'
        : '<div class="empty-box">등록된 bugfix probe가 없습니다.</div>') +
      '</div></section>';

    h += '<section class="two-col">' +
      '<div class="sheet"><div class="sheet-head"><h3>기술 프로필 · 마이그레이션 이력</h3><button type="button" class="btn-sec" data-copy-cmd="leerness tech"><span class="mono">leerness tech</span> 복사</button></div>' +
      '<div class="ledger-list">' +
      (curTech.languages || []).map(function(l){ return '<div class="ledger-row" role="button"' + row('기술 프로필 · 언어', l.id, [['근거', l.evidence]], '', ['leerness tech']) + '><div class="lr-main"><div class="lr-title">' + esc(l.id) + '</div><div class="lr-meta">' + esc(l.evidence || '자동 감지') + '</div></div><span class="st st-cobalt st-ko">언어</span></div>'; }).join('') +
      (curTech.services || []).map(function(s){ return '<div class="ledger-row" role="button"' + row('기술 프로필 · 서비스', s.id, [['근거', s.evidence]], '', ['leerness tech']) + '><div class="lr-main"><div class="lr-title">' + esc(s.id) + '</div><div class="lr-meta">' + esc(s.evidence || '자동 감지') + '</div></div><span class="st st-pine st-ko">서비스</span></div>'; }).join('') +
      (histTech.length
        ? histTech.slice(-6).reverse().map(function(d){
            var ps = [];
            if((d.addedLanguages || []).length) ps.push('+언어 ' + d.addedLanguages.join(','));
            if((d.removedLanguages || []).length) ps.push('-언어 ' + d.removedLanguages.join(','));
            if((d.addedServices || []).length) ps.push('+서비스 ' + d.addedServices.join(','));
            if((d.removedServices || []).length) ps.push('-서비스 ' + d.removedServices.join(','));
            return '<div class="ledger-row" role="button"' + row('기술 프로필 이력', d.at || '프로필 기록', [['변경', ps]], d.reason, ['leerness tech']) + '><div class="lr-main"><div class="lr-title">' + esc(ps.join(' · ') || '프로필 기록') + '</div><div class="lr-meta mono">' + esc(String(d.at || '').slice(0, 16)) + '</div></div><span class="st st-mut st-ko">이력</span></div>';
          }).join('')
        : '<div class="empty-box">기술 변경 이력이 아직 없습니다.</div>') +
      '</div></div>' +
      '<div class="sheet"><div class="sheet-head"><h3>라우팅 기록 (<span class="mono">' + routing.length + '</span>)</h3><span class="sheet-sub mono">routing-log.json</span></div>' +
      (routing.length
        ? '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>시각</th><th>난이도</th><th>결과</th><th>작업</th></tr></thead><tbody>' +
          routing.map(function(r){ return '<tr' + row('라우팅 기록', r.task, [['시각', r.at], ['난이도', r.tier], ['상태', r.state], ['신뢰도', r.confidence], ['신호', r.signals], ['확정', r.confirmed], ['실행', r.executed], ['거절 사유', r.refusals], ['역할 배정', r.assignments], ['요청', r.requested]], r.reason, []) + '><td class="mono">' + esc((r.at || '-').slice(0,16).replace('T',' ')) + '</td><td class="mono">' + esc(r.tier || '-') + '</td><td><span class="st st-cobalt st-ko">' + esc(r.state) + '</span></td><td>' + esc(r.task) + '</td></tr>'; }).join('') +
          '</tbody></table></div>'
        : '<div class="empty-box">기록된 라우팅 이력이 없습니다.</div>') +
      '</div></section>';

    h += recordSection('사용자 요청', (OPS.requests || []).map(function(r){
      return { title:r.id + ' · ' + r.text, meta:r.status, fields:[['상태', r.status], ['갱신일', r.updatedAt], ['연결 항목', r.links]], note:r.text };
    }), OPS.requestCount);
    var features = (DATA.nodes || []).filter(function(n){ return n.type === 'feature'; });
    h += recordSection('기능 그래프', features.map(function(f){
      var detail = f.detail || {};
      return {title:f.id + ' · ' + f.label, meta:detail.files, fields:[['소스', detail.files], ['선행 기능', detail.dependencies], ['오류 조건', detail.errorModes]], cmds:['leerness feature show ' + shellArg(f.id)]};
    }));
    var c = OPS.claims;
    h += recordSection('완료 주장 기준선', c ? [{title:'claims-baseline.json', meta:c.valid ? '무결성 확인' : '형식 또는 무결성 오류',
      fields:c.valid ? [['기준 태스크',c.before], ['평가',c.evaluated], ['기존 예외',c.exceptions], ['작성일',c.at]] : []}] : []);
    h += recordSection('최근 검수 보고서', (OPS.reviews || []).map(function(r){
      return { title:r.title, meta:r.verdict, fields:[['보고서',r.rel], [r.dated ? '기록 경로 날짜' : '파일 수정일',r.date]], note:r.excerpt || r.verdict };
    }));
    el.innerHTML = h;
    el.querySelectorAll('[data-op]').forEach(function(element){
      function select(){
        var item = details[Number(element.dataset.op)];
        state.selectedKey = element.dataset.rowKey;
        var fields = item.fields.map(function(pair){
          var value = Array.isArray(pair[1]) ? pair[1].join(' · ') : pair[1];
          return [pair[0], esc(value == null || value === '' ? '미기재' : String(value))];
        });
        inspectGeneric(item.title, item.kind, fields, '상세', item.note, item.cmds, [], true);
      }
      element.onclick = function(event){ if(!event.target.closest('[data-copy-cmd]')) select(); };
      element.onkeydown = function(event){
        if(event.target === element && (event.key === 'Enter' || event.key === ' ')){ event.preventDefault(); select(); }
      };
    });
    el.querySelectorAll('[data-copy-cmd]').forEach(function(b){ b.onclick = function(){ copyText(b.getAttribute('data-copy-cmd')); }; });
  }

    // Replace old graph view with Swiss Topographic Folder Volume Treemap + Ontology Relation Overlay
  function volVal(n){
    if(state.volMetric === 'files') return Math.max(1, n.files || 1);
    if(state.volMetric === 'ontology') return Math.max(1, (n.ontCount || 0) + (n.worktrees ? n.worktrees.length * 2 : 0) + 1);
    return Math.max(512, n.bytes || 512);
  }
  function volFmtVal(n){
    if(state.volMetric === 'files') return (n.files || 1) + ' 파일';
    if(state.volMetric === 'ontology') return '연결 ' + ((n.ontCount || 0) + (n.worktrees ? n.worktrees.length : 0));
    return n.bytes >= 1048576 ? ((n.bytes / 1048576).toFixed(2) + ' MB') : (Math.max(1, Math.round(n.bytes / 1024)) + ' KB');
  }

  // True Bruls-Huizing-van Wijk Squarified Treemap layout (0 dependencies)
  function squarify(items, x, y, w, h, gap){
    if(!items.length || w <= 1 || h <= 1) return [];
    var total = items.reduce(function(acc, it){ return acc + it._v; }, 0);
    if(total <= 0) return [];
    var area = w * h;
    var scaled = items.slice().sort(function(a, b){ return b._v - a._v; }).map(function(it){
      return { item: it, a: it._v / total * area };
    });
    var rects = [];
    var rx = x, ry = y, rw = w, rh = h;

    function addRect(item, left, top, width, height){
      // Take the gutter from the allocation. Keep subpixel cells at their true size without forcing a border.
      rects.push({item:item, x:left, y:top, w:Math.min(width, Math.max(2, width - gap)),
        h:Math.min(height, Math.max(2, height - gap)), sliver:width < 2 || height < 2});
    }

    function worst(row, side){
      if(!row.length || side <= 0) return Infinity;
      var s = 0, mx = 0, mn = Infinity;
      for(var i = 0; i < row.length; i++){
        var a = row[i].a; s += a;
        if(a > mx) mx = a; if(a < mn) mn = a;
      }
      var s2 = s * s, w2 = side * side;
      return Math.max((w2 * mx) / s2, s2 / (w2 * mn));
    }
    function layoutRow(row){
      var s = row.reduce(function(acc, r){ return acc + r.a; }, 0);
      if(rw >= rh){
        var colW = s / rh;
        var cy = ry;
        for(var i = 0; i < row.length; i++){
          var ch = row[i].a / colW;
          addRect(row[i].item, rx, cy, colW, ch);
          cy += ch;
        }
        rx += colW; rw -= colW;
      } else {
        var rowH = s / rw;
        var cx = rx;
        for(var j = 0; j < row.length; j++){
          var cw = row[j].a / rowH;
          addRect(row[j].item, cx, ry, cw, rowH);
          cx += cw;
        }
        ry += rowH; rh -= rowH;
      }
    }

    var row = [];
    for(var idx = 0; idx < scaled.length; idx++){
      var next = scaled[idx];
      var side = Math.min(rw, rh);
      if(!row.length || worst(row.concat([next]), side) <= worst(row, side)){
        row.push(next);
      } else {
        layoutRow(row);
        row = [next];
      }
    }
    if(row.length) layoutRow(row);
    return rects;
  }

  function inspectVolumeNode(node, openDrawer){
    if(!node) return;
    state.selectedKey = node.id;
    if(volById[node.id]) state.volSelectedId = node.id;
    if(fsById[node.id] || volById[node.id]) state.treeSelectedId = node.id;
    state.selectedItem = { kind: 'volume', data: node };
    document.getElementById('inspTitle').textContent = node.name;
    var kindLabel = node.kind === 'dir' ? (node.isLiteral ? '실제 폴더' : '폴더 · 모듈') : '파일';
    document.getElementById('inspSub').textContent = kindLabel + ' · ' + node.rel;

    var isLiteralNode = !!node.isLiteral;
    var parentNode = isLiteralNode
      ? (fsById[fsParent[node.id]] || FS_ROOT)
      : (volById[volParent[node.id]] || VOL.root);
    var rootTotal = (VOL.root && VOL.root.bytes) || 1;
    var pct = parentNode && parentNode.bytes ? ((node.bytes / parentNode.bytes) * 100).toFixed(1) : '100.0';
    var repoPct = ((node.bytes / rootTotal) * 100).toFixed(1);
    var relLookupId = isLiteralNode && node.kind === 'dir' ? ('d:' + node.rel) : node.id;
    var rels = (VOL.relations || []).filter(function(r){ return r.source === relLookupId || r.target === relLookupId; })
      .sort(function(a, b){ return b.weight - a.weight; });
    var cmds = [
      'git log -n 5 --oneline -- ' + shellArg(node.rel === '.' ? '.' : node.rel.replace(/\/$/, '')),
      'leerness audit .'
    ];

    var h = '';
    if(node.dirtyWorktreeCount > 0){
      h += '<div class="insp-warn">미커밋 변경(DIRTY) 워크트리 ' + node.dirtyWorktreeCount + '곳 · 수정 파일 ' + node.dirtyFileCount + '개</div>';
    }
    var scaleVal = node.kind === 'dir'
      ? ((node.dirCount ? ('하위폴더 <span class="mono">' + node.dirCount + '</span> · ') : '') + '파일 <span class="mono">' + (node.files || 1) + '</span>개 · 코드 <span class="mono">' + (node.lines || 0).toLocaleString() + '</span>줄')
      : ('코드 <span class="mono">' + (node.lines || 0).toLocaleString() + '</span>줄' + (node.ext ? ' · <span class="mono">' + esc(node.ext) + '</span>' : ''));
    h += '<dl class="kv">' +
      '<dt>코드 부피</dt><dd><span class="mono">' + fmtSize(node.bytes) + '</span> (상위 폴더 내 <span class="mono">' + pct + '%</span> · 전체 <span class="mono">' + repoPct + '%</span>)</dd>' +
      '<dt>규모</dt><dd>' + scaleVal + '</dd>' +
      '<dt>온톨로지</dt><dd>태스크 <span class="mono">' + (node.tasks || []).length + '</span> · 결정 <span class="mono">' + (node.decisions || []).length + '</span> · 교훈 <span class="mono">' + (node.lessons || []).length + '</span></dd>' +
      '<dt>워크트리</dt><dd>연관 <span class="mono">' + (node.worktrees || []).length + '</span>곳 (dirty <span class="mono">' + (node.dirtyWorktreeCount || 0) + '</span>)</dd>' +
      '</dl>';

    // Cross-view navigation actions (Volume <-> Hierarchy Tree + Drill-down)
    var navBtns = [];
    if(state.view === 'volume' && node.kind === 'dir' && node.children && node.children.length){
      navBtns.push('<button type="button" class="btn-link" style="flex:1" data-drill-vol="' + esc(node.id) + '">폴더 들어가기 (' + node.children.length + ')</button>');
    }
    if(state.view === 'tree'){
      navBtns.push('<button type="button" class="btn-link" style="flex:1" data-jump-vol-id="' + esc(node.id) + '">부피트리에서 위치 보기 →</button>');
    } else {
      navBtns.push('<button type="button" class="btn-sec" style="flex:1" data-jump-tree-id="' + esc(node.id) + '">계층 트리에서 보기 →</button>');
    }
    if(navBtns.length){
      h += '<div style="display:flex;gap:6px;flex-wrap:wrap">' + navBtns.join('') + '</div>';
    }

    if(node.kind === 'file' && ((node.reqs && node.reqs.length) || (node.usedBy && node.usedBy.length))){
      if(node.reqs && node.reqs.length){
        h += '<div class="insp-sec"><h3>참조하는 모듈 (requires · <span class="mono">' + node.reqs.length + '</span>)</h3><div class="insp-links">' +
          node.reqs.slice(0, 8).map(function(fp){
            return '<button type="button" class="ilink" data-jump-dep-file="' + esc(fp) + '"><span class="mono">→ ' + esc(fp) + '</span><span class="st st-cobalt">req</span></button>';
          }).join('') + '</div></div>';
      }
      if(node.usedBy && node.usedBy.length){
        h += '<div class="insp-sec"><h3>이 파일을 참조함 (required by · <span class="mono">' + node.usedBy.length + '</span>)</h3><div class="insp-links">' +
          node.usedBy.slice(0, 8).map(function(fp){
            return '<button type="button" class="ilink" data-jump-dep-file="' + esc(fp) + '"><span class="mono">← ' + esc(fp) + '</span><span class="st st-mut">caller</span></button>';
          }).join('') + '</div></div>';
      }
    }

    if(node.worktrees && node.worktrees.length){
      h += '<div class="insp-sec"><h3>이 경로를 수정한 워크트리 (<span class="mono">' + node.worktrees.length + '</span>)</h3><div class="insp-links">' +
        node.worktrees.slice(0, 6).map(function(w){
          return '<button type="button" class="ilink" data-jump-wt="' + esc(w.id) + '"><span>' + esc(w.name) + ' <span style="color:var(--mut)">' + esc(w.branch) + '</span></span>' +
            (w.dirty ? '<span class="st st-verm">DIRTY</span>' : '<span class="st st-pine">ACTIVE</span>') + '</button>';
        }).join('') + '</div></div>';
    }

    if(rels.length){
      var relKindKo = { require: '의존', task: '태스크', decision: '결정', worktree: '공편집' };
      var relKindCls = { require: 'st-cobalt', task: 'st-pine', decision: 'st-amber', worktree: 'st-verm' };
      h += '<div class="insp-sec"><h3>온톨로지 · 모듈 연결 관계 (<span class="mono">' + rels.length + '</span>)</h3><div class="insp-links">' +
        rels.slice(0, 8).map(function(r){
          var otherId = r.source === relLookupId ? r.target : r.source;
          var other = volById[otherId];
          var dirArrow = r.kind === 'require' ? (r.source === relLookupId ? '→ ' : '← ') : '↔ ';
          return '<button type="button" class="ilink" data-jump-vol-id="' + esc(otherId) + '">' +
            '<span>' + dirArrow + esc(other ? other.name : otherId) + '</span>' +
            '<span class="st st-ko ' + (relKindCls[r.kind] || 'st-mut') + '">' + esc(relKindKo[r.kind] || r.kind) + ' <span class="mono">×' + r.weight + '</span></span></button>';
        }).join('') + '</div></div>';
    }

    if((node.tasks && node.tasks.length) || (node.decisions && node.decisions.length)){
      h += '<div class="insp-sec"><h3>연결된 하네스 기억 · 태스크</h3><div class="insp-links">' +
        (node.tasks || []).slice(0, 4).map(function(tid){
          var t = (RD.tasks || []).find(function(x){ return x.id === tid; });
          return '<button type="button" class="ilink" data-jump-task="' + esc(tid) + '"><span><span class="mono">' + esc(tid) + '</span>' + (t ? ' · ' + esc(t.request).slice(0, 28) : '') + '</span><span class="st st-cobalt st-ko">태스크</span></button>';
        }).join('') +
        (node.decisions || []).slice(0, 3).map(function(did){
          var d = DECISIONS.find(function(x){ return x.id === did; });
          return '<button type="button" class="ilink" data-jump-dec="' + esc(did) + '"><span><span class="mono">' + esc(did) + '</span>' + (d ? ' · ' + esc(d.label).slice(0, 28) : '') + '</span><span class="st st-amber st-ko">결정</span></button>';
        }).join('') + '</div></div>';
    }

    h += renderCliBlock(cmds);
    var body = document.getElementById('inspBody');
    body.innerHTML = h;
    bindInspectorActions(body, cmds);
    highlightSelectedRows();
    if(openDrawer && window.innerWidth <= 1240) openInspectorDrawer();
  }

  function renderVolume(){
    var el = document.getElementById('view-volume');
    var curId = state.volPath[state.volPath.length - 1] || 'd:.';
    var curNode = volById[curId] || VOL.root;
    var atRoot = curId === 'd:.';

    // Breadcrumb trail
    var crumbHtml = state.volPath.map(function(id, idx){
      var n = volById[id];
      var lbl = n ? n.name : id;
      var isLast = idx === state.volPath.length - 1;
      return (idx > 0 ? '<span class="crumb-sep">/</span>' : '') +
        (isLast
          ? '<span class="crumb-cur">' + esc(lbl) + '</span>'
          : '<button type="button" class="crumb-btn" data-crumb-idx="' + idx + '">' + esc(lbl) + '</button>');
    }).join('');

    var h = '<div class="vol-bar">' +
      '<div class="vol-crumbs">' + crumbHtml +
        (!atRoot ? ' <button type="button" class="btn-sec" id="volUpBtn" style="margin-left:6px">상위로</button>' : '') +
      '</div>' +
      '<div class="vol-controls">' +
        '<div class="subtabs" role="group" aria-label="부피 크기 기준">' +
          '<button type="button" class="subtab' + (state.volMetric === 'bytes' ? ' on' : '') + '" data-vm="bytes">용량 (KB)</button>' +
          '<button type="button" class="subtab' + (state.volMetric === 'files' ? ' on' : '') + '" data-vm="files">파일 수</button>' +
          '<button type="button" class="subtab' + (state.volMetric === 'ontology' ? ' on' : '') + '" data-vm="ontology">온톨로지 밀도</button>' +
        '</div>' +
        '<button type="button" class="btn-sec" id="volToTreeBtn">계층 트리로 보기</button>' +
      '</div></div>';

    h += '<div class="vol-layer-bar">' +
      '<div class="vol-layers">' +
        '<button type="button" class="layer-btn ' + (state.volLayers.require ? 'on' : 'off') + '" data-vl="require"><span class="layer-sw" style="background:var(--cobalt)"></span>모듈 의존 (require)</button>' +
        '<button type="button" class="layer-btn ' + (state.volLayers.ontology ? 'on' : 'off') + '" data-vl="ontology"><span class="layer-sw dash" style="color:var(--pine)"></span>태스크 · 결정 온톨로지</button>' +
        '<button type="button" class="layer-btn ' + (state.volLayers.worktree ? 'on' : 'off') + '" data-vl="worktree"><span class="layer-sw" style="background:var(--verm)"></span>워크트리 변경 히트</button>' +
      '</div>' +
      '<div class="vol-summary">현재 범위: <span class="mono">' + (curNode.files || 0) + '</span>파일 · <span class="mono">' + kb(curNode.bytes) + '</span> · <span class="mono">' + (curNode.lines || 0).toLocaleString() + '</span>줄</div>' +
    '</div>';

    h += '<div class="vol-stage-wrap">' +
      '<div class="vol-stage" id="volStage"></div>' +
      '<div class="vol-tip" id="volTip"></div>' +
    '</div>';

    h += '<div class="vol-foot">' +
      '<span>클릭: 우측 인스펙터 상세 + 연결선 집중 · 더블클릭: 폴더 드릴다운 · 호버: 관계 미리보기</span>' +
      '<span>' + (state.volSelectedId && volById[state.volSelectedId] ? '선택: <strong class="mono">' + esc(volById[state.volSelectedId].name) + '</strong>' : (VOL.partialLines ? '일부 파일의 줄 수·의존 관계만 집계' : '상위 관계 연결선 자동 표시 중')) + '</span>' +
    '</div>';

    // Compact sortable parcel inventory table below the treemap for accessibility & keyboard scanning
    var childList = (curNode.children || []).filter(function(c){ return matchesQuery(c.name + ' ' + c.rel); });
    childList.sort(function(a,b){
      return (state.volSort === 'name' ? 0 : b[state.volSort] - a[state.volSort]) || a.name.localeCompare(b.name);
    });
    h += '<section class="vol-rel-table">' +
      '<div class="sheet-head"><h3>하위 폴더 · 파일 부피 색인 (<span class="mono">' + childList.length + '</span>)</h3><select id="volSort" class="sort-sel" aria-label="부피 색인 정렬"><option value="bytes">용량순</option><option value="files">파일 수순</option><option value="name">이름순</option></select></div>' +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>이름 / 경로</th><th>용량</th><th>파일 · 코드줄</th><th>온톨로지 연결</th><th>워크트리 활동</th></tr></thead><tbody>' +
      childList.slice(0, 40).map(function(c){
        return '<tr data-vol-row="' + esc(c.id) + '" class="' + (state.volSelectedId === c.id ? 'sel' : '') + '">' +
          '<td><strong>' + esc(c.name) + '</strong><span class="wt-sub mono">' + esc(c.rel) + '</span></td>' +
          '<td class="mono nw">' + fmtSize(c.bytes) + '</td>' +
          '<td class="mono nw">' + (c.files || 1) + 'f · ' + (c.lines || 0).toLocaleString() + 'L</td>' +
          '<td><span class="st st-cobalt st-ko">태스크 <span class="mono">' + (c.tasks || []).length + '</span></span>' +
            ((c.decisions || []).length ? '<span class="st st-amber st-ko">결정 <span class="mono">' + c.decisions.length + '</span></span>' : '') + '</td>' +
          '<td>' + (c.dirtyFileCount > 0 ? '<span class="st st-verm">' + c.dirtyFileCount + ' DIRTY</span>' : '') +
            ((c.worktrees || []).length ? '<span class="st st-pine st-ko">연관 <span class="mono">' + c.worktrees.length + '</span></span>' : '<span style="color:var(--mut)">-</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';

    el.innerHTML = h;

    var sort = el.querySelector('#volSort');
    sort.value = state.volSort;
    sort.onchange = function(){ state.volSort = sort.value; renderVolume(); };
    // Bind toolbar controls
    el.querySelectorAll('[data-crumb-idx]').forEach(function(b){
      b.onclick = function(){ state.volPath = state.volPath.slice(0, Number(b.getAttribute('data-crumb-idx')) + 1); state.volSelectedId = null; renderVolume(); };
    });
    var upBtn = el.querySelector('#volUpBtn');
    if(upBtn) upBtn.onclick = function(){ if(state.volPath.length > 1){ state.volPath.pop(); state.volSelectedId = null; renderVolume(); } };
    el.querySelectorAll('[data-vm]').forEach(function(b){ b.onclick = function(){ state.volMetric = b.getAttribute('data-vm'); renderVolume(); }; });
    var v2t = el.querySelector('#volToTreeBtn');
    if(v2t) v2t.onclick = function(){
      if(state.volSelectedId) jumpToTreeNode(state.volSelectedId);
      else switchView('tree');
    };
    el.querySelectorAll('[data-vl]').forEach(function(b){
      b.onclick = function(){ var k = b.getAttribute('data-vl'); state.volLayers[k] = !state.volLayers[k]; renderVolume(); };
    });
    el.querySelectorAll('[data-vol-row]').forEach(function(tr){
      tr.onclick = function(){
        var n = volById[tr.getAttribute('data-vol-row')];
        if(n){ inspectVolumeNode(n, true); drawVolumeTreemap(); }
      };
      tr.ondblclick = function(){
        var n = volById[tr.getAttribute('data-vol-row')];
        if(n && n.kind === 'dir' && n.children && n.children.length){ state.volPath = volAncestors(n.id); state.volSelectedId = null; renderVolume(); }
      };
    });

    drawVolumeTreemap();
  }

  function drawVolumeTreemap(){
    var stage = document.getElementById('volStage');
    var tip = document.getElementById('volTip');
    if(!stage) return;
    var W = stage.clientWidth;
    var H = stage.clientHeight;
    if(W < 20 || H < 20) return;

    var curId = state.volPath[state.volPath.length - 1] || 'd:.';
    var curNode = volById[curId] || VOL.root;
    var atRoot = curId === 'd:.';
    var children = (curNode.children || []).filter(function(c){ return matchesQuery(c.name + ' ' + c.rel); });
    if(!children.length){
      stage.innerHTML = '<div class="empty-box" style="height:100%;justify-content:center"><div>검색 조건에 일치하는 폴더·파일이 없습니다.</div></div>';
      return;
    }

    var centroids = Object.create(null);
    var tileNodes = [];
    var domHtml = '';

    if(atRoot){
      // 2-level nested Swiss Cadastral Sector layout: top folders as sectors, sub-groups/top files squarified inside!
      var topItems = children.map(function(c){ return Object.assign({}, c, { _v: volVal(c) }); });
      var sectorRects = squarify(topItems, 4, 4, W - 8, H - 8, 3);
      sectorRects.forEach(function(sr){
        var sec = sr.item;
        var sx = sr.x, sy = sr.y, sw = sr.w, sh = sr.h;
        centroids[sec.id] = { x: sx + sw / 2, y: sy + sh / 2 };
        var isSecSel = state.volSelectedId === sec.id;
        domHtml += '<div class="vol-sector' + (sr.sliver ? ' vol-sliver' : '') + '" data-vol-sec="' + esc(sec.id) + '" style="left:' + sx + 'px;top:' + sy + 'px;width:' + sw + 'px;height:' + sh + 'px">';
        domHtml += '<div class="vol-sector-hdr' + (isSecSel ? ' sel' : '') + '" data-vol-click="' + esc(sec.id) + '" data-vol-dbl="' + esc(sec.id) + '">' +
          '<span style="overflow:hidden;text-overflow:ellipsis">' + esc(sec.name) + '</span>' +
          '<span class="vs-meta">' + esc(volFmtVal(sec)) + (sec.dirtyFileCount && state.volLayers.worktree ? ' · ' + sec.dirtyFileCount + 'D' : '') + '</span></div>';

        // Child coordinates start inside the sector's 1px border. Reserve its header and a 2px inset.
        var innerH = sh - 2 - 25 - 2;
        var innerW = sw - 2 - 4;
        if(innerH >= 22 && innerW >= 32 && sec.children && sec.children.length){
          var subs = sec.children.slice(0, 12).map(function(ch){ return Object.assign({}, ch, { _v: volVal(ch) }); });
          var subRects = squarify(subs, 2, 25, innerW, innerH, 2);
          subRects.forEach(function(tr){
            var t = tr.item;
            var tx = tr.x, ty = tr.y, tw = tr.w, th = tr.h;
            centroids[t.id] = { x: sx + 1 + tx + tw / 2, y: sy + 1 + ty + th / 2 };
            tileNodes.push(t);
            var heatCls = '';
            if(state.volLayers.worktree){
              if(t.dirtyFileCount > 0) heatCls = ' heat-dirty';
              else if(t.worktrees && t.worktrees.length) heatCls = ' heat-wt';
            }
            var showName = tw >= 54 && th >= 26;
            var showSub = tw >= 66 && th >= 44;
            var showBadges = tw >= 78 && th >= 62;
            domHtml += '<div class="vol-tile' + (tr.sliver ? ' vol-sliver' : '') + heatCls + (state.volSelectedId === t.id ? ' sel' : '') + '" data-vol-tile="' + esc(t.id) + '" data-vol-click="' + esc(t.id) + '"' + (t.kind === 'dir' ? ' data-vol-dbl="' + esc(t.id) + '"' : '') + ' style="left:' + tx + 'px;top:' + ty + 'px;width:' + tw + 'px;height:' + th + 'px">';
            if(showName) domHtml += '<div><div class="vt-name">' + esc(t.name) + '</div>' + (showSub ? '<div class="vt-sub">' + esc(volFmtVal(t)) + (t.files > 1 ? ' · ' + t.files + 'f' : '') + '</div>' : '') + '</div>';
            if(showBadges){
              var bd = '';
              if(state.volLayers.worktree && t.dirtyFileCount > 0) bd += '<span class="vt-pill vp-verm">' + t.dirtyFileCount + ' DIRTY</span>';
              else if(state.volLayers.worktree && t.worktrees && t.worktrees.length) bd += '<span class="vt-pill vp-cob">WT ' + t.worktrees.length + '</span>';
              if(state.volLayers.ontology && t.ontCount > 0) bd += '<span class="vt-pill vp-pine">연결 ' + t.ontCount + '</span>';
              if(bd) domHtml += '<div class="vt-badges">' + bd + '</div>';
            }
            domHtml += '</div>';
          });
        }
        domHtml += '</div>';
      });
    } else {
      // Drilled-in folder view: flat high-clarity squarified tiles of sub-groups or individual files!
      var flatItems = children.slice(0, 48).map(function(c){ return Object.assign({}, c, { _v: volVal(c) }); });
      var flatRects = squarify(flatItems, 4, 4, W - 8, H - 8, 3);
      flatRects.forEach(function(tr){
        var t = tr.item;
        var tx = tr.x, ty = tr.y, tw = tr.w, th = tr.h;
        centroids[t.id] = { x: tx + tw / 2, y: ty + th / 2 };
        tileNodes.push(t);
        var heatCls = '';
        if(state.volLayers.worktree){
          if(t.dirtyFileCount > 0) heatCls = ' heat-dirty';
          else if(t.worktrees && t.worktrees.length) heatCls = ' heat-wt';
        }
        var showName = tw >= 56 && th >= 26;
        var showSub = tw >= 70 && th >= 46;
        var showBadges = tw >= 84 && th >= 64;
        domHtml += '<div class="vol-tile' + (tr.sliver ? ' vol-sliver' : '') + heatCls + (state.volSelectedId === t.id ? ' sel' : '') + '" data-vol-tile="' + esc(t.id) + '" data-vol-click="' + esc(t.id) + '"' + (t.kind === 'dir' ? ' data-vol-dbl="' + esc(t.id) + '"' : '') + ' style="left:' + tx + 'px;top:' + ty + 'px;width:' + tw + 'px;height:' + th + 'px">';
        if(showName) domHtml += '<div><div class="vt-name">' + esc(t.name) + (t.kind === 'dir' ? '/' : '') + '</div>' + (showSub ? '<div class="vt-sub">' + esc(volFmtVal(t)) + ' · ' + (t.lines || 0) + 'L</div>' : '') + '</div>';
        if(showBadges){
          var bd = '';
          if(state.volLayers.worktree && t.dirtyFileCount > 0) bd += '<span class="vt-pill vp-verm">' + t.dirtyFileCount + ' DIRTY</span>';
          else if(state.volLayers.worktree && t.worktrees && t.worktrees.length) bd += '<span class="vt-pill vp-cob">WT ' + t.worktrees.length + '</span>';
          if(state.volLayers.ontology && t.ontCount > 0) bd += '<span class="vt-pill vp-pine">연결 ' + t.ontCount + '</span>';
          if(bd) domHtml += '<div class="vt-badges">' + bd + '</div>';
        }
        domHtml += '</div>';
      });
    }

    // Build SVG Ontology & Dependency Arc Overlay
    var focusId = state.volHoverId || state.volSelectedId;
    var activeRels = (VOL.relations || []).filter(function(r){
      if(!centroids[r.source] || !centroids[r.target]) return false;
      if(r.kind === 'require' && !state.volLayers.require) return false;
      if((r.kind === 'task' || r.kind === 'decision') && !state.volLayers.ontology) return false;
      if(r.kind === 'worktree' && !state.volLayers.worktree) return false;
      if(focusId) return r.source === focusId || r.target === focusId;
      // Resting state: keep map ultra-clean with top cross-folder/subgroup links only
      return atRoot ? (r.source.indexOf('/') < 0 && r.target.indexOf('/') < 0) : true;
    }).sort(function(a, b){ return b.weight - a.weight; }).slice(0, focusId ? 14 : 9);

    var relatedIds = Object.create(null);
    if(focusId){
      relatedIds[focusId] = true;
      activeRels.forEach(function(r){ relatedIds[r.source] = true; relatedIds[r.target] = true; });
    }

    var arcColor = { require: '#1d5fa7', task: '#216e4e', decision: '#9e5a08', worktree: '#c83e2b' };
    var arcKo = { require: '의존', task: '태스크', decision: '결정', worktree: '공편집' };
    var svg = '<svg class="vol-arcs-svg" viewBox="0 0 ' + W + ' ' + H + '">';
    svg += '<defs><marker id="arrCob" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L7 4 L0 7 Z" fill="#1d5fa7"/></marker></defs>';

    var labelBoxes = [];
    var labelSvg = '';
    activeRels.forEach(function(r, idx){
      var a = centroids[r.source], b = centroids[r.target];
      var dx = b.x - a.x, dy = b.y - a.y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
      var bend = Math.min(64, dist * 0.22) * (idx % 2 === 0 ? 1 : -1);
      var mx = (a.x + b.x) / 2 - (dy / dist) * bend;
      var my = (a.y + b.y) / 2 + (dx / dist) * bend;
      var col = arcColor[r.kind] || '#1d5fa7';
      var sw = focusId ? Math.min(3, 1.3 + Math.log2(r.weight + 1) * 0.45) : Math.min(2.2, 1.1 + Math.log2(r.weight + 1) * 0.3);
      var dash = (r.kind === 'task' || r.kind === 'decision') ? ' stroke-dasharray="5 3"' : '';
      var mk = r.kind === 'require' ? ' marker-end="url(#arrCob)"' : '';
      svg += '<path d="M' + Math.round(a.x) + ' ' + Math.round(a.y) + ' Q' + Math.round(mx) + ' ' + Math.round(my) + ' ' + Math.round(b.x) + ' ' + Math.round(b.y) + '" fill="none" stroke="' + col + '" stroke-width="' + sw.toFixed(1) + '" opacity="' + (focusId ? '0.86' : '0.46') + '"' + dash + mk + '/>';
      svg += '<circle cx="' + Math.round(a.x) + '" cy="' + Math.round(a.y) + '" r="3" fill="' + col + '" opacity="' + (focusId ? '0.9' : '0.55') + '"/>';
      if(focusId && labelBoxes.length < 4){
        // Midpoint pill label on focused arcs (generous width for Korean UI sans!)
        var lx = Math.round(0.25 * a.x + 0.5 * mx + 0.25 * b.x);
        var ly = Math.round(0.25 * a.y + 0.5 * my + 0.25 * b.y);
        var tag = (arcKo[r.kind] || r.kind) + ' ×' + r.weight;
        var tw = tag.length * 8.4 + 16;
        lx = Math.max(tw / 2 + 2, Math.min(W - tw / 2 - 2, lx));
        ly = Math.max(11, Math.min(H - 11, ly));
        if(labelBoxes.some(function(box){ return Math.abs(lx - box.x) < (tw + box.w) / 2 + 4 && Math.abs(ly - box.y) < 22; })) return;
        labelBoxes.push({x:lx, y:ly, w:tw});
        labelSvg += '<rect class="arc-label" x="' + Math.round(lx - tw / 2) + '" y="' + (ly - 9) + '" width="' + Math.round(tw) + '" height="18" rx="2" fill="#fcfbf8" stroke="' + col + '" stroke-width="1"/>';
        labelSvg += '<text x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + col + '" font-family="Pretendard,Malgun Gothic,sans-serif">' + esc(tag) + '</text>';
      }
    });
    svg += labelSvg + '</svg>';

    stage.innerHTML = domHtml + svg;

    // Apply focus dimming/highlighting (keep selected sector's own child tiles bright!)
    if(focusId && centroids[focusId]){
      stage.querySelectorAll('[data-vol-tile]').forEach(function(elTile){
        var id = elTile.getAttribute('data-vol-tile');
        if(id === focusId || volParent[id] === focusId) return;
        if(relatedIds[id] || relatedIds[volParent[id]]) elTile.classList.add('rel-hi');
        else elTile.classList.add('dim');
      });
    }

    // Bind clicks, double-clicks, and hover tooltip (suppress synthetic mouseenter right after click redraw)
    stage.querySelectorAll('[data-vol-click]').forEach(function(elm){
      var id = elm.getAttribute('data-vol-click');
      var node = volById[id];
      if(!node) return;
      elm.addEventListener('click', function(ev){
        ev.stopPropagation();
        window._volTipMute = Date.now() + 300;
        tip.classList.remove('show');
        inspectVolumeNode(node, true);
        drawVolumeTreemap();
      });
      elm.addEventListener('mouseenter', function(ev){
        if(Date.now() < (window._volTipMute || 0)) return;
        tip.innerHTML = '<strong>' + esc(node.name) + '</strong>' +
          '<div class="m">' + esc(node.rel) + ' · ' + kb(node.bytes) + ' · ' + (node.files || 1) + 'f · ' + (node.lines || 0).toLocaleString() + 'L</div>' +
          '<div>온톨로지 연결 ' + (node.ontCount || 0) + ' · 워크트리 ' + (node.worktrees || []).length + '곳' + (node.dirtyFileCount ? ' (DIRTY ' + node.dirtyFileCount + ')' : '') + '</div>';
        var sr = stage.getBoundingClientRect();
        var nr = elm.getBoundingClientRect();
        var left = Math.max(8, Math.min(sr.width - 295, nr.left - sr.left + 10));
        var top = Math.max(6, Math.min(sr.height - 76, nr.top - sr.top + 8));
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
        tip.classList.add('show');
      });
      elm.addEventListener('mouseleave', function(){ tip.classList.remove('show'); });
    });
    stage.querySelectorAll('[data-vol-dbl]').forEach(function(elm){
      var id = elm.getAttribute('data-vol-dbl');
      var node = volById[id];
      if(!node || node.kind !== 'dir' || !node.children || !node.children.length) return;
      elm.addEventListener('dblclick', function(ev){
        ev.stopPropagation();
        state.volPath = volAncestors(node.id);
        state.volSelectedId = null;
        renderVolume();
      });
    });
  }

  // ── VIEW 4: FOLDER & FILE HIERARCHY TREE EXPLORER ──
  function fmtSize(bytes){
    var b = bytes || 0;
    if(b < 1024) return b + ' B';
    if(b < 1048576) return (b < 10240 ? (b / 1024).toFixed(1) : Math.round(b / 1024)) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  }
  function fmtLoc(n){
    var v = n || 0;
    if(v >= 10000) return (v / 1000).toFixed(1) + 'K L';
    return v.toLocaleString() + ' L';
  }
  function fileIconFor(node){
    var nm = String(node.name || '').toLowerCase();
    if(/\.(js|mjs|cjs|ts|tsx|sh|ps1)$/.test(nm)) return ICONS.fileCode;
    if(/\.(md|txt)$/.test(nm)) return ICONS.fileDoc;
    return ICONS.fileCfg;
  }
  function treeNodePassesFilter(f){
    if(state.treeFilter === 'wt') return (f.worktrees && f.worktrees.length > 0) || f.dirtyFileCount > 0;
    if(state.treeFilter === 'ont') return ((f.tasks && f.tasks.length) || (f.decisions && f.decisions.length) || (f.lessons && f.lessons.length) || (f.bugfix && f.bugfix.length)) > 0;
    if(state.treeFilter === 'js') return /\.(js|mjs|cjs)$/i.test(f.name || '');
    if(state.treeFilter === 'md') return /\.md$/i.test(f.name || '');
    return true;
  }
  function sortTreeChildren(arr){
    var list = arr.slice();
    if(state.treeSort === 'bytes'){
      list.sort(function(a, b){ return (b.bytes - a.bytes) || a.name.localeCompare(b.name); });
    } else if(state.treeSort === 'lines'){
      list.sort(function(a, b){ return (b.lines - a.lines) || (b.bytes - a.bytes); });
    } else if(state.treeSort === 'ont'){
      list.sort(function(a, b){
        var sa = (a.ontCount || 0) + (a.worktrees ? a.worktrees.length * 2 : 0) + (a.dirtyFileCount || 0) * 5;
        var sb = (b.ontCount || 0) + (b.worktrees ? b.worktrees.length * 2 : 0) + (b.dirtyFileCount || 0) * 5;
        return (sb - sa) || (b.bytes - a.bytes);
      });
    } else {
      list.sort(function(a, b){
        if(a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    }
    return list;
  }

  function truncStr(s, maxChars){
    var str = String(s || '');
    return str.length > maxChars ? (str.slice(0, maxChars - 1) + '…') : str;
  }

  function renderTree(){
    var el = document.getElementById('view-tree');
    var isLiteral = state.treeMode === 'literal';
    var isNodeView = state.treeView !== 'list';
    var rootNode = isLiteral ? FS_ROOT : VOL.root;
    var activeFilter = state.treeFilter !== 'all' || !!state.query;

    // Pre-compute visible subtree filtering (returns matched descendant count)
    var matchCache = Object.create(null);
    function filterTree(node){
      if(node.kind === 'file'){
        var ok = treeNodePassesFilter(node) && matchesQuery(node.name + ' ' + node.rel);
        matchCache[node.id] = ok ? 1 : 0;
        return matchCache[node.id];
      }
      var dirNameHit = state.treeFilter === 'all' && state.query && matchesQuery(node.name + ' ' + node.rel);
      var sum = 0;
      (node.children || []).forEach(function(ch){
        if(dirNameHit){
          matchCache[ch.id] = ch.files || 1;
          sum += ch.files || 1;
        } else {
          sum += filterTree(ch);
        }
      });
      matchCache[node.id] = sum;
      return sum;
    }
    var totalMatched = activeFilter ? filterTree(rootNode) : (rootNode.files || 0);

    var h = '';
    // 4-cell Swiss structural summary strip
    h += '<section class="sheet">' +
      '<div class="drift-strip">' +
        '<div class="dcell"><span class="dk">프로젝트 계층</span><span class="dv"><span class="mono">' + esc(rootNode.name) + '</span></span><span class="ds">깊이 <span class="mono">' + FS_STATS.maxDepth + '</span>단계 · 폴더 <span class="mono">' + FS_STATS.totalDirs + '</span> · 파일 <span class="mono">' + FS_STATS.totalFiles + '</span>' + (VOL.truncatedScan ? ' (탐색 한도)' : '') + '</span></div>' +
        '<div class="dcell"><span class="dk">총 코드 부피</span><span class="dv"><span class="mono">' + fmtSize(rootNode.bytes) + '</span></span><span class="ds">총 <span class="mono">' + (rootNode.lines || 0).toLocaleString() + '</span> 코드줄</span></div>' +
        '<div class="dcell"><span class="dk">모듈 의존 · 온톨로지</span><span class="dv"><span class="mono">' + FS_STATS.totalReqEdges + '</span> require</span><span class="ds">태스크·결정 연결 파일 <span class="mono">' + FS_STATS.ontFiles + '</span>개</span></div>' +
        '<div class="dcell"><span class="dk">워크트리 접촉 파일</span><span class="dv" style="color:' + (FS_STATS.dirtyFiles > 0 ? 'var(--verm)' : 'var(--pine)') + '"><span class="mono">' + FS_STATS.dirtyFiles + '</span> dirty</span><span class="ds">활성 워크트리 변경 파일 <span class="mono">' + FS_STATS.wtFiles + '</span>개</span></div>' +
      '</div></section>';

    // Main Hierarchy Sheet (Node Diagram default + List Schedule toggle)
    h += '<section class="sheet">' +
      '<div class="tree-toolbar">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<h2 style="font-size:14px;font-weight:700">폴더 · 파일 계층</h2>' +
          '<div class="subtabs" role="group" aria-label="표시 형태">' +
            '<button type="button" class="subtab' + (isNodeView ? ' on' : '') + '" data-tview="node">노드 트리</button>' +
            '<button type="button" class="subtab' + (!isNodeView ? ' on' : '') + '" data-tview="list">목록 트리</button>' +
          '</div>' +
          '<div class="subtabs" role="group" aria-label="계층 기준">' +
            '<button type="button" class="subtab' + (isLiteral ? ' on' : '') + '" data-tmode="literal">실제 폴더</button>' +
            '<button type="button" class="subtab' + (!isLiteral ? ' on' : '') + '" data-tmode="domain">도메인 모듈</button>' +
          '</div>' +
        '</div>' +
        '<div class="controls">' +
          '<button type="button" class="btn-sec" id="treeDefExp">주요 펼치기</button>' +
          (!isNodeView ? '<button type="button" class="btn-sec" id="treeExpAll">모두 펼치기</button>' : '') +
          '<button type="button" class="btn-sec" id="treeColAll">1단계만 접기</button>' +
          '<button type="button" class="btn-link" id="treeToVol">부피트리</button>' +
        '</div>' +
      '</div>';

    h += '<div class="tree-filters">' +
      '<div class="controls">' +
        '<button type="button" class="chip-btn' + (state.treeFilter === 'all' ? ' on' : '') + '" data-tflt="all">전체 (' + FS_STATS.totalFiles + ')</button>' +
        '<button type="button" class="chip-btn' + (state.treeFilter === 'wt' ? ' on' : '') + '" data-tflt="wt">워크트리 변경 (' + FS_STATS.wtFiles + ')</button>' +
        '<button type="button" class="chip-btn' + (state.treeFilter === 'ont' ? ' on' : '') + '" data-tflt="ont">온톨로지 연결 (' + FS_STATS.ontFiles + ')</button>' +
        '<button type="button" class="chip-btn' + (state.treeFilter === 'js' ? ' on' : '') + '" data-tflt="js">JS 모듈</button>' +
        '<button type="button" class="chip-btn' + (state.treeFilter === 'md' ? ' on' : '') + '" data-tflt="md">문서 (MD)</button>' +
        (isNodeView ? '<button type="button" class="chip-btn' + (state.treeNodeShowDeps ? ' on' : '') + '" id="treeDepTog">의존선 표시</button>' : '') +
      '</div>' +
      '<select class="sort-sel" id="treeSortSel" aria-label="계층 정렬 기준">' +
        '<option value="dirs-name"' + (state.treeSort === 'dirs-name' ? ' selected' : '') + '>정렬: 폴더 우선 · 이름순</option>' +
        '<option value="bytes"' + (state.treeSort === 'bytes' ? ' selected' : '') + '>정렬: 용량 큰 순</option>' +
        '<option value="lines"' + (state.treeSort === 'lines' ? ' selected' : '') + '>정렬: 코드줄 많은 순</option>' +
        '<option value="ont"' + (state.treeSort === 'ont' ? ' selected' : '') + '>정렬: 워크트리 · 온톨로지 순</option>' +
      '</select>' +
    '</div>';

    var selNode = findAnyTreeNode(state.treeSelectedId) || rootNode;

    if(activeFilter && totalMatched === 0){
      h += '<div class="empty-box"><div>현재 필터 또는 검색어에 해당하는 폴더·파일이 없습니다.</div><button type="button" class="btn-link" id="treeResetFlt">필터 · 검색 초기화</button></div>';
    } else if(isNodeView){
      h += '<div class="tree-canvas-wrap" id="treeCanvasWrap">' +
        '<svg class="tree-svg" id="treeSvg" role="img" aria-label="폴더 및 파일 계층 노드 트리"></svg>' +
        '<div class="tree-legend">' +
          '<span class="tleg-it"><span class="tleg-box dir"></span>폴더 노드</span>' +
          '<span class="tleg-it"><span class="tleg-box"></span>파일 노드</span>' +
          '<span class="tleg-it"><span class="tleg-box dirty"></span>DIRTY</span>' +
          '<span class="tleg-it"><span class="tleg-ln"></span>계층</span>' +
          '<span class="tleg-it"><span class="tleg-ln dep"></span>require 의존</span>' +
        '</div>' +
        '<div class="tree-hud">' +
          '<button type="button" id="treeZoomOut" aria-label="축소">−</button>' +
          '<span class="hud-pct" id="treeZoomPct">100%</span>' +
          '<button type="button" id="treeZoomIn" aria-label="확대">+</button>' +
          '<button type="button" id="treeZoomFit">화면 맞춤</button>' +
        '</div>' +
        '<div class="tree-tip" id="treeTip"></div>' +
      '</div>';

      h += '<div class="tree-foot">' +
        '<div>선택 경로: <span class="tree-path-crumb">' + esc(selNode.rel === '.' ? rootNode.name + '/' : rootNode.name + '/' + selNode.rel) + '</span> · 표시 노드 <span class="mono" id="treeNodeCnt">0</span>개</div>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<span>노드 클릭: 상세·경로 강조 · 우측 <span class="mono">+N/−</span> 클릭: 펼치기/접기 · 드래그/휠: 이동·확대</span>' +
          '<button type="button" class="btn-sec" id="treeSelToVol">선택 항목 부피트리 →</button>' +
        '</div>' +
      '</div>';
    } else {
      h += '<div class="tree-col-hdr">' +
        '<span>폴더 · 파일 계층 구조</span>' +
        '<span class="tc-sigs">워크트리 · 온톨로지 · 의존</span>' +
        '<span class="tr-r">비중 · 용량</span>' +
        '<span class="tc-loc tr-r">파일 · 코드줄</span>' +
      '</div>';

      var rowsHtml = '';
      var renderedRows = 0;

      function emitNode(node, depth, parentBytes){
        var isDir = node.kind === 'dir';
        var isExp = activeFilter ? true : !!state.treeExpanded[node.id];
        var isSel = state.treeSelectedId === node.id || state.selectedKey === node.id;
        var pct = parentBytes > 0 ? Math.min(100, Math.max(2, Math.round((node.bytes / parentBytes) * 100))) : 100;

        var guides = '';
        if(depth > 0){
          guides += '<span class="tree-guides" aria-hidden="true">';
          for(var g = 0; g < depth; g++){
            var isLeafGuide = !isDir && g === depth - 1;
            guides += '<span class="tree-g' + (isLeafGuide ? ' leaf' : '') + '"></span>';
          }
          guides += '</span>';
        }

        var togHtml = isDir
          ? '<button type="button" class="tree-tog' + (isExp ? ' open' : '') + '" data-tree-tog="' + esc(node.id) + '" aria-label="' + esc(node.name) + (isExp ? ' 접기' : ' 펼치기') + '">' + ICONS.chev + '</button>'
          : '<span class="tree-tog-sp"></span>';

        var icoHtml = '<span class="tree-ico" aria-hidden="true">' + (isDir ? (isExp ? ICONS.folderOpen : ICONS.folder) : fileIconFor(node)) + '</span>';

        var sigs = '';
        if(node.dirtyFileCount > 0) sigs += '<span class="st st-verm">' + node.dirtyFileCount + ' DIRTY</span>';
        else if(node.worktrees && node.worktrees.length) sigs += '<span class="st st-cobalt">WT ' + node.worktrees.length + '</span>';
        if((node.tasks && node.tasks.length) || (node.decisions && node.decisions.length)){
          var tc = (node.tasks || []).length + (node.decisions || []).length;
          sigs += '<span class="st st-pine st-ko">온톨로지 <span class="mono">' + tc + '</span></span>';
        }
        if(!isDir && ((node.reqs && node.reqs.length) || (node.usedBy && node.usedBy.length))){
          sigs += '<span class="tree-req-tag">' + (node.reqs && node.reqs.length ? '→' + node.reqs.length : '') + ((node.reqs && node.reqs.length && node.usedBy && node.usedBy.length) ? ' ' : '') + (node.usedBy && node.usedBy.length ? '←' + node.usedBy.length : '') + '</span>';
        }
        if(!sigs) sigs = '<span style="color:var(--line)">—</span>';

        var barCls = node.dirtyFileCount > 0 ? ' dirty' : (isDir ? '' : ' file');
        var locStr = isDir ? ((node.files || 0) + 'f · ' + fmtLoc(node.lines)) : fmtLoc(node.lines);
        var dirCntStr = isDir ? '<span class="tree-dir-cnt">' + (node.dirCount ? (node.dirCount + '폴더 · ') : '') + (node.files || 0) + '파일</span>' : '';
        var mobDirty = node.dirtyFileCount > 0 ? '<span class="st st-verm tree-mob-dirty">D</span>' : '';

        rowsHtml += '<div class="tree-row' + (isDir ? ' is-dir' : '') + (isSel ? ' sel' : '') + '" data-row-key="' + esc(node.id) + '" data-tree-id="' + esc(node.id) + '">' +
          '<div class="tree-name-cell">' + guides + togHtml + icoHtml + '<span class="tree-label" title="' + esc(node.rel) + '">' + esc(node.name) + '</span>' + dirCntStr + mobDirty + '</div>' +
          '<div class="tree-sigs">' + sigs + '</div>' +
          '<div class="tree-vwrap"><span class="tree-vtrack' + barCls + '" title="상위 폴더 대비 ' + pct + '%"><i style="width:' + pct + '%"></i></span><span class="tree-vkb">' + esc(fmtSize(node.bytes)) + '</span></div>' +
          '<div class="tree-loc">' + esc(locStr) + '</div>' +
        '</div>';
        renderedRows++;

        if(isDir && isExp && node.children && node.children.length){
          var kids = node.children.filter(function(ch){ return !activeFilter || (matchCache[ch.id] > 0); });
          kids = sortTreeChildren(kids);
          var cap = activeFilter ? 120 : (state.treeLimits[node.id] || 24);
          var shownKids = kids.slice(0, cap);
          shownKids.forEach(function(ch){ emitNode(ch, depth + 1, node.bytes || 1); });
          if(kids.length > shownKids.length){
            var rem = kids.length - shownKids.length;
            var mGuides = '<span class="tree-guides" aria-hidden="true">';
            for(var mg = 0; mg <= depth; mg++) mGuides += '<span class="tree-g"></span>';
            mGuides += '</span>';
            rowsHtml += '<div class="tree-more-row">' + mGuides +
              '<span>이 폴더에 <span class="mono">' + rem + '</span>개 항목이 더 있습니다</span>' +
              '<button type="button" class="tree-more-btn" data-tree-more="' + esc(node.id) + '">+' + Math.min(60, rem) + ' 더 보기</button>' +
              (rem > 60 ? '<button type="button" class="tree-more-btn" data-tree-all="' + esc(node.id) + '">전체 ' + kids.length + '개</button>' : '') +
            '</div>';
          }
        }
      }

      emitNode(rootNode, 0, rootNode.bytes || 1);

      h += '<div class="tree-body" id="treeBody">' + rowsHtml + '</div>';
      h += '<div class="tree-foot">' +
        '<div>선택 경로: <span class="tree-path-crumb">' + esc(selNode.rel === '.' ? rootNode.name + '/' : rootNode.name + '/' + selNode.rel) + '</span> · 표시 <span class="mono">' + renderedRows + '</span>행</div>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<span>폴더 화살표 클릭 또는 더블클릭으로 펼치기/접기</span>' +
          '<button type="button" class="btn-sec" id="treeSelToVol">선택 항목 부피트리 →</button>' +
        '</div>' +
      '</div>';
    }

    h += '</section>';
    el.innerHTML = h;

    // Bind toolbar controls
    el.querySelectorAll('[data-tview]').forEach(function(b){
      b.onclick = function(){
        state.treeView = b.getAttribute('data-tview');
        if(state.treeView === 'node') state.treeCam.dirty = true;
        renderTree();
      };
    });
    el.querySelectorAll('[data-tmode]').forEach(function(b){
      b.onclick = function(){
        state.treeMode = b.getAttribute('data-tmode');
        state.treeCam.dirty = true;
        renderTree();
      };
    });
    el.querySelectorAll('[data-tflt]').forEach(function(b){
      b.onclick = function(){
        state.treeFilter = b.getAttribute('data-tflt');
        state.treeCam.dirty = true;
        renderTree();
      };
    });
    var depTog = el.querySelector('#treeDepTog');
    if(depTog) depTog.onclick = function(){
      state.treeNodeShowDeps = !state.treeNodeShowDeps;
      renderTree();
    };
    var sortSel = el.querySelector('#treeSortSel');
    if(sortSel) sortSel.onchange = function(){
      state.treeSort = sortSel.value;
      state.treeCam.dirty = true;
      renderTree();
    };

    var defBtn = el.querySelector('#treeDefExp');
    if(defBtn) defBtn.onclick = function(){
      resetDefaultTreeExpansion();
      state.treeCam.dirty = true;
      renderTree();
    };
    var expAll = el.querySelector('#treeExpAll');
    if(expAll) expAll.onclick = function(){
      var dict = isLiteral ? fsById : volById;
      Object.keys(dict).forEach(function(k){ if(dict[k].kind === 'dir') state.treeExpanded[k] = true; });
      renderTree();
    };
    var colAll = el.querySelector('#treeColAll');
    if(colAll) colAll.onclick = function(){
      var dict = isLiteral ? fsById : volById;
      Object.keys(dict).forEach(function(k){ if(dict[k].kind === 'dir') state.treeExpanded[k] = false; });
      state.treeExpanded[rootNode.id] = true;
      state.treeCam.dirty = true;
      renderTree();
    };
    var toVol = el.querySelector('#treeToVol');
    if(toVol) toVol.onclick = function(){
      if(state.treeSelectedId) jumpToVolumeNode(state.treeSelectedId);
      else switchView('volume');
    };
    var selToVol = el.querySelector('#treeSelToVol');
    if(selToVol) selToVol.onclick = function(){ jumpToVolumeNode(state.treeSelectedId || rootNode.id); };
    var rstBtn = el.querySelector('#treeResetFlt');
    if(rstBtn) rstBtn.onclick = function(){
      state.treeFilter = 'all'; state.query = '';
      var se = document.getElementById('globalSearch'); if(se) se.value = '';
      state.treeCam.dirty = true;
      renderTree();
    };

    if(isNodeView && !(activeFilter && totalMatched === 0)){
      drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral);
    } else {
      // List view bindings
      el.querySelectorAll('[data-tree-tog]').forEach(function(btn){
        btn.onclick = function(ev){
          ev.stopPropagation();
          var id = btn.getAttribute('data-tree-tog');
          state.treeExpanded[id] = !state.treeExpanded[id];
          renderTree();
        };
      });
      el.querySelectorAll('[data-tree-id]').forEach(function(row){
        var id = row.getAttribute('data-tree-id');
        var node = (isLiteral ? fsById[id] : volById[id]) || findAnyTreeNode(id);
        if(!node) return;
        row.onclick = function(){
          state.treeSelectedId = id;
          inspectVolumeNode(node, true);
          var crumb = el.querySelector('.tree-path-crumb');
          if(crumb) crumb.textContent = node.rel === '.' ? rootNode.name + '/' : rootNode.name + '/' + node.rel;
        };
        if(node.kind === 'dir'){
          row.ondblclick = function(){
            state.treeExpanded[id] = !state.treeExpanded[id];
            renderTree();
          };
        }
      });
      el.querySelectorAll('[data-tree-more]').forEach(function(btn){
        btn.onclick = function(ev){
          ev.stopPropagation();
          var id = btn.getAttribute('data-tree-more');
          state.treeLimits[id] = (state.treeLimits[id] || 24) + 60;
          renderTree();
        };
      });
      el.querySelectorAll('[data-tree-all]').forEach(function(btn){
        btn.onclick = function(ev){
          ev.stopPropagation();
          var id = btn.getAttribute('data-tree-all');
          state.treeLimits[id] = 9999;
          renderTree();
        };
      });
    }
  }

  // Deterministic Left-to-Right Tidy Node Tree Renderer (zero overlaps, pan/zoom/fit, lineage & require arcs)
  function drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral){
    var wrap = document.getElementById('treeCanvasWrap');
    var svgEl = document.getElementById('treeSvg');
    var tip = document.getElementById('treeTip');
    if(!wrap || !svgEl) return;

    var W = wrap.clientWidth || 820;
    var H = wrap.clientHeight || 560;
    var COL_GAP = 54;
    var ROW_GAP = 5;
    var BRANCH_GAP = 10;
    var colMaxW = [];
    var allLayouts = [];
    var layoutById = Object.create(null);

    // Pass 1: Build pruned visible layout tree
    function buildLN(node, depth, parentBytes){
      var isRoot = depth === 0;
      var isDir = node.kind === 'dir';
      var nw = isRoot ? 156 : (isDir ? 172 : 194);
      var nh = isRoot ? 48 : (isDir ? 42 : 31);
      if(!colMaxW[depth] || nw > colMaxW[depth]) colMaxW[depth] = nw;
      var isExp = activeFilter ? true : !!state.treeExpanded[node.id];
      var ln = {
        id: node.id,
        node: node,
        kind: node.kind,
        isRoot: isRoot,
        depth: depth,
        w: nw,
        h: nh,
        x: 0,
        y: 0,
        parentBytes: parentBytes || node.bytes || 1,
        isExp: isExp,
        totalKids: 0,
        children: []
      };
      allLayouts.push(ln);
      layoutById[ln.id] = ln;

      if(isDir && node.children && node.children.length){
        var kids = node.children.filter(function(ch){ return !activeFilter || (matchCache[ch.id] > 0); });
        kids = sortTreeChildren(kids);
        ln.totalKids = kids.length;
        if(isExp && kids.length){
          var cap = activeFilter ? 28 : (state.treeNodeLimits[node.id] || 8);
          // Always show all subdirectories before slicing files in default node view
          var shown = kids.slice(0, cap);
          // Guarantee jumped/focused node is included in its parent's visible slice
          if(state.treeFocusTarget){
            var hasFocus = shown.some(function(c){ return c.id === state.treeFocusTarget; });
            if(!hasFocus){
              var targetChild = kids.find(function(c){ return c.id === state.treeFocusTarget; });
              if(targetChild) shown.push(targetChild);
            }
          }
          shown.forEach(function(ch){
            ln.children.push(buildLN(ch, depth + 1, node.bytes || 1));
          });
          if(kids.length > shown.length){
            var rem = kids.length - shown.length;
            var mw = 166, mh = 30;
            if(!colMaxW[depth + 1] || mw > colMaxW[depth + 1]) colMaxW[depth + 1] = mw;
            var moreLn = {
              id: 'more:' + node.id,
              kind: 'more',
              parentId: node.id,
              remaining: rem,
              total: kids.length,
              depth: depth + 1,
              w: mw,
              h: mh,
              x: 0,
              y: 0,
              children: []
            };
            allLayouts.push(moreLn);
            ln.children.push(moreLn);
          }
        }
      }
      return ln;
    }

    var rootLN = buildLN(rootNode, 0, rootNode.bytes || 1);

    // Compute exact column X positions
    var colX = [28];
    for(var d = 1; d < colMaxW.length; d++){
      colX[d] = colX[d - 1] + colMaxW[d - 1] + COL_GAP;
    }

    // Pass 2: Deterministic vertical tidy layout (parent vertically centered on children, 0 overlap)
    var maxX = 0, maxY = 0;
    function place(ln, cursorY){
      ln.x = colX[ln.depth] || 28;
      if(!ln.children.length){
        ln.y = cursorY;
        if(ln.x + ln.w > maxX) maxX = ln.x + ln.w;
        if(ln.y + ln.h > maxY) maxY = ln.y + ln.h;
        return cursorY + ln.h + ROW_GAP;
      }
      var cur = cursorY;
      var firstMid = 0, lastMid = 0;
      ln.children.forEach(function(ch, idx){
        var hadSub = ch.children && ch.children.length > 0;
        if(idx > 0 && hadSub) cur += (BRANCH_GAP - ROW_GAP);
        cur = place(ch, cur);
        var mid = ch.y + ch.h / 2;
        if(idx === 0) firstMid = mid;
        lastMid = mid;
        if(hadSub && idx < ln.children.length - 1) cur += (BRANCH_GAP - ROW_GAP);
      });
      ln.y = Math.round((firstMid + lastMid) / 2 - ln.h / 2);
      if(ln.y < 14) ln.y = 14;
      if(ln.x + ln.w > maxX) maxX = ln.x + ln.w;
      if(ln.y + ln.h > maxY) maxY = ln.y + ln.h;
      return cur;
    }
    place(rootLN, 24);
    var treeW = Math.max(300, maxX + 48);
    var treeH = Math.max(200, maxY + 36);

    // Selected lineage lookup for Cobalt path highlighting
    var selId = state.treeSelectedId || state.selectedKey;
    var selAncSet = Object.create(null);
    if(selId && layoutById[selId]){
      var chain = isLiteral ? fsAncestors(selId) : volAncestors(selId);
      chain.forEach(function(aid){ selAncSet[aid] = true; });
    }

    // Build crisp angular orthogonal elbow paths (micro-rounded 5px corners)
    function orthoEdgePath(x1, y1, mx, x2, y2, r){
      var rx1 = Math.round(x1), ry1 = Math.round(y1), rx2 = Math.round(x2), ry2 = Math.round(y2), rmx = Math.round(mx);
      var dy = ry2 - ry1;
      if(Math.abs(dy) < 2) return 'M' + rx1 + ' ' + ry1 + ' L' + rx2 + ' ' + ry2;
      var dir = dy > 0 ? 1 : -1;
      var rad = Math.max(0, Math.min(r, Math.abs(dy) / 2, Math.abs(rmx - rx1) - 1, Math.abs(rx2 - rmx) - 1));
      var d1 = rmx >= rx1 ? 1 : -1;
      var d2 = rx2 >= rmx ? 1 : -1;
      return 'M' + rx1 + ' ' + ry1 +
        ' L' + (rmx - d1 * rad) + ' ' + ry1 +
        ' Q' + rmx + ' ' + ry1 + ' ' + rmx + ' ' + (ry1 + dir * rad) +
        ' L' + rmx + ' ' + (ry2 - dir * rad) +
        ' Q' + rmx + ' ' + ry2 + ' ' + (rmx + d2 * rad) + ' ' + ry2 +
        ' L' + rx2 + ' ' + ry2;
    }

    // Build SVG markup (draw highlighted lineage edges on top of base bus lines)
    var edgesSvg = '';
    var hiEdgesSvg = '';
    function drawEdges(ln){
      var px = ln.x + ln.w;
      var py = ln.y + ln.h / 2;
      ln.children.forEach(function(ch){
        var cx = ch.x;
        var cy = ch.y + ch.h / 2;
        var mx = Math.round(px + (cx - px) * 0.56);
        var isHi = selAncSet[ln.id] && selAncSet[ch.id];
        var isMore = ch.kind === 'more';
        var col = isHi ? '#1d5fa7' : (isMore ? '#9bbbe0' : '#bdb9ad');
        var sw = isHi ? '2.1' : (isMore ? '1.2' : '1.35');
        var dash = isMore ? ' stroke-dasharray="4 3"' : '';
        var pStr = '<path d="' + orthoEdgePath(px, py, mx, cx, cy, 4.5) + '" fill="none" stroke="' + col + '" stroke-width="' + sw + '" stroke-linejoin="round" opacity="' + (isHi ? '0.96' : '0.88') + '"' + dash + '/>';
        if(isHi) hiEdgesSvg += pStr;
        else edgesSvg += pStr;
        drawEdges(ch);
      });
    }
    drawEdges(rootLN);
    edgesSvg += hiEdgesSvg;

    // Optional dashed cross-dependency require orthogonal brackets on visible file nodes
    var depSvg = '';
    if(state.treeNodeShowDeps){
      var depPairs = [];
      var seenDep = Object.create(null);
      function addDepArc(srcId, dstId){
        var k = srcId + '>' + dstId;
        if(seenDep[k] || !layoutById[srcId] || !layoutById[dstId] || srcId === dstId) return;
        seenDep[k] = true;
        depPairs.push({ s: layoutById[srcId], t: layoutById[dstId] });
      }
      if(selId && layoutById[selId] && layoutById[selId].kind === 'file'){
        var sn = layoutById[selId].node;
        (sn.reqs || []).forEach(function(fp){ addDepArc(selId, 'f:' + fp); });
        (sn.usedBy || []).forEach(function(fp){ addDepArc('f:' + fp, selId); });
      } else {
        // Resting preview: show up to 5 real visible require edges among expanded files
        allLayouts.forEach(function(ln){
          if(depPairs.length >= 5 || ln.kind !== 'file') return;
          (ln.node.reqs || []).forEach(function(fp){
            if(depPairs.length < 5) addDepArc(ln.id, 'f:' + fp);
          });
        });
      }
      depPairs.slice(0, 12).forEach(function(pair, idx){
        var a = pair.s, b = pair.t;
        var ax = a.x + a.w, ay = a.y + a.h / 2;
        var bx = b.x + b.w, by = b.y + b.h / 2;
        var busX = Math.max(ax, bx) + 22 + (idx % 4) * 11;
        depSvg += '<path d="' + orthoEdgePath(ax, ay, busX, bx + 2, by, 4) + '" fill="none" stroke="#1d5fa7" stroke-width="1.45" stroke-dasharray="5 3" stroke-linejoin="round" opacity="' + (selId ? '0.84' : '0.48') + '" marker-end="url(#arrTreeCob)"/>';
        depSvg += '<circle cx="' + Math.round(ax) + '" cy="' + Math.round(ay) + '" r="2.5" fill="#1d5fa7" opacity="0.88"/>';
      });
    }

    // Draw node cards
    var nodesSvg = '';
    var realNodeCount = 0;
    allLayouts.forEach(function(ln){
      var x = Math.round(ln.x), y = Math.round(ln.y), w = ln.w, h = ln.h;
      if(ln.kind === 'more'){
        nodesSvg += '<g class="tnode-more" data-tn-more="' + esc(ln.parentId) + '" tabindex="0" role="button">' +
          '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="#f3f7fc" stroke="#9bbbe0" stroke-width="1.2" stroke-dasharray="4 3"/>' +
          '<text x="' + (x + w / 2) + '" y="' + (y + 19) + '" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1d5fa7" font-family="Pretendard,Malgun Gothic,sans-serif">+' + ln.remaining + '개 파일 더 보기</text>' +
        '</g>';
        return;
      }

      realNodeCount++;
      var n = ln.node;
      var isSel = selId === ln.id;
      var isDirty = n.dirtyFileCount > 0;
      var hasWt = n.worktrees && n.worktrees.length > 0;
      var hasOnt = (n.tasks && n.tasks.length) || (n.decisions && n.decisions.length);

      if(ln.isRoot){
        nodesSvg += '<g class="tnode" data-tn-id="' + esc(ln.id) + '" tabindex="0" role="button">' +
          '<rect class="tn-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="#1a2026" stroke="' + (isSel ? '#1d5fa7' : '#1a2026') + '" stroke-width="' + (isSel ? '2.2' : '1.2') + '"/>' +
          '<rect x="' + (x + 10) + '" y="' + (y + 10) + '" width="10" height="10" fill="none" stroke="#fcfbf8" stroke-width="1.4"/>' +
          '<line x1="' + (x + 10) + '" y1="' + (y + 14) + '" x2="' + (x + 20) + '" y2="' + (y + 14) + '" stroke="#fcfbf8" stroke-width="1.2"/>' +
          '<text x="' + (x + 26) + '" y="' + (y + 20) + '" font-size="12.5" font-weight="700" fill="#fcfbf8" font-family="ui-monospace,Consolas,monospace">' + esc(truncStr(n.name, 15)) + '</text>' +
          '<text x="' + (x + 10) + '" y="' + (y + 37) + '" font-size="10.5" fill="#c7d4e2" font-family="ui-monospace,Consolas,monospace">' + (n.dirCount || FS_STATS.totalDirs) + 'd · ' + (n.files || 0) + 'f · ' + esc(fmtSize(n.bytes)) + '</text>' +
        '</g>';
      } else if(ln.kind === 'dir'){
        var fill = isSel ? '#e7f0fa' : (isDirty ? '#fcefed' : '#fcfbf8');
        var stroke = isSel ? '#1d5fa7' : (isDirty ? '#c83e2b' : '#bdb9ad');
        var sw = isSel ? '1.8' : '1.15';
        var share = Math.max(4, Math.min(w - 2, Math.round(((n.bytes || 0) / (ln.parentBytes || 1)) * (w - 2))));
        var barCol = isDirty ? '#c83e2b' : (isSel ? '#1d5fa7' : '#738ca6');
        var icoCol = isSel ? '#1d5fa7' : (isDirty ? '#c83e2b' : '#9e5a08');

        nodesSvg += '<g class="tnode" data-tn-id="' + esc(ln.id) + '" data-tn-dir="1" tabindex="0" role="button">' +
          '<rect class="tn-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + sw + '"/>' +
          '<path d="M' + (x + 9) + ' ' + (y + 9) + ' H' + (x + 14) + ' L' + (x + 16) + ' ' + (y + 11) + ' H' + (x + 22) + ' V' + (y + 19) + ' H' + (x + 9) + ' Z" fill="none" stroke="' + icoCol + '" stroke-width="1.35"/>' +
          '<text x="' + (x + 27) + '" y="' + (y + 18) + '" font-size="11.5" font-weight="700" fill="#1a2026" font-family="ui-monospace,Consolas,monospace">' + esc(truncStr(n.name, isDirty ? 13 : 17)) + '</text>';

        if(isDirty){
          nodesSvg += '<rect x="' + (x + w - 42) + '" y="' + (y + 6) + '" width="35" height="14" rx="2" fill="#c83e2b"/>' +
            '<text x="' + (x + w - 24.5) + '" y="' + (y + 16.5) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#fff" font-family="ui-monospace,Consolas,monospace">DIRTY</text>';
        } else if(hasWt){
          nodesSvg += '<rect x="' + (x + w - 37) + '" y="' + (y + 6) + '" width="30" height="14" rx="2" fill="#eaf1f9" stroke="#b7d0ec" stroke-width="0.9"/>' +
            '<text x="' + (x + w - 22) + '" y="' + (y + 16.5) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#1d5fa7" font-family="ui-monospace,Consolas,monospace">WT ' + n.worktrees.length + '</text>';
        }

        nodesSvg += '<text x="' + (x + 10) + '" y="' + (y + 33) + '" font-size="10" fill="#525d68" font-family="ui-monospace,Consolas,monospace">' + (n.files || 0) + 'f · ' + esc(fmtSize(n.bytes)) + '</text>';
        if(hasOnt){
          var ontCnt = (n.tasks || []).length + (n.decisions || []).length;
          nodesSvg += '<circle cx="' + (x + w - 30) + '" cy="' + (y + 29.5) + '" r="2.8" fill="#216e4e"/>' +
            '<text x="' + (x + w - 24) + '" y="' + (y + 33) + '" font-size="9.5" font-weight="600" fill="#216e4e" font-family="ui-monospace,Consolas,monospace">' + ontCnt + '</text>';
        }
        // Bottom proportional volume strip
        nodesSvg += '<rect x="' + (x + 1) + '" y="' + (y + h - 3.5) + '" width="' + share + '" height="2.5" rx="1" fill="' + barCol + '" opacity="0.82"/>';
        nodesSvg += '</g>';

        // Interactive expand/collapse handle right on the folder's right edge
        if(ln.totalKids > 0){
          var tw = ln.isExp ? 18 : Math.max(24, String(ln.totalKids).length * 7 + 14);
          var tx = x + w - 4;
          var ty = Math.round(y + h / 2 - 9);
          var tFill = ln.isExp ? '#fcfbf8' : '#eaf1f9';
          var tStroke = ln.isExp ? '#9f9a8d' : '#1d5fa7';
          var tTxtCol = ln.isExp ? '#36414c' : '#1d5fa7';
          var tLbl = ln.isExp ? '−' : ('+' + ln.totalKids);
          nodesSvg += '<g class="tnode-tog" data-tn-tog="' + esc(ln.id) + '" tabindex="0" role="button" aria-label="' + esc(n.name) + (ln.isExp ? ' 접기' : ' 펼치기') + '">' +
            '<rect x="' + tx + '" y="' + ty + '" width="' + tw + '" height="18" rx="9" fill="' + tFill + '" stroke="' + tStroke + '" stroke-width="1.15"/>' +
            '<text x="' + (tx + tw / 2) + '" y="' + (ty + 12.5) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + tTxtCol + '" font-family="ui-monospace,Consolas,monospace">' + tLbl + '</text>' +
          '</g>';
        }
      } else {
        // Leaf file node
        var fFill = isSel ? '#e7f0fa' : (isDirty ? '#fcefed' : '#ffffff');
        var fStroke = isSel ? '#1d5fa7' : (isDirty ? '#c83e2b' : '#d2d0c7');
        var fSw = isSel ? '1.8' : '1.1';
        var ext = String(n.ext || '').toLowerCase();
        var dotCol = isDirty ? '#c83e2b' : (ext === '.js' || ext === '.mjs' ? '#1d5fa7' : (ext === '.md' ? '#216e4e' : '#7b848e'));
        var sizeStr = fmtSize(n.bytes);
        var reqBadge = (n.reqs && n.reqs.length) ? ('→' + n.reqs.length) : '';

        nodesSvg += '<g class="tnode" data-tn-id="' + esc(ln.id) + '" tabindex="0" role="button">' +
          '<rect class="tn-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3" fill="' + fFill + '" stroke="' + fStroke + '" stroke-width="' + fSw + '"/>' +
          '<rect x="' + (x + 8) + '" y="' + (y + 8.5) + '" width="4" height="14" rx="1.5" fill="' + dotCol + '"/>' +
          '<text x="' + (x + 17) + '" y="' + (y + 14.5) + '" font-size="11.5" font-weight="' + (isSel ? '700' : '600') + '" fill="#1a2026" font-family="ui-monospace,Consolas,monospace">' + esc(truncStr(n.name, isDirty ? 16 : 19)) + '</text>' +
          '<text x="' + (x + 17) + '" y="' + (y + 26) + '" font-size="9.5" fill="#525d68" font-family="ui-monospace,Consolas,monospace">' + esc(sizeStr) + (n.lines ? (' · ' + fmtLoc(n.lines)) : '') + (reqBadge ? (' · ' + reqBadge) : '') + '</text>';
        if(isDirty){
          nodesSvg += '<rect x="' + (x + w - 37) + '" y="' + (y + 8) + '" width="31" height="14" rx="2" fill="#c83e2b"/>' +
            '<text x="' + (x + w - 21.5) + '" y="' + (y + 18) + '" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff" font-family="ui-monospace,Consolas,monospace">DIRTY</text>';
        } else if(hasWt || hasOnt){
          var pxDot = x + w - 11;
          if(hasOnt){ nodesSvg += '<circle cx="' + pxDot + '" cy="' + (y + 11) + '" r="3" fill="#216e4e"/>'; pxDot -= 8.5; }
          if(hasWt){ nodesSvg += '<circle cx="' + pxDot + '" cy="' + (y + 11) + '" r="3" fill="#1d5fa7"/>'; }
        }
        nodesSvg += '</g>';
      }
    });

    svgEl.innerHTML =
      '<defs><marker id="arrTreeCob" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 1 L7 4 L0 7 Z" fill="#1d5fa7"/></marker></defs>' +
      '<g id="treeViewport">' + edgesSvg + depSvg + nodesSvg + '</g>';

    var cntEl = document.getElementById('treeNodeCnt');
    if(cntEl) cntEl.textContent = String(realNodeCount);

    var vp = document.getElementById('treeViewport');
    var pctEl = document.getElementById('treeZoomPct');
    function applyCam(){
      vp.setAttribute('transform', 'translate(' + Math.round(state.treeCam.x) + ',' + Math.round(state.treeCam.y) + ') scale(' + state.treeCam.s.toFixed(3) + ')');
      if(pctEl) pctEl.textContent = Math.round(state.treeCam.s * 100) + '%';
    }
    function fitCam(){
      var pad = W < 500 ? 12 : 20;
      var overlayHeight = Math.max(wrap.querySelector('.tree-legend').offsetHeight, wrap.querySelector('.tree-hud').offsetHeight);
      var availableHeight = Math.max(1, H - 2 * pad - overlayHeight - 12);
      var sx = (W - pad * 2) / treeW;
      var sy = availableHeight / treeH;
      var s = Math.min(1.02, sx, sy);
      state.treeCam.s = s;
      state.treeCam.x = Math.max(pad, Math.round((W - treeW * s) / 2));
      state.treeCam.y = pad + Math.round((availableHeight - treeH * s) / 2);
      state.treeCam.dirty = false;
      applyCam();
    }
    function centerOnNode(id){
      var ln = layoutById[id];
      if(!ln){ fitCam(); return; }
      var s = Math.max(0.75, Math.min(1.05, state.treeCam.s || 0.92));
      state.treeCam.s = s;
      state.treeCam.x = Math.round(W / 2 - (ln.x + ln.w / 2) * s);
      state.treeCam.y = Math.round(H / 2 - (ln.y + ln.h / 2) * s);
      state.treeCam.dirty = false;
      applyCam();
    }

    if(state.treeFocusTarget && layoutById[state.treeFocusTarget]){
      centerOnNode(state.treeFocusTarget);
      state.treeFocusTarget = null;
    } else if(state.treeCam.dirty){
      fitCam();
    } else {
      applyCam();
    }

    // Bind Zoom HUD buttons
    var zIn = document.getElementById('treeZoomIn');
    var zOut = document.getElementById('treeZoomOut');
    var zFit = document.getElementById('treeZoomFit');
    function zoomBy(factor, cx, cy){
      var oldS = state.treeCam.s;
      var newS = Math.max(0.32, Math.min(2.2, oldS * factor));
      var mx = cx != null ? cx : W / 2;
      var my = cy != null ? cy : H / 2;
      state.treeCam.x = mx - (mx - state.treeCam.x) * (newS / oldS);
      state.treeCam.y = my - (my - state.treeCam.y) * (newS / oldS);
      state.treeCam.s = newS;
      applyCam();
    }
    if(zIn) zIn.onclick = function(){ zoomBy(1.2); };
    if(zOut) zOut.onclick = function(){ zoomBy(1 / 1.2); };
    if(zFit) zFit.onclick = fitCam;

    // Mouse wheel zoom & drag-to-pan on canvas
    wrap.onwheel = function(ev){
      ev.preventDefault();
      var r = wrap.getBoundingClientRect();
      zoomBy(ev.deltaY < 0 ? 1.12 : (1 / 1.12), ev.clientX - r.left, ev.clientY - r.top);
    };
    var dragging = false, startX = 0, startY = 0, baseX = 0, baseY = 0;
    wrap.onpointerdown = function(ev){
      if(ev.target.closest('.tnode, .tnode-tog, .tnode-more, .tree-hud, .tree-legend')) return;
      dragging = true;
      startX = ev.clientX; startY = ev.clientY;
      baseX = state.treeCam.x; baseY = state.treeCam.y;
      wrap.classList.add('panning');
      if(wrap.setPointerCapture) try{ wrap.setPointerCapture(ev.pointerId); }catch(e){}
    };
    wrap.onpointermove = function(ev){
      if(!dragging) return;
      state.treeCam.x = baseX + (ev.clientX - startX);
      state.treeCam.y = baseY + (ev.clientY - startY);
      applyCam();
    };
    wrap.onpointerup = wrap.onpointercancel = function(){
      dragging = false;
      wrap.classList.remove('panning');
    };

    // Node clicks, double-click expand/collapse, hover tooltips (with 300ms click mute)
    svgEl.querySelectorAll('[data-tn-id]').forEach(function(g){
      var id = g.getAttribute('data-tn-id');
      var ln = layoutById[id];
      if(!ln || !ln.node) return;
      var node = ln.node;
      g.addEventListener('click', function(ev){
        ev.stopPropagation();
        window._treeTipMute = Date.now() + 300;
        tip.classList.remove('show');
        state.treeSelectedId = id;
        inspectVolumeNode(node, true);
        drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral);
        var crumb = document.querySelector('#view-tree .tree-path-crumb');
        if(crumb) crumb.textContent = node.rel === '.' ? rootNode.name + '/' : rootNode.name + '/' + node.rel;
      });
      if(node.kind === 'dir'){
        g.addEventListener('dblclick', function(ev){
          ev.stopPropagation();
          state.treeExpanded[id] = !state.treeExpanded[id];
          drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral);
        });
      }
      g.addEventListener('mouseenter', function(){
        if(Date.now() < (window._treeTipMute || 0)) return;
        tip.innerHTML = '<strong>' + esc(node.name) + '</strong>' +
          '<div class="m">' + esc(node.rel) + ' · ' + esc(fmtSize(node.bytes)) + (node.lines ? (' · ' + node.lines.toLocaleString() + 'L') : '') + '</div>' +
          '<div>' + (node.kind === 'dir' ? ('하위 파일 ' + (node.files || 0) + '개 · ') : '') +
            '온톨로지 ' + ((node.tasks || []).length + (node.decisions || []).length) +
            ' · 워크트리 ' + (node.worktrees || []).length + '곳' +
            (node.reqs && node.reqs.length ? (' · req →' + node.reqs.length) : '') +
            (node.usedBy && node.usedBy.length ? (' ←' + node.usedBy.length) : '') +
          '</div>';
        var wr = wrap.getBoundingClientRect();
        var nr = g.getBoundingClientRect();
        var left = Math.max(8, Math.min(wr.width - 295, nr.left - wr.left + 10));
        var top = Math.max(8, Math.min(wr.height - 76, nr.top - wr.top - 58));
        tip.style.left = left + 'px'; tip.style.top = top + 'px';
        tip.classList.add('show');
      });
      g.addEventListener('mouseleave', function(){ tip.classList.remove('show'); });
    });

    // Folder right-edge +N / − toggle handles
    svgEl.querySelectorAll('[data-tn-tog]').forEach(function(g){
      var id = g.getAttribute('data-tn-tog');
      g.addEventListener('click', function(ev){
        ev.stopPropagation();
        window._treeTipMute = Date.now() + 300;
        tip.classList.remove('show');
        state.treeExpanded[id] = !state.treeExpanded[id];
        drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral);
      });
    });

    // "+N 파일 더 보기" overflow pill nodes
    svgEl.querySelectorAll('[data-tn-more]').forEach(function(g){
      var pid = g.getAttribute('data-tn-more');
      g.addEventListener('click', function(ev){
        ev.stopPropagation();
        state.treeNodeLimits[pid] = (state.treeNodeLimits[pid] || 8) + 12;
        drawTreeNodeCanvas(rootNode, matchCache, activeFilter, isLiteral);
      });
    });
  }

  // ── VIEW 7: EMBEDDED DOCUMENT READER ──
  function documentMarkdown(text) {
    const meta = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    const body = (meta ? text.slice(meta[0].length) : text).replace(/^\s*<!-- leerness:managed -->\s*/, '');
    return (meta ? '<details class="metadata"><summary>문서 메타데이터</summary><pre><code>'
      + esc(meta[1]) + '</code></pre></details>' : '') + mdRender(body);
  }

  function documentSlice(entry){
    return (entry.chars || 0) + '/' + (entry.charsTotal || 0);
  }
  function renderDocumentBody(doc, text){
    return doc.lang === 'json' ? '<pre><code>' + mdEsc(text) + '</code></pre>' : '<div class="md">' + documentMarkdown(text) + '</div>';
  }

  async function readLocalDocument(doc, input){
    var file = input.files[0];
    if(!file) return;
    var status = document.getElementById('localDocStatus');
    var content = document.getElementById('docContent');
    try {
      if(file.size > doc.localSource.maxBytes) throw new Error();
      var lines = (await file.text()).split(/\r?\n/);
      doc.localSource.maskedLines.forEach(function(index){ lines[index] = '***'; });
      var text = lines.join('\n');
      var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      var hash = Array.from(new Uint8Array(digest), function(b){ return b.toString(16).padStart(2, '0'); }).join('');
      if(hash !== doc.localSource.sha256) throw new Error();
      if(!input.isConnected || input.files[0] !== file) return;
      content.innerHTML = renderDocumentBody(doc, text);
      status.textContent = '스냅샷과 대조한 전문 · 마스킹 ' + doc.localSource.maskedLines.length + '줄';
    } catch {
      if(!input.isConnected || input.files[0] !== file) return;
      content.innerHTML = renderDocumentBody(doc, doc.text || '');
      status.textContent = '스냅샷과 원본을 대조할 수 없어 저장된 발췌를 표시합니다.';
    }
  }
  function renderDocs(){
    var el = document.getElementById('view-docs');
    var fl = DOCS.files || [];
    if(!fl.length){
      el.innerHTML = '<div class="sheet"><div class="empty-box"><div>임베드된 <code>.leerness/</code> 문서가 없습니다 — <code>leerness handoff .</code> 실행 후 재생성하세요.</div></div></div>';
      return;
    }
    var cur = fl[state.docIndex] || fl[0] || {};
    var bodyHtml = '';
    if(cur.missing) bodyHtml = '<div class="doc-notice">아직 생성되지 않은 문서입니다. <code>leerness handoff .</code> 실행 시 자동 생성됩니다.</div>';
    else if(cur.guarded) bodyHtml = '<div class="doc-notice guard">' + ICONS.lock + ' 자격증명으로 보이는 표지가 감지되어 본문을 제외했습니다 (' + (cur.charsTotal || 0) + '자). 원본 파일을 직접 여세요: <code>' + esc(cur.rel) + '</code></div>';
    else if(cur.unreadable) bodyHtml = '<div class="doc-notice">문서를 읽을 수 없습니다.</div>';
    else if(cur.skipped) bodyHtml = '<div class="doc-notice">전체 스냅샷 상한(' + kb(docCap) + ')에 도달해 본문이 생략되었습니다.</div>';
    else {
      if(cur.truncated) bodyHtml += '<div class="doc-notice">문서 상한으로 일부만 임베드되었습니다 (<span class="mono">' + documentSlice(cur) + '</span>자 · ' + (cur.tail ? '최신 뒷부분' : '앞부분') + '). 전체 원본 <code>' + esc(cur.rel) + '</code></div>';
      if(cur.localSource) bodyHtml += '<label class="btn-sec local-doc">로컬 원본 전문 보기 <input type="file" id="localDoc"></label><p id="localDocStatus" role="status"></p>';
      bodyHtml += '<div id="docContent">' + renderDocumentBody(cur, cur.text || '') + '</div>';
    }

    el.innerHTML =
      '<div class="doc-banner"><span>스냅샷 <strong class="mono">' + esc(String(DOCS.at || '').slice(0, 19).replace('T', ' ')) + ' UTC</strong> · 정적 사본 · 시크릿 마스킹 & 자격증명 가드 활성 (사용 <span class="mono">' + kb(docSpent) + '</span> / 상한 <span class="mono">' + kb(docCap) + '</span>)</span><button type="button" class="btn-link" id="copyGraphCmd">재생성 명령 복사</button></div>' +
      '<div class="doc-shell">' +
        '<div class="doc-nav"><input id="source-search" type="search" aria-label="문서 검색" placeholder="문서 제목·경로 검색">' +
        '<p id="empty-docs" hidden>일치하는 문서가 없습니다.</p>' +
          fl.map(function(f, idx){
            var flag = f.guarded ? '가드' : f.skipped ? '예산 제외' : f.unreadable ? '읽기 오류' : f.missing ? '없음' : fmtSize(f.bytes) + (f.truncated ? ' · 일부' : '');
            return '<button type="button" class="doc-item' + (idx === state.docIndex ? ' on' : '') + '" data-di="' + idx + '"><span>' + esc(f.title) + '</span><span class="dm">' + esc(flag) + '</span></button>';
          }).join('') +
        '</div>' +
        '<article class="doc-body">' +
          '<div class="doc-meta-hdr"><h2>' + esc(cur.title || '') + '</h2><span class="mono" style="color:var(--mut)">' + esc(cur.rel || '') + ' · ' + fmtSize(cur.bytes) + '</span></div>' +
          bodyHtml +
        '</article>' +
      '</div>';

    el.querySelectorAll('[data-di]').forEach(function(b){ b.onclick = function(){ state.docIndex = Number(b.getAttribute('data-di')); setRoute('documents/' + encodeURIComponent(fl[state.docIndex].key)); renderDocs(); }; });
    var search = el.querySelector('#source-search');
    function filterDocs(){
      state.docQuery = search.value;
      var query = state.docQuery.trim().toLowerCase(), count = 0;
      el.querySelectorAll('[data-di]').forEach(function(button){
        var doc = fl[Number(button.dataset.di)];
        var visible = (doc.title + ' ' + doc.rel).toLowerCase().includes(query);
        button.style.display = visible ? '' : 'none';
        if(visible) count++;
      });
      el.querySelector('#empty-docs').hidden = !!count;
    }
    search.value = state.docQuery; search.oninput = filterDocs; filterDocs();
    var local = el.querySelector('#localDoc');
    if(local) local.onchange = function(){ readLocalDocument(cur, local); };
    var cg = el.querySelector('#copyGraphCmd');
    if(cg) cg.onclick = function(){ copyText('leerness graph --html'); };
  }

  function renderCurrentView(){
    if(state.view === 'overview') renderOverview();
    else if(state.view === 'worktrees') renderWorktrees();
    else if(state.view === 'volume') renderVolume();
    else if(state.view === 'tree') renderTree();
    else if(state.view === 'roadmap') renderRoadmap();
    else if(state.view === 'memory') renderMemory();
    else if(state.view === 'ops') renderOps();
    else if(state.view === 'docs') renderDocs();
  }

  var searchEl = document.getElementById('globalSearch');
  searchEl.addEventListener('input', function(){
    state.query = searchEl.value.trim().toLowerCase();
    state.treeCam.dirty = true;
    renderCurrentView();
  });
  window.addEventListener('keydown', function(ev){
    var inInput = ev.target && (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT' || ev.target.tagName === 'TEXTAREA');
    if(ev.key === '/' && !inInput){ ev.preventDefault(); searchEl.focus(); return; }
    if(ev.key === 'Escape'){
      if(inInput){ ev.target.blur(); if(ev.target.id === 'source-search') state.docQuery = ''; else { searchEl.value = ''; state.query = ''; } state.treeCam.dirty = true; renderCurrentView(); }
      else if(document.getElementById('inspector').classList.contains('open')) closeInspectorDrawer();
      else if(state.view === 'volume' && state.volSelectedId){ state.volSelectedId = null; drawVolumeTreemap(); }
      else closeInspectorDrawer();
      return;
    }
    if(inInput) return;
    if(ev.key >= '1' && ev.key <= '8'){ var tv = VIEWS[Number(ev.key) - 1]; if(tv) switchView(tv.id); return; }
    if(ev.key === 'f' && state.view === 'tree' && state.treeView === 'node'){
      var fitBtn = document.getElementById('treeZoomFit'); if(fitBtn) fitBtn.click(); return;
    }
    if(ev.key === 'Backspace' && state.view === 'volume' && state.volPath.length > 1){ ev.preventDefault(); state.volPath.pop(); state.volSelectedId = null; renderVolume(); return; }
    if(ev.key === 'j' || ev.key === 'k'){
      var rows = Array.from(document.querySelectorAll('.view-pane.on [data-row-key], .view-pane.on [data-vol-row]'));
      if(!rows.length) return;
      var index = rows.findIndex(function(row){ return row.dataset.rowKey ? row.dataset.rowKey === state.selectedKey : row.dataset.volRow === state.volSelectedId; });
      var next = ev.key === 'j' ? Math.min(rows.length - 1, index + 1) : Math.max(0, index - 1);
      rows[next].scrollIntoView({block:'nearest'}); rows[next].click();
    }
  });
  var lastNarrow = window.innerWidth <= 860;
  window.addEventListener('resize', function(){
    if(window.innerWidth > 1240) closeInspectorDrawer();
    state.treeCam.dirty = true;
    if(state.view === 'volume') drawVolumeTreemap();
    if(state.view === 'tree' && state.treeView === 'node') renderTree();
    var nowNarrow = window.innerWidth <= 860;
    if(nowNarrow !== lastNarrow){
      lastNarrow = nowNarrow;
      if(state.view === 'overview') renderOverview();
    }
  });

  renderNav();
  var topWt = WTS.slice().sort(function(a, b){ return b._prio - a._prio; })[0];
  if(topWt) inspectWorktree(topWt, false);
  else if(VOL.root && VOL.root.files > 0) inspectVolumeNode(VOL.root, false);
  window.addEventListener('hashchange', openRoute);
  openRoute();
})();
</script>
</body>
</html>
`;


const _txt = v => (v == null ? '' : String(v));
 
 
 
 
const _GUARD_TXT = '🔒 자격증명 표지 — 생략됨';
const _safe = (v) => { const t = _txt(v); return t && _hasCred(t) ? _GUARD_TXT : _redact(t); };
function _trunc(s, n) { s = _safe(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

 
 
 
 
const DOC_FILES = Object.entries({
  '현황·계획': [
    { key: 'state', title: '현재 상태', rel: '.leerness/current-state.md' },
    { key: 'plan', title: '플랜 · 로드맵', rel: '.leerness/plan.md' },
    { key: 'progress', title: '진행 추적', rel: '.leerness/progress-tracker.md', tail: true },
    { key: 'handoff', title: '세션 인수인계', rel: '.leerness/session-handoff.md' },
    { key: 'previews', title: '미리보기 기록', rel: '.leerness/previews.json', lang: 'json', tail: true },
    { key: 'tasks', title: '작업 이력', rel: '.leerness/task-log.md', tail: true },
    { key: 'skills', title: '스킬 목록', rel: '.leerness/skill-index.md' },
    { key: 'reviews', title: '검수 증거', rel: '.leerness/review-evidence.md', tail: true },
    { key: 'decisions', title: '결정 기록', rel: '.leerness/decisions.md', tail: true },
    { key: 'lessons', title: '교훈 기록', rel: '.leerness/lessons.md', tail: true },
  ],
  '규칙·정책': [
    { key: 'rules', title: '사용자 규칙', rel: '.leerness/rules.md' },
    { key: 'guide', title: '프로젝트 가이드', rel: '.leerness/guideline.md' },
    { key: 'workflow', title: '세션 워크플로', rel: '.leerness/session-workflow.md' },
    { key: 'context', title: '문맥 라우팅', rel: '.leerness/context-routing.md' },
    { key: 'protected', title: '보호 파일', rel: '.leerness/protected-files.md' },
    { key: 'writeback', title: '기록 정책', rel: '.leerness/writeback-policy.md' },
    { key: 'secrets', title: '비밀값 관리 정책', rel: '.leerness/secret-policy.md' },
    { key: 'evidence-policy', title: '검증 증거 기준', rel: '.leerness/test-evidence-policy.md' },
    { key: 'consistency', title: '일관성 정책', rel: '.leerness/consistency-policy.md' },
    { key: 'lazy', title: '누락 작업 방지 정책', rel: '.leerness/anti-lazy-work-policy.md' },
    { key: 'close', title: '세션 마감 정책', rel: '.leerness/session-close-policy.md' },
    { key: 'encoding', title: '인코딩 정책', rel: '.leerness/encoding-policy.md' },
    { key: 'language-policy', title: '언어 정책', rel: '.leerness/language-policy.md' },
    { key: 'agents', title: '공통 에이전트 지침', rel: 'AGENTS.md' },
    { key: 'claude', title: 'Claude 지침', rel: 'CLAUDE.md' },
    { key: 'cursor', title: 'Cursor 지침', rel: '.cursor/rules/leerness.mdc' },
    { key: 'copilot', title: 'Copilot 지침', rel: '.github/copilot-instructions.md' },
  ],
  '프로젝트 설정': [
    { key: 'config', title: '프로젝트 설정', rel: '.leerness/leerness-config.json', lang: 'json' },
    { key: 'roles', title: '역할·모델', rel: '.leerness/agent-roles.json', lang: 'json' },
    { key: 'permissions', title: '에이전트 권한', rel: '.leerness/agent-permissions.json', lang: 'json' },
    { key: 'toggles', title: '저장된 기능 토글', rel: '.leerness/toggles.json', lang: 'json' },
    { key: 'enforce', title: '정책 적용 설정', rel: '.leerness/enforce.json', lang: 'json' },
    { key: 'preview-config', title: '미리보기 설정', rel: '.leerness/preview-config.json', lang: 'json' },
    { key: 'language', title: '프로젝트 언어', rel: '.leerness/LANGUAGE' },
    { key: 'tech', title: '기술 프로필', rel: '.leerness/tech-profile.json', lang: 'json' },
  ],
}).flatMap(([group, sources]) => sources.map(source => ({ ...source, group })));
const DOC_PER_CAP = 64 * 1024;
const DOC_TOTAL_CAP = 512 * 1024;
 
 
 

 
 
 
const _blen = (x) => Buffer.byteLength(x, 'utf8');
function _capDoc(s, cap, tail) {
  s = _txt(s);
  if (_blen(s) <= cap) return { text: s, truncated: false };
  const ls = s.split('\n');
  let acc = 0, keep = 0;
  if (tail) {
    for (let i = ls.length - 1; i >= 0; i--) { const add = (keep ? 1 : 0) + _blen(ls[i]); if (acc + add > cap) break; acc += add; keep++; }
  } else {
    for (let i = 0; i < ls.length; i++) { const add = (keep ? 1 : 0) + _blen(ls[i]); if (acc + add > cap) break; acc += add; keep++; }
  }
   
   
   
   
   
   
  let packed = tail ? ls.slice(ls.length - keep).join('\n') : ls.slice(0, keep).join('\n');
   
   
   
  if (!tail) packed = packed.replace(/\r$/, '');
  const line = (tail ? ls[ls.length - 1 - keep] : ls[keep]) || '';
   
   
  const mustCut = _blen(line) > cap;
  const room = mustCut ? cap - acc - (keep && line ? 1 : 0) : 0;    
  const cps = Array.from(line);
  let n = 0, len = 0;
  if (room > 0) {
    if (tail) { for (let i = cps.length - 1; i >= 0 && len + _blen(cps[i]) <= room; i--) { len += _blen(cps[i]); n++; } }
    else { for (let i = 0; i < cps.length && len + _blen(cps[i]) <= room; i++) { len += _blen(cps[i]); n++; } }
  }
  const part = n ? (tail ? cps.slice(cps.length - n).join('') : cps.slice(0, n).join('')) : '';
  const text = !part ? packed : (!keep ? part : (tail ? part + '\n' + packed : packed + '\n' + part));
  return { text, truncated: true };
}

function localDocumentProof(raw, redacted) {
  const lines = raw.split(/\r?\n/);
  const safe = redacted.split(/\r?\n/);
  if (lines.length !== safe.length) return null;
  const maskedLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== safe[i]) {
      maskedLines.push(i);
      safe[i] = '***';
    }
  }
  return { sha256: createHash('sha256').update(safe.join('\n')).digest('hex'), maskedLines, maxBytes: Buffer.byteLength(raw) + 3 };
}

function buildDocsData(root, nowIso, caps, reader = null) {
  const exists = reader ? reader.exists : file => readCheckedText(file).exists;
  const read = reader ? reader.read : file => readCheckedText(file).text;
  const perCap = (caps && caps.perCap) || DOC_PER_CAP;
  const totalCap = (caps && caps.totalCap) || DOC_TOTAL_CAP;
  const minSlice = Math.max(256, Math.min(2048, Math.floor(totalCap / 8)));
  const files = [];
  let spent = 0;
  for (const [index, d] of DOC_FILES.entries()) {
    const base = { key: d.key, title: d.title, rel: d.rel, group: d.group, lang: d.lang || 'md', tail: !!d.tail };
    const p = path.join(root, d.rel);
    if (!exists(p)) { files.push(Object.assign({}, base, { missing: true, text: '', totalChars: 0, truncated: false })); continue; }
    let raw;
    try { raw = read(p); } catch (error) { if (reader) throw error; files.push(Object.assign({}, base, { unreadable: true, text: '', totalChars: 0, truncated: false })); continue; }
    if (d.key === 'config') {
      try {
        const config = JSON.parse(raw);
        if (!config || typeof config !== 'object' || Array.isArray(config)) throw new TypeError('Expected a configuration object');
        const saved = Object.entries(config).filter(([key, value]) =>
          NONSECRET_KEYS.has(key) && ['boolean', 'number', 'string'].includes(typeof value));
        raw = JSON.stringify(Object.fromEntries(saved), null, 2);
      } catch {
        files.push({ ...base, unreadable: true, text: '', totalChars: 0, truncated: false });
        continue;
      }
    }
     
     
    if (_hasCred(raw)) {
      files.push(Object.assign({}, base, {
        guarded: true, text: '', truncated: false,
        totalChars: raw.length, charsTotal: Array.from(raw).length, totalBytes: _blen(raw), bytes: 0, chars: 0,
      }));
      continue;
    }
    const red = _redact(raw);                        
    const remain = totalCap - spent;
     
     
    if (remain < minSlice) { files.push(Object.assign({}, base, { skipped: true, text: '', totalChars: red.length, totalBytes: _blen(red), bytes: 0, truncated: true, chars: 0, charsTotal: Array.from(red).length })); continue; }
    const reserve = totalCap >= DOC_FILES.length * minSlice ? (DOC_FILES.length - index - 1) * minSlice : 0;
    const c = _capDoc(red, Math.min(perCap, Math.max(minSlice, remain - reserve)), !!d.tail);
    const localSource = c.truncated && d.group === '현황·계획' ? localDocumentProof(raw, red) : null;
    spent += _blen(c.text);                                    
     
     
    files.push(Object.assign({}, base, {
      ...(localSource && { localSource }), text: c.text, totalChars: red.length, totalBytes: _blen(red), bytes: _blen(c.text), truncated: c.truncated,
      chars: Array.from(c.text).length, charsTotal: Array.from(red).length,
    }));
  }
  return { at: nowIso, perCap, totalCap, spent, files };
}

 
function buildGraphData(root, deps = {}) {
  const reader = deps.reader || createSnapshot(root), read = reader.read, exists = reader.exists;
  const { _roadmapData, _loadDecisions, _loadLessons } = deps;
  const rd = (typeof _roadmapData === 'function' ? _roadmapData(root, reader) : {}) || {};
  const decisions = (typeof _loadDecisions === 'function' ? _loadDecisions(root, reader) : []) || [];
  const lessons = (typeof _loadLessons === 'function' ? _loadLessons(root, reader) : []) || [];

  const nodes = []; const byId = new Map(); const byLabel = new Map();
  function add(node) {
    if (byId.has(node.id)) return;
    nodes.push(node); byId.set(node.id, node);
    if (node.label) byLabel.set(_txt(node.label).trim().toLowerCase(), node.id);
  }
   
  for (const t of (rd.tasks || [])) add({ id: t.id, type: 'task', status: t.status || 'requested', label: _trunc(t.request, 64), detail: { request: _txt(t.request), status: _txt(t.status), evidence: _txt(t.evidence), nextAction: _txt(t.nextAction), updated: _txt(t.updated) }, _ms: t.milestones || [] });
   
  for (const m of (rd.milestones || [])) add({ id: m.id, type: 'plan', status: m.status || 'planned', label: _trunc(m.title, 64), detail: { title: _txt(m.title), status: _txt(m.status), progress: _txt(m.progress), doneWhen: _txt(m.doneWhen), nextAction: _txt(m.nextAction) } });
   
  let di = 0; for (const d of decisions) { const id = d.id || ('D-' + (++di)); add({ id, type: 'decision', status: '', label: _trunc(d.decision || d.title || d.text, 64), detail: { decision: _txt(d.decision || d.title), reason: _txt(d.reason), impact: _txt(d.impact), date: _txt(d.date) } }); }
   
  let li = 0; for (const l of lessons) { const id = l.id || ('L-' + (++li)); add({ id, type: 'lesson', status: '', label: _trunc(l.title || l.lesson || l.text, 64), detail: { lesson: _txt(l.title || l.lesson || l.text), tag: _txt(l.tag), date: _txt(l.date) } }); }
   
  let ri = 0; for (const r of (rd.rules || [])) { const id = r.id || ('R-' + (++ri)); add({ id, type: 'rule', status: r.status || '', label: _trunc(r.rule || r.text || r.title, 64), detail: { rule: _txt(r.rule || r.text), trigger: _txt(r.trigger), status: _txt(r.status), lastVerified: _txt(r.lastVerified) } }); }
   
  let si = 0; for (const s of (rd.skills || [])) { const id = s.id || s.name || ('S-' + (++si)); add({ id: 'skill:' + id, type: 'skill', status: '', label: _trunc(s.name || s.title || id, 52), detail: { name: _txt(s.name || id), description: _txt(s.description || s.summary), category: _txt(s.category), source: _txt(s.source) } }); }

   
  const edges = [];
  const _seenEdge = new Set();
  function linkIds(a, b, kind) { if (!(a && b && byId.has(a) && byId.has(b) && a !== b)) return; const k = a + '\u0000' + b; if (_seenEdge.has(k)) return; _seenEdge.add(k); edges.push({ source: a, target: b, kind }); }
  for (const n of nodes) {
    if (n._ms) for (const mid of n._ms) linkIds(n.id, mid, 'milestone');
    const blob = Object.values(n.detail || {}).join(' ');
    for (const m of (blob.match(/\bM-\d{3,}\b/g) || [])) linkIds(n.id, m, 'milestone');
    for (const r of (blob.match(/\b[TURDL]-\d{3,}\b/g) || [])) linkIds(n.id, r, 'ref');
    for (const w of (blob.match(/\[\[([^\]]+)\]\]/g) || [])) { const raw = w.slice(2, -2).trim(); const tid = byLabel.get(raw.toLowerCase()) || (byId.has(raw) ? raw : null); if (tid) linkIds(n.id, tid, 'link'); }
  }
   
  const fg = path.join(root, '.leerness', 'feature-graph.md');
  if (exists(fg)) {
    const fgText = read(fg);
    try {
      for (const line of fgText.split(/\r?\n/)) {
        const m = line.match(/([\w./-]+)\s*(?:->|→|depends on|uses)\s*([\w./-]+)/i);
        if (m) { const a = 'feat:' + m[1], b = 'feat:' + m[2]; add({ id: a, type: 'feature', status: '', label: _trunc(m[1], 40), detail: { feature: m[1] } }); add({ id: b, type: 'feature', status: '', label: _trunc(m[2], 40), detail: { feature: m[2] } }); linkIds(a, b, 'feature'); }
      }
       
       
      if (typeof deps._parseFeatureGraph === 'function') {
        const pf = deps._parseFeatureGraph(fgText) || [];
        for (const f of pf) {
          add({ id: f.id, type: 'feature', status: f.status || '', label: _trunc(f.title || f.id, 48), detail: { title: _txt(f.title), status: _txt(f.status), dependencies: (f.dependsOn || []).join(', '), files: (f.files || []).join(', '), errorModes: (f.errorModes || []).join(', ') } });
        }
        for (const f of pf) {
          for (const d of f.dependsOn || []) linkIds(f.id, d, 'feature');
          for (const a of f.affects || []) linkIds(f.id, a, 'feature');
          for (const c of f.coChangesWith || []) linkIds(f.id, c, 'feature');
        }
      }
    } catch {}
  }

  for (const n of nodes) delete n._ms;   
  const counts = {};
  for (const n of nodes) counts[n.type] = (counts[n.type] || 0) + 1;
   
  const taskLinks = new Map();
  for (const { source, target } of edges) {
    for (const [id, other] of [[source, target], [target, source]]) {
      if (byId.get(id)?.type !== 'task' || !['plan', 'decision'].includes(byId.get(other)?.type)) continue;
      if (!taskLinks.has(id)) taskLinks.set(id, new Set());
      taskLinks.get(id).add(other);
    }
  }
  for (const m of rd.milestones || []) for (const id of m.taskIds || []) {
    if (!taskLinks.has(id)) taskLinks.set(id, new Set());
    taskLinks.get(id).add(m.id);
  }
  const roadmap = {
    milestones: (rd.milestones || []).map(m => ({ id: m.id, title: _trunc(m.title, 90), status: m.status, progress: m.progress, doneWhen: _trunc(m.doneWhen, 1200), nextAction: _trunc(m.nextAction, 400) })),
    tasks: (rd.tasks || []).map(t => ({
      id: t.id,
      links: [...(taskLinks.get(t.id) || [])],
      request: _trunc(t.request, 1200),
      status: t.status,
      nextAction: _trunc(t.nextAction, 800),
      evidence: _trunc(t.evidence, 800),
      updated: _trunc(t.updated, 24),
    })),
    skills: (rd.skills || []).map(s => ({ name: _trunc(s.name || s.id || s, 60) })),
    rules: (rd.rules || []).map(r => ({ rule: _trunc(r.rule || r.text || '', 110), status: r.status })),
  };
  const toggles = (typeof deps._loadToggles === 'function' ? deps._loadToggles(root, reader) : {}) || {};
   
  const tech = (typeof deps._loadTechProfile === 'function' ? (deps._loadTechProfile(root, reader) || null) : null) || { current: { languages: [], services: [] }, history: [] };
  const toggleRegistry = deps._toggleRegistry || {};
   
   
   
   
   
   
   
   
   
   
   
   
   
  const MAXD = 200;                                 
  const _deepSafe = (v, path, depth) => {
    if (typeof v === 'string') return _safe(v);
    if (!v || typeof v !== 'object') return v;
    const dep = depth || 0;
    if (dep > MAXD) return _GUARD_TXT;              
    const p = path || new Set();
    if (p.has(v)) return null;                      
    p.add(v);
    try {
      if (Array.isArray(v)) return v.map(x => _deepSafe(x, p, dep + 1));
      const o = Object.create(null);
      for (const k of Object.keys(v)) {
        if (k !== '__proto__') o[_safe(k)] = _deepSafe(v[k], p, dep + 1);
      }
      return o;
    } finally {
      p.delete(v);                                  
    }
  };
   
  const docs = buildDocsData(root, deps.nowIso || new Date().toISOString(), null, reader);
   
   
   
  const ops = collectOpsData(root, rd, reader);
  const { worktrees, branches, baseBranch, gitRoot } = collectWorktreesAndBranches(root);
  const volumeTree = collectVolumeTree(root, rd, decisions, lessons, ops, worktrees, gitRoot, deps.out);
  const safe = _deepSafe({
    project: rd.project || path.basename(root), version: rd.version || '',
    generatorVersion: require('../package.json').version, windows: process.platform === 'win32',
    generatedAt: docs.at, worktrees, branches, baseBranch, ops, volumeTree,
    counts, nodes, edges, roadmap, toggles, toggleRegistry, tech,
  });
  safe.docs = docs;
  reader.verify();
  return safe;
}

 
function graphHtmlCmd(root, deps = {}, outFile) {
  root = absRoot(root);
  const { has, quiet } = deps;   
  const out = outFile || (has && has('--out') && deps.arg ? path.resolve(root, deps.arg('--out')) : path.join(root, 'leerness.html'));
   
  const data = withStateLock(out, () => {
    assertWriteAllowed(out); mkdirp(path.dirname(out));
    const target = captureMemoryOutput(out), reader = deps.reader || createSnapshot(root);
    const result = buildGraphData(root, { ...deps, reader, out });
    // The volume tree carries the dependency relationships. Only the memory
    // ledgers need harness nodes in addition to the bounded roadmap summary.
    const { nodes, edges, counts, ...viewer } = result;
    viewer.nodes = nodes.filter(n => ['decision', 'lesson', 'rule', 'skill'].includes(n.type) || (n.type === 'feature' && /^F-\d+$/.test(n.id)));
    function compactVolumeNode(node) {
      const packed = { ...node };
      for (const key of VOLUME_LIST_FIELDS) {
        if (!packed[key]?.length) delete packed[key];
      }
      if (node.children) packed.children = node.children.map(compactVolumeNode);
      return packed;
    }
    viewer.volumeTree = { ...viewer.volumeTree, root: compactVolumeNode(viewer.volumeTree.root) };
    const json = JSON.stringify(viewer).replace(/</g, '\\u003c');
    const html = TEMPLATE.replace('/*__DATA__*/null', () => json);
    reader.verify();
    publishMemoryOutput(target, out, Buffer.from(html));
    return result;
  });
  const summary = { ok: true, file: out, nodes: data.nodes.length, edges: data.edges.length, counts: data.counts,
    worktrees: data.worktrees.length, branches: data.branches.length, files: data.volumeTree.root.files, partial: data.volumeTree.truncatedScan };
  if (has && has('--json')) { process.stdout.write(JSON.stringify(summary, null, 2) + '\n'); return summary; }
  if (!quiet) {
    log(`leerness.html → ${out}`);
    log(`  ${data.nodes.length} nodes · ${data.edges.length} links · ${Object.entries(data.counts).map(([k, v]) => k + ':' + v).join(' ')}`);
    log(`  open in a browser to explore worktrees, files, project status and saved documents.`);
  }
  return summary;
}

module.exports = { graphHtmlCmd, buildGraphData, buildDocsData, _capDoc, DOC_FILES, DOC_PER_CAP, DOC_TOTAL_CAP };
