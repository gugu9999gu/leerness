'use strict';
const path = require('node:path');
const { absRoot } = require('./io');
const { readCheckedText: _readCheckedText } = require('./managed-text');
const { PERMISSION_TIERS, _tierRank, _requiredTier, _policyAllows } = require('./pure-utils');
function _policyFile(root) { return path.join(absRoot(root), '.leerness', 'policy.json'); }
function _loadPolicy(root, reader = null) {
  const f = _policyFile(root), def = { schemaVersion: 1, allowedTier: 'project-write', enforce: false };
  const input = reader ? { exists: reader.exists(f), text: reader.read(f) } : _readCheckedText(f);
  if (!input.exists) return def;
  let value;
  try { value = JSON.parse(input.text); }
  catch { throw Object.assign(new Error('Policy JSON is invalid; preserve the original and repair it: ' + f), { code: 'E_STORE_CORRUPT', file: f, storeRead: true }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (value.schemaVersion !== undefined && value.schemaVersion !== 1)
    || !PERMISSION_TIERS.includes(value.allowedTier)
    || (value.enforce !== undefined && typeof value.enforce !== 'boolean')) {
    throw Object.assign(new Error('Policy input is invalid; preserve the original and repair it: ' + f), { code: 'E_STORE_INVALID', file: f, storeRead: true });
  }
  return { ...value, schemaVersion: 1, allowedTier: value.allowedTier, enforce: !!value.enforce };
}

function _policyEnforce(root, cmd, minTier) {
  const p = _loadPolicy(root);
  const enforce = p.enforce || process.env.LEERNESS_ENFORCE_POLICY === '1';
  let required = _requiredTier(cmd);
  if (minTier && _tierRank(minTier) > _tierRank(required)) required = minTier;
  const allowed = _policyAllows(p.allowedTier, required);
  const label = Array.isArray(cmd) ? cmd[0] : cmd;
  if (enforce && !allowed) return { allowed: false, required, allowedTier: p.allowedTier, reason: `정책 차단: '${label}' 는 '${required}' 등급 필요 (허용 '${p.allowedTier}'). 해제: leerness policy set ${required} 또는 LEERNESS_ENFORCE_POLICY 해제` };
  return { allowed: true, required, allowedTier: p.allowedTier, advisory: !allowed };
}
module.exports = { _policyFile, _loadPolicy, _policyEnforce };
