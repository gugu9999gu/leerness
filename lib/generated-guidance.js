'use strict';
const crypto = require('crypto');
const legacy = require('./generated-guidance-legacy.json');
const normalize = text => String(text).replace(/\r\n/g, '\n').trimEnd();
const hash = text => crypto.createHash('sha256').update(text).digest('hex');

function record(files) {
  return Object.fromEntries(Object.entries(files).filter(([name]) => /\.(?:md|mdc)$/.test(name))
    .map(([name, text]) => {
      const content = normalize(text);
      return [name, { length: content.length, sha256: hash(content) }];
    }));
}

function previousTemplate(file, previous, provenance) {
  const content = normalize(previous);
  const candidates = provenance && Object.prototype.hasOwnProperty.call(provenance, file)
    ? [provenance[file]] : (legacy[file] || []);
  for (const candidate of candidates) {
    if (!candidate || !Number.isSafeInteger(candidate.length) || candidate.length < 1
        || candidate.length > content.length || !/^[a-f0-9]{64}$/.test(candidate.sha256)) continue;
    const prefix = content.slice(0, candidate.length);
    if (content.length !== candidate.length && content[candidate.length] !== '\n') continue;
    if (hash(prefix) === candidate.sha256) return prefix;
  }
  return '';
}

module.exports = { record, previousTemplate };
