const { createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');

const extendedPrefix = 'sha256:';
const digest = (password) => createHash('sha256').update(password).digest('base64');

async function hashPassword(password) {
  // bcrypt reads at most 72 bytes. Encode a fixed-length digest so longer
  // passwords work, while the prefix identifies hashes created by this version.
  return extendedPrefix + await bcrypt.hash(digest(password), 12);
}

function verifyPassword(password, hash) {
  if (hash.startsWith(extendedPrefix)) {
    return bcrypt.compare(digest(password), hash.slice(extendedPrefix.length));
  }
  return bcrypt.compare(password, hash);
}

module.exports = { hashPassword, verifyPassword };
