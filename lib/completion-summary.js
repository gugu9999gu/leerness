'use strict';
const { _isDoneStatus } = require('./pure-utils');
function missingEvidence(value) {
  const text = String(value || '').trim();
  return !text || /^(user-request|n\/?a|tbd|todo|wip|none|nil|x|-+|\.+|\?+)$/i.test(text) || /^plan:M-\d{4,}$/i.test(text);
}
function summarize(rows) {
  const done = rows.filter(row => _isDoneStatus(row.status));
  const missing = done.filter(row => missingEvidence(row.evidence));
  return {statusBasis:'recorded_status', declaredDone:done.length, withEvidence:done.length - missing.length, withoutEvidence:missing.length, evidenceMissingIds:missing.map(row => row.id), verification:'not_run'};
}
module.exports = { missingEvidence, summarize };
