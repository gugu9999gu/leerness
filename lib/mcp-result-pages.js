'use strict';
const { createHash, createHmac, randomBytes } = require('node:crypto');

function pageSize(input) {
  const size = Math.floor(Number(input));
  return Number.isSafeInteger(size) && size > 0 ? size : 50000;
}

function resultPage(text, isError, offset, size, encode = String) {
  const chunk = text.slice(offset, offset + size);
  const result = { content: [{ type: 'text', text: chunk }], isError };
  const next = offset + chunk.length;
  if (next < text.length) {
    result.nextCursor = encode(next);
    result._truncated = { totalLength: text.length, returned: chunk.length, hint: 'args._cursor=' + result.nextCursor + ' 로 다음 청크 호출 가능' };
  }
  return result;
}

function createWritePages({ limit = 32, maxChars = 64 * 1024 * 1024 } = {}) {
  const entries = new Map();
  let chars = 0;
  const secret = randomBytes(32);
  function cursorFor(token, offset) {
    const address = token + '.' + offset;
    return address + '.' + createHmac('sha256', secret).update(address).digest('hex').slice(0, 32);
  }
  const key = (name, argv, session) => createHash('sha256').update(JSON.stringify([name, argv, session])).digest('hex');
  function first(name, argv, session, text, isError, size) {
    if (text.length <= size || text.length > maxChars) return resultPage(text, isError, 0, text.length);
    while (entries.size >= limit || chars + text.length > maxChars) {
      const oldest = entries.keys().next().value;
      chars -= entries.get(oldest).text.length;
      entries.delete(oldest);
    }
    const token = randomBytes(16).toString('hex');
    entries.set(token, { text, isError, key: key(name, argv, session) });
    chars += text.length;
    return resultPage(text, isError, 0, size, offset => cursorFor(token, offset));
  }
  function read(name, argv, session, cursor, size) {
    const match = typeof cursor === 'string' && /^([0-9a-f]{32})\.([1-9]\d{0,8})\.[0-9a-f]{32}$/.exec(cursor);
    const entry = match && entries.get(match[1]);
    if (!entry || entry.key !== key(name, argv, session)) return null;
    const offset = Number(match[2]);
    if (cursor !== cursorFor(match[1], offset) || offset >= entry.text.length) return null;
    return resultPage(entry.text, entry.isError, offset, size, next => cursorFor(match[1], next));
  }
  return { first, read };
}
module.exports = { createWritePages, resultPage, pageSize };
