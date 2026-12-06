const WASTE_TYPES = ['pc_monitor', 'air_conditioner', 'lights_fans', 'other_electronics', 'other'];
const REPORT_STATUSES = ['pending', 'verified', 'resolved'];

function isNonEmptyString(value, { min = 1, max = Infinity } = {}) {
  return hasStringLength(value, { min, max }) && [...value.trim()].length >= min;
}

function hasStringLength(value, { min, max }) {
  if (typeof value !== 'string') return false;
  const length = [...value].length;
  return length >= min && length <= max;
}

function isValidEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidLaboratoryCode(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,30}$/.test(value);
}

function hasOnlyFields(body, allowedFields) {
  return body !== null && typeof body === 'object' && !Array.isArray(body) &&
    Object.keys(body).every((field) => allowedFields.includes(field));
}

function positiveInteger(value) {
  const numeric = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
}

function isPhotoUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

module.exports = {
  WASTE_TYPES,
  REPORT_STATUSES,
  hasStringLength,
  isNonEmptyString,
  isValidEmail,
  isValidLaboratoryCode,
  hasOnlyFields,
  positiveInteger,
  isPhotoUrl,
};
