const WASTE_TYPES = ['pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other'];
const REPORT_STATUSES = ['pending', 'verified', 'resolved', 'rejected'];
const STATUS_TRANSITION_TARGETS = ['verified', 'resolved', 'rejected'];

function isNonEmptyString(value, { min = 1, max = Infinity } = {}) {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max;
}

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Only Xavier University accounts may use the system: students
// (@my.xu.edu.ph) and faculty, staff and laboratory technicians (@xu.edu.ph).
const ALLOWED_EMAIL_DOMAINS = ['my.xu.edu.ph', 'xu.edu.ph'];

function isXuEmail(value) {
  if (!isValidEmail(value)) return false;
  const domain = value.trim().toLowerCase().split('@').pop();
  return ALLOWED_EMAIL_DOMAINS.includes(domain);
}

// Emails are stored and compared in lower case so "Juan@XU.edu.ph" and
// "juan@xu.edu.ph" are the same account.
function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

// One-time sign-in code: exactly 6 digits.
function isValidLoginCode(value) {
  return typeof value === 'string' && /^\d{6}$/.test(value);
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
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//i.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

// deviceCount: how many devices were left on, a whole number 1-100.
function isValidDeviceCount(value) {
  return Number.isInteger(value) && value >= 1 && value <= 100;
}

// hoursLeftOn: reporter's estimate of how long the devices were left on.
// More than 0 and at most 72 hours (a long weekend), in steps of 0.25 h.
function isValidHoursLeftOn(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 72
    && Number.isInteger(value * 4);
}

// observedAt: ISO 8601 date-time (with timezone) of when the waste was seen.
// It may not be in the future (5 minutes of clock skew allowed).
function isValidObservedAt(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  const t = Date.parse(value);
  return !Number.isNaN(t) && t <= Date.now() + 5 * 60 * 1000;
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
  ALLOWED_EMAIL_DOMAINS,
  isValidEmail,
  isXuEmail,
  normalizeEmail,
  isValidLoginCode,
  isValidLaboratoryCode,
  isValidFloor,
  isValidPhotoUrl,
  isValidDeviceCount,
  isValidHoursLeftOn,
  isValidObservedAt,
  parsePositiveInt,
};
