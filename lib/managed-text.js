'use strict';
 
 
const path = require('path');
const fs = require('fs');
const { TextDecoder } = require('util');
const { captureCheckedFileInput, assertCheckedFileCurrent } = require('./memory-input');
const { captureMemoryOutput, publishMemoryOutput } = require('./memory-output');
const { isStateLockHeld } = require('./state-lock');
const { assertNotDryRun } = require('./io');
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const edits = new WeakMap();
 
 
 
 
 
const { setErrorLanguage, errorLanguage } = require('./error-language');
const korean = () => errorLanguage() === 'ko';
const error = (code, file, reason, reasonKo) => Object.assign(new Error(korean()
  ? `${reasonKo}: ${file}. 원본을 보존하고 확인한 뒤 다시 시도하세요.`
  : `Managed text ${reason}: ${file}. Preserve the original and retry after checking it.`
), { code, file });
function requireLock(file) {
  if (isStateLockHeld(file)) return;
   
   
  assertNotDryRun(file);
  throw error('E_TEXT_LOCK', file, 'requires its existing state lock', '관리 문서는 해당 상태 잠금을 잡은 상태에서만 편집할 수 있습니다');
}
function decodeText(bytes, file, decoder = new TextDecoder('utf-8', { fatal: true }), options) {
  try { return decoder.decode(bytes, options); }
  catch { throw error('E_TEXT_ENCODING', file, 'has invalid UTF-8; no replacement was attempted', '관리 문서에 UTF-8 로 읽을 수 없는 바이트가 있어 대체 문자로 바꾸지 않았습니다'); }
}
// Validate omitted text on an already checked descriptor without retaining its body.
function digestTextFile(fd, file, size) {
  const hash = require('node:crypto').createHash('sha256');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const buffer = Buffer.allocUnsafe(Number(size < 65536n ? size : 65536n));
  let length = 0;
  while (BigInt(length) < size) {
    const remaining = size - BigInt(length);
    const wanted = Number(remaining < BigInt(buffer.length) ? remaining : BigInt(buffer.length));
    const count = fs.readSync(fd, buffer, 0, wanted, null);
    if (!count) break;
    const chunk = buffer.subarray(0, count);
    decodeText(chunk, file, decoder, { stream: true });
    hash.update(chunk);
    length += count;
  }
  decodeText(undefined, file, decoder);
  return { length, sha256: hash.digest('hex') };
}
function readCheckedText(file) {
  try {
    try { fs.lstatSync(path.dirname(file)); }
    catch (error) {
      if (error.code === 'ENOENT') return { exists: false, text: '' };
      error.code = 'E_STORE_UNREADABLE'; error.file = file; throw error;
    }
    const input = captureCheckedFileInput(file, { maxBytes: MAX_TEXT_BYTES });
    return { exists: input.exists, text: input.exists ? decodeText(input.bytes, file) : '' };
  } catch (error) {
    if (error.code === 'E_TEXT_ENCODING') error.code = 'E_STORE_CORRUPT';
    if (error.code === 'E_STORE_LIMIT') error.code = 'E_STORE_INVALID';
    error.storeRead = true;
    throw error;
  }
}
function validateText(text, file) {
  if (typeof text !== 'string') throw error('E_TEXT_TYPE', file, 'replacement must be a string', '관리 문서의 새 내용은 문자열이어야 합니다');
   
   
  if (/[\uD800-\uDFFF]/u.test(text)) throw error('E_TEXT_ENCODING', file, 'replacement contains an unpaired surrogate',
    '관리 문서의 새 내용에 짝이 없는 서로게이트 문자가 있습니다');
}
function captureTextEdit(file, { maxBytes = MAX_TEXT_BYTES } = {}) {
  file = path.resolve(file);requireLock(file);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > MAX_TEXT_BYTES) {
    throw error('E_TEXT_LIMIT', file, 'requires a byte limit within the 4 MiB boundary', '관리 문서의 바이트 한도는 4 MiB 이내여야 합니다');
  }
  const input = captureCheckedFileInput(file, { maxBytes });
  const bytes = input.bytes || Buffer.alloc(0);
  const text = decodeText(bytes, file);
  const bom = bytes.subarray(0, 3).equals(Buffer.from([0xEF, 0xBB, 0xBF]));
  const output = captureMemoryOutput(file, { maxBytes });
  assertCheckedFileCurrent(input, file);
  if (input.exists !== output.exists || (input.exists && !bytes.equals(output.bytes))) {
    throw error('E_TEXT_CHANGED', file, 'changed while preparing the edit', '관리 문서가 편집을 준비하는 동안 바뀌었습니다');
  }
  const edit = Object.freeze({ text, exists: input.exists });
  edits.set(edit, { file, input, output, bom, maxBytes, used: false });
  return edit;
}
function prepareTextEdit(edit, file, text) {
  const record = edits.get(edit);file = path.resolve(file);
  if (!record || record.used || record.file !== file) throw error('E_TEXT_SNAPSHOT', file, 'requires an unused snapshot for this exact path',
    '관리 문서 편집에는 이 경로에서 읽고 아직 쓰지 않은 스냅숏이 필요합니다');
  requireLock(file);
  validateText(text, file);
  const length = Buffer.byteLength(text, 'utf8') + (record.bom ? 3 : 0);
  if (length > record.maxBytes) throw error('E_TEXT_LIMIT', file,
    record.maxBytes === MAX_TEXT_BYTES ? 'replacement exceeds the 4 MiB boundary' : `replacement exceeds the ${record.maxBytes} byte boundary`,
    record.maxBytes === MAX_TEXT_BYTES ? '관리 문서의 새 내용이 4 MiB 한도를 넘습니다' : `관리 문서의 새 내용이 ${record.maxBytes} 바이트 한도를 넘습니다`);
  const bytes = Buffer.from((record.bom ? '\uFEFF' : '') + text, 'utf8');
  assertCheckedFileCurrent(record.input, file);
  return { record, bytes, file };
}
 
 
function assertTextEditCurrent(edit, file, text) { prepareTextEdit(edit, file, text); }
function preserveMalformedJson(edit, file, replacement) {
  const { record } = prepareTextEdit(edit, file, replacement);
  if (!edit.exists) return null;
  try { JSON.parse(edit.text); return null; }
  catch (e) { if (!(e instanceof SyntaxError)) throw e; }

  const original = record.input.bytes;
  const name = path.basename(file) + '.corrupt-' + require('node:crypto').randomUUID();
  const backup = path.join(path.dirname(record.file), name);
  require('./io').assertWriteAllowed(backup);
  const sink = require('./memory-recovery-sink').createRecoverySink(fs, path.dirname(backup), {
    maxChunkBytes: MAX_TEXT_BYTES, maxBytes: record.maxBytes, maxFiles: 1,
  });
  try { sink.write(name, write => write(original)); }
  finally { sink.close(); }
  const saved = captureCheckedFileInput(backup, { maxBytes: record.maxBytes });
  if (!saved.exists || !saved.bytes.equals(original)) {
    throw error('E_TEXT_BACKUP', backup, 'could not verify the recovery copy', '원본 복구 사본을 확인할 수 없습니다');
  }
  assertCheckedFileCurrent(record.input, record.file);
  return backup;
}
function publishTextEdit(edit, file, text) {
  const prepared = prepareTextEdit(edit, file, text);
   
   
  prepared.record.used = true;
  return publishMemoryOutput(prepared.record.output, prepared.file, prepared.bytes);
}
module.exports = { readCheckedText, captureTextEdit, assertTextEditCurrent, preserveMalformedJson, publishTextEdit, decodeText, digestTextFile, validateText, setErrorLanguage, MAX_TEXT_BYTES };
