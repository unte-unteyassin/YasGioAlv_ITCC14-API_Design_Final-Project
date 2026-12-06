const WASTE_TYPES = ['pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other'];
const REPORT_STATUSES = ['pending', 'verified', 'resolved'];
const STATUS_TRANSITION_TARGETS = ['verified', 'resolved'];

function isNonEmptyString(value, { min = 1, max = Infinity } = {}) {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max;
}

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidLaboratoryCode(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(value);
}

// floor is optional: undefined/null are allowed, otherwise a whole number 0-100.
function isValidFloor(value) {
  return value === undefined || value === null || (Number.isInteger(value) && value >= 0 && value <= 100);
}

// photoUrl is optional: undefined/null are allowed, otherwise an absolute http(s) URL.
function isValidPhotoUrl(value) {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Parses a positive integer from a path/query string. Returns null when invalid.
function parsePositiveInt(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

module.exports = {
  WASTE_TYPES,
  REPORT_STATUSES,
  STATUS_TRANSITION_TARGETS,
  isNonEmptyString,
  isValidEmail,
  isValidLaboratoryCode,
  isValidFloor,
  isValidPhotoUrl,
  parsePositiveInt,
};
