'use strict';
const { _cellUnescape } = require('./pure-utils');
const ROW = /^\|\s*(?:T|M|D|R|UR|F|P)-\d{3,}\s*\|/;
function isProgressTableHeader(line, separatorLine = '') {
  if (!/^\|/.test(line)) return false;
  const header = line.split(/(?<!\\)\|/).slice(1, -1);
  const separator = separatorLine.split('|').slice(1, -1);
  return header.length === 6 && separator.length === 6
    && separator.every(cell => /^\s*:?-{3,}:?\s*$/.test(cell));
}
function isCompleteProgressHeader(line, separatorLine = '') {
  return /^\|\s*ID\s*\|\s*Status\s*\|/i.test(line) && isProgressTableHeader(line, separatorLine);
}
function parseProgressRows(text, options = {}) {
  if (options.missing && !text) return [];
  const rows = [];
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/);
  const korean = () => (typeof options.language === 'function' ? options.language() : options.language) === 'ko';
  const invalid = () => { throw Object.assign(new Error(korean()
    ? 'progress-tracker.md의 작업 표가 없거나 행이 손상·중복되었습니다. 작업 상태를 읽거나 쓰기 전에 원본을 복구하세요.'
    : 'progress-tracker.md has no complete task table or contains damaged/duplicate task rows. Restore or repair the source before reading or writing task state.'), { code: 'E_PROGRESS_TABLE_INVALID' }); };
  const seen = new Map();
  let completeHeader = false;
  let shaped = 0, malformed = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (isCompleteProgressHeader(line, lines[index + 1])) completeHeader = true;
    if (!/^\s*\|\s*(?:T|M|D|R|UR|F|P)-/.test(line)) continue;
    shaped++;
    if (!ROW.test(line) || !/\|\s*$/.test(line)) { malformed++; continue; }
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map(s => _cellUnescape(s).trim());
    if (cells.length !== 6) { malformed++; continue; }
    const [id, status, request, evidence, nextAction, updated] = cells;
    if (seen.has(id) && !(options.repairExactDuplicates === true && seen.get(id) === line)) invalid();
    seen.set(id, line);
    rows.push({ id, status, request, evidence, nextAction, updated });
  }
  if (malformed) {
    if (!options.file) invalid();
    const message = korean()
      ? `progress-tracker.md 행 손실 위험 — 행-모양 ${shaped}건 중 ${rows.length}건만 파싱 가능(셀 부족/형식 이상). 쓰면 나머지 ${malformed}행이 사라지므로 중단합니다(데이터 보호): ${options.file} 의 해당 행을 6칸으로 고치거나 .leerness/archive 백업 복원 후 재시도`
      : `progress-tracker.md row loss risk — only ${rows.length} of ${shaped} row-shaped lines can be parsed (missing cells or malformed). Writing would drop the other ${malformed} row(s), so the write stopped to protect the data: give the malformed row(s) six cells in ${options.file} or restore a backup from .leerness/archive, then retry`;
    throw Object.assign(new Error(message), { code: 'E_PROGRESS_ROW_LOSS' });
  }
  if (!rows.length && !completeHeader) invalid();
  return rows;
}
function rawProgressRow(bytes, id) {
  if (!Buffer.isBuffer(bytes) || typeof id !== 'string' || !/^(?:T|M|D|R|UR|F|P)-\d{3,32}$/.test(id)) return null;
  const prefix = new RegExp('^\\|\\s*' + id + '\\s*\\|');
  let start = 0, found = null;
  while (start < bytes.length) {
    let end = bytes.indexOf(10, start);
    end = end === -1 ? bytes.length : end + 1;
    const raw = bytes.subarray(start, end);
    if (prefix.test(raw.toString('utf8').replace(/^\ufeff/, ''))) {
      if (found) throw Object.assign(new Error('Duplicate task source.'), { code: 'task_source_invalid' });
      found = raw;
    }
    start = end;
  }
  return found;
}
module.exports = { parseProgressRows, rawProgressRow, isCompleteProgressHeader, isProgressTableHeader, ROW };
