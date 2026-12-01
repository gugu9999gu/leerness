'use strict';

const path = require('node:path');
const fs = require('node:fs');
const foldedEntries = new WeakMap();
const JS_SOURCE = /\.(?:[cm]?js|jsx|tsx?)$/i;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const MAX_SOURCE_CHARS = 4 * 1024 * 1024;
const MAX_TOKENS = 500000;
const ASSIGNMENTS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const REGEX_PREFIX = new Set(['(', '[', '{', '=', '=>', ',', ':', ';', '?', '!', '~', '+', '-', '*', '/', '%', '&', '|', '^', '&&', '||', '??', 'return', 'throw', 'case', 'delete', 'void', 'typeof', 'yield', 'await', 'else', 'do', 'in', 'of']);

function inspectJavaScript(text) {
  if (text.length > MAX_SOURCE_CHARS) return { tokens: [], mask: '', valid: false };
  const tokens = [], hidden = [];
  let valid = true, bounded = false, templateDepth = 0;
  function quoted(start, quote) {
    let i = start + 1;
    while (i < text.length) {
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i++] === quote) return i;
      if (text[i - 1] === '\n' || text[i - 1] === '\r') break;
    }
    valid = false; return text.length;
  }
  function regexp(start) {
    let i = start + 1, bracket = false;
    while (i < text.length && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i] === '[') bracket = true;
      if (text[i] === ']') bracket = false;
      if (text[i++] === '/' && !bracket) {
        while (/[a-z]/i.test(text[i] || '') && i < text.length) i++;
        return i;
      }
    }
    valid = false; return text.length;
  }
  function template(start) {
    if (templateDepth >= 64) { bounded = true; valid = false; return text.length; }
    templateDepth++;
    let i = start + 1;
    while (i < text.length) {
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i] === '`') { templateDepth--; return i + 1; }
      if (text[i] === '$' && text[i + 1] === '{') i = region(i + 2, false);
      else i++;
    }
    templateDepth--; valid = false; return i;
  }
  function region(start, emit) {
    const local = [], stack = [];
    let i = start, depth = 0;
    while (i < text.length) {
      if (local.length >= MAX_TOKENS || stack.length >= 4096 || bounded) { bounded = true; valid = false; return text.length; }
      const c = text[i], next = text[i + 1], begin = i;
      if (/\s/.test(c)) { i++; continue; }
      if ((i === 0 && c === '#' && next === '!') || (c === '/' && next === '/')) {
        i = text.indexOf('\n', i); if (i < 0) i = text.length;
        if (emit) hidden.push([begin, i]); continue;
      }
      if (c === '/' && next === '*') {
        const end = text.indexOf('*/', i + 2);
        if (end < 0) valid = false;
        i = end < 0 ? text.length : end + 2;
        if (emit) hidden.push([begin, i]); continue;
      }
      let value, type = 'punctuation';
      const previous = local[local.length - 1];
      if (c === '"' || c === "'") {
        i = quoted(i, c); type = 'string';
        const raw = text.slice(begin + 1, i - 1);
        value = raw.includes('\\') ? null : raw;
        if (emit) hidden.push([begin, i]);
      } else if (c === '`') {
        i = template(i); type = 'literal'; value = null;
        if (emit) hidden.push([begin, i]);
      } else if (c === '/' && (!previous || REGEX_PREFIX.has(previous.value) || previous.value === '}' || previous.controlClose)) {
        i = regexp(i); type = 'literal'; value = null;
        if (emit) hidden.push([begin, i]);
      } else if (/[A-Za-z_$]/.test(c)) {
        i++; while (i < text.length && /[\w$]/.test(text[i])) i++;
        value = text.slice(begin, i); type = 'identifier';
      } else if (/\d/.test(c)) {
        i++; while (i < text.length && /[\w.]/.test(text[i])) i++;
        value = text.slice(begin, i); type = 'number';
      } else {
        const operator = /^(?:>>>=|&&=|\|\|=|\?\?=|\*\*=|<<=|>>=|===|!==|=>|==|!=|\?\.|&&|\|\||\?\?|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|\.\.\.)/.exec(text.slice(i, i + 4));
        value = operator ? operator[0] : c; i += value.length;
      }
      if (!emit && type === 'punctuation' && value === '}' && !stack.length) return i;
      const token = { value, type, start: begin, end: i, depth,
        lineBreak: !!previous && /[\r\n\u2028\u2029]/.test(text.slice(previous.end, begin)) };
      if (type === 'punctuation' && '([{'.includes(value) && value?.length === 1) {
        stack.push(local.length);
        if (value === '{') depth++;
      } else if (type === 'punctuation' && ')]}'.includes(value) && value?.length === 1) {
        const openIndex = stack.pop(), open = local[openIndex];
        if (!open || '([{'.indexOf(open.value) !== ')]}'.indexOf(value)) valid = false;
        else {
          open.close = local.length; token.open = openIndex;
          if (value === '}') depth--;
          if (value === ')') token.controlClose = /^(?:if|while|for|with|switch|catch)$/.test(local[openIndex - 1]?.value);
        }
      }
      local.push(token);
    }
    if (stack.length || !emit) valid = false;
    if (emit) for (const token of local) tokens.push(token);
    return i;
  }
  region(0, true);
  if (bounded) return { tokens: [], mask: '', valid: false };
  let cursor = 0;
  const pieces = [];
  for (const [start, end] of hidden) {
    pieces.push(text.slice(cursor, start), text.slice(start, end).replace(/[^\r\n]/g, ' ')); cursor = end;
  }
  pieces.push(text.slice(cursor));
  return { tokens, mask: pieces.join(''), valid };
}

function* codeMatches(regex, text, mask) {
  const search = new RegExp(regex.source, regex.flags.replace(/[gy]/g, '') + 'g');
  for (const match of text.matchAll(search)) if (mask === undefined || /\S/.test(mask.slice(match.index, match.index + 1))) yield match;
}

function hasCodeMatch(regex, text, mask) {
  for (const match of codeMatches(regex, text, mask)) if (match) return true;
  return false;
}

function unbound(tokens, name, usage) {
  return tokens.every((token, i) => token.type !== 'identifier' || token.value !== name ||
    tokens[i - 1]?.value === '.' || tokens[i - 1]?.value === '?.' || usage(tokens, i));
}

function statementStart(tokens, index) {
  const previous = tokens[index - 1], current = tokens[index];
  return !previous || previous.type === 'punctuation' && [';', '}'].includes(previous.value) ||
    !!current?.lineBreak && !previous.controlClose && !['else', 'do', 'new', 'await', 'yield'].includes(previous.value) &&
    (previous.type !== 'punctuation' || [')', ']', '++', '--'].includes(previous.value));
}

function reassignedNames(tokens) {
  const names = new Set();
  let visited = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], previous = tokens[i - 1], next = tokens[i + 1];
    if (token.type === 'identifier' && !['.', '?.'].includes(previous?.value) &&
        (ASSIGNMENTS.has(next?.value) && !['const', 'let', 'var'].includes(previous?.value) ||
          ['++', '--'].includes(next?.value) || ['++', '--'].includes(previous?.value) || ['in', 'of'].includes(next?.value))) names.add(token.value);
    if (ASSIGNMENTS.has(next?.value) && token.type === 'punctuation' && [']', '}'].includes(token.value) && token.open !== undefined) {
      for (let j = token.open + 1; j < i; j++) {
        if (++visited > MAX_TOKENS) return null;
        if (tokens[j].type === 'identifier') names.add(tokens[j].value);
      }
    }
  }
  return names;
}

function observedEntry(candidate, entries) {
  if (entries.has(candidate)) return { kind: entries.get(candidate), path: candidate };
  if (process.platform !== 'win32') return {};
  let folded = foldedEntries.get(entries);
  if (!folded) {
    folded = new Map();
    for (const file of entries.keys()) { const key = file.toLowerCase(); folded.set(key, folded.has(key) ? null : file); }
    foldedEntries.set(entries, folded);
  }
  const known = folded.get(candidate.toLowerCase());
  if (known === undefined) return {};
  if (known === null || entries.get(known) === 'unknown') return { kind: 'unknown' };
  try {
    const actual = fs.lstatSync(candidate, { bigint: true }), original = fs.lstatSync(known, { bigint: true });
    const kind = entries.get(known);
    if (actual.ino > 0n && actual.ino === original.ino && actual.dev === original.dev &&
        (kind === 'file' && actual.isFile() && original.isFile() || kind === 'directory' && actual.isDirectory() && original.isDirectory())) return { kind, path: known };
  } catch {}
  return { kind: 'unknown' };
}

function resolveRelative(specifier, file, entries) {
  if (!specifier || !/^\.\.?\//.test(specifier)) return null;
  const base = path.resolve(path.dirname(file), specifier);
  for (const candidate of [base, base + '.js', base + '.json', base + '.node']) {
    const entry = observedEntry(candidate, entries);
    if (entry.kind === 'unknown') return null;
    if (entry.kind === 'file') return entry.path;
  }
  const directory = observedEntry(base, entries);
  if (directory.kind !== 'directory' || observedEntry(path.join(directory.path, 'package.json'), entries).kind) return null;
  for (const candidate of [path.join(base, 'index.js'), path.join(base, 'index.json'), path.join(base, 'index.node')]) {
    const entry = observedEntry(candidate, entries);
    if (entry.kind === 'unknown') return null;
    if (entry.kind === 'file') return entry.path;
  }
  return null;
}

function possibleRequireTarget(text, file, target, entries) {
  target = observedEntry(target, entries).path || target;
  const literal = /\brequire\s*\(\s*(['"])(\.\.?\/[^'"\\\r\n]*)\1\s*\)/g;
  for (const match of text.matchAll(literal)) if (resolveRelative(match[2], file, entries) === target) return true;
  return false;
}

function requiresTarget(discovery, file, target, entries) {
  target = observedEntry(target, entries).path || target;
  const { tokens, valid } = discovery;
  if (!valid || !unbound(tokens, 'require', (ts, i) =>
    !['function', 'class', 'new'].includes(ts[i - 1]?.value) && ['(', '.', '?.'].includes(ts[i + 1]?.value))) return false;
  for (let i = 0; i < tokens.length - 3; i++) {
    if (tokens[i].type !== 'identifier' || tokens[i].value !== 'require' || ['.', '?.'].includes(tokens[i - 1]?.value) ||
        tokens[i + 1].value !== '(' || tokens[i + 2].type !== 'string' || tokens[i + 3].value !== ')') continue;
    if (resolveRelative(tokens[i + 2].value, file, entries) === target) return true;
  }
  return false;
}

function commonJsDeclarations(discovery) {
  const { tokens, valid } = discovery;
  if (!valid || !unbound(tokens, 'module', (ts, i) => ts[i + 1]?.value === '.' && ts[i + 2]?.value === 'exports') ||
      !unbound(tokens, 'exports', (ts, i) => ts[i + 1]?.value === '.')) return [];
  const reassigned = reassignedNames(tokens);
  if (!reassigned) return [];
  const declarations = new Map(), duplicates = new Set();
  const add = (name, token) => { if (declarations.has(name)) duplicates.add(name); declarations.set(name, token); };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i], name = tokens[i + 1];
    if (token.type !== 'identifier' || token.depth !== 0 || name?.type !== 'identifier') continue;
    const start = statementStart(tokens, i) || tokens[i - 1]?.value === 'async' && statementStart(tokens, i - 1);
    if ((token.value === 'function' || token.value === 'class') && start) add(name.value, token);
    if (start && ['const', 'let', 'var'].includes(token.value) && tokens[i + 2]?.value === '=') {
      const value = tokens[i + 3];
      let local = ['string', 'number'].includes(value?.type) || ['function', 'class', '{', '[', 'true', 'false', 'null'].includes(value?.value);
      if (value?.value === 'async') local = tokens[i + 4]?.value === 'function' || tokens[i + 5]?.value === '=>' || tokens[tokens[i + 4]?.close + 1]?.value === '=>';
      if (value?.type === 'identifier' && tokens[i + 4]?.value === '=>') local = true;
      if (value?.value === '(' && tokens[value.close + 1]?.value === '=>') local = true;
      if (local) add(name.value, token);
    }
  }
  const exports = [], names = new Set();
  let objectAssignments = 0, propertyAssignments = 0, uncertain = false;
  const exported = (name, local) => {
    if (IDENTIFIER.test(name || '') && !name.startsWith('_') && declarations.has(local) && !duplicates.has(local)) {
      if (names.has(name)) uncertain = true;
      names.add(name); exports.push({ name, local, start: declarations.get(local).start });
    }
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'identifier' || ['.', '?.'].includes(tokens[i - 1]?.value)) continue;
    let end;
    if (token.value === 'module' && tokens[i + 1]?.value === '.' && tokens[i + 2]?.value === 'exports') end = i + 3;
    else if (token.value === 'exports') end = i + 1;
    else continue;
    if (token.depth !== 0 || !statementStart(tokens, i)) { uncertain = true; continue; }
    if (tokens[end]?.value === '.') {
      const name = tokens[end + 1], value = tokens[end + 3];
      if (tokens[end + 2]?.value !== '=') { uncertain = true; continue; }
      propertyAssignments++;
      if (name?.type !== 'identifier' || value?.type !== 'identifier' || !statementEnd(tokens, end + 4)) { uncertain = true; continue; }
      exported(name.value, value.value);
    } else if (token.value === 'module' && tokens[end]?.value === '=') {
      objectAssignments++;
      const value = tokens[end + 1];
      if (value?.type === 'identifier' && statementEnd(tokens, end + 2)) exported(value.value, value.value);
      else if (value?.value === '{' && value.close !== undefined && statementEnd(tokens, value.close + 1)) {
        let j = end + 2;
        while (j < value.close) {
          const name = tokens[j++];
          if (name.type !== 'identifier') { uncertain = true; break; }
          let local = name.value;
          if (tokens[j]?.value === ':') { j++; local = tokens[j++]?.value; }
          exported(name.value, local);
          if (j < value.close && tokens[j++]?.value !== ',') { uncertain = true; break; }
        }
      } else uncertain = true;
    } else uncertain = true;
  }
  if (uncertain || objectAssignments > 1 || (objectAssignments && propertyAssignments)) return [];
  return exports.filter(entry => !reassigned.has(entry.local));
}

function statementEnd(tokens, index) {
  return index >= tokens.length || tokens[index].value === ';' ||
    tokens[index].lineBreak && statementStart(tokens, index) && tokens[index].depth === 0 &&
    ['const', 'let', 'var', 'function', 'class', 'module', 'exports', 'throw'].includes(tokens[index].value);
}

module.exports = { JS_SOURCE, inspectJavaScript, codeMatches, hasCodeMatch, possibleRequireTarget, requiresTarget, commonJsDeclarations };
