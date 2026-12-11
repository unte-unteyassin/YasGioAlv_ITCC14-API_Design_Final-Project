const reportModel = require('../models/reportModel');
const statusUpdateModel = require('../models/statusUpdateModel');
const laboratoryModel = require('../models/laboratoryModel');
const db = require('../config/db');
const { DEFAULT_WATTS, ESTIMATE_BASIS } = require('../utils/energy');
const {
  isNonEmptyString,
  isValidLaboratoryCode,
  isValidPhotoUrl,
  isValidDeviceCount,
  isValidHoursLeftOn,
  isValidObservedAt,
  parsePositiveInt,
  WASTE_TYPES,
  REPORT_STATUSES,
  STATUS_TRANSITION_TARGETS,
} = require('../utils/validators');

// The only allowed transitions. A pending report is either confirmed (verified)
// or turned down as a false/duplicate report (rejected). Resolved and rejected
// are final.
const ALLOWED_TRANSITIONS = { pending: ['verified', 'rejected'], verified: ['resolved'] };

function validateReportInput(body) {
  const { laboratoryCode, wasteType, description, photoUrl, deviceCount, hoursLeftOn, observedAt } = body || {};
  if (!isValidLaboratoryCode(laboratoryCode)) return 'laboratoryCode is required and must be valid.';
  if (!WASTE_TYPES.includes(wasteType)) return `wasteType must be one of: ${WASTE_TYPES.join(', ')}.`;
  if (!isNonEmptyString(description, { min: 5, max: 500 })) return 'description must be between 5 and 500 characters.';
  if (!isValidPhotoUrl(photoUrl)) return 'photoUrl must be an http(s) URL or null.';
  if (!isValidDeviceCount(deviceCount)) return 'deviceCount must be a whole number from 1 to 100.';
  if (!isValidHoursLeftOn(hoursLeftOn)) return 'hoursLeftOn must be a number above 0 and at most 72, in steps of 0.25.';
  if (!isValidObservedAt(observedAt)) return 'observedAt must be an ISO 8601 date-time with a timezone, not in the future.';
  return null;
}

// Checks GET /reports query parameters against the OpenAPI spec.
// Returns { error } or { filters } with page/limit already parsed.
function parseListQuery(query) {
  const { status, wasteType, laboratoryCode, mine, page, limit } = query;
  if (status !== undefined && !REPORT_STATUSES.includes(status)) {
    return { error: `status must be one of: ${REPORT_STATUSES.join(', ')}.` };
  }
  if (wasteType !== undefined && !WASTE_TYPES.includes(wasteType)) {
    return { error: `wasteType must be one of: ${WASTE_TYPES.join(', ')}.` };
  }
  if (laboratoryCode !== undefined && !isValidLaboratoryCode(laboratoryCode)) {
    return { error: 'laboratoryCode must be 1-30 letters, digits, hyphens, or underscores.' };
  }
  if (mine !== undefined && mine !== 'true' && mine !== 'false') {
    return { error: 'mine must be true or false.' };
  }
  const pageNum = page === undefined ? 1 : parsePositiveInt(page);
  if (pageNum === null) return { error: 'page must be an integer of at least 1.' };
  const limitNum = limit === undefined ? 20 : parsePositiveInt(limit);
  if (limitNum === null || limitNum > 100) return { error: 'limit must be an integer from 1 to 100.' };
  if (!Number.isSafeInteger((pageNum - 1) * limitNum)) return { error: 'Pagination offset is too large.' };

  return { filters: { status, wasteType, laboratoryCode, mine: mine === 'true', page: pageNum, limit: limitNum } };
}

// Changing the status and writing its history row happen together or not at all.
const applyStatusChange = db.transaction(({ report, status, adminId, note }) => {
  const updated = reportModel.updateStatus(report.id, status);
  statusUpdateModel.create({ reportId: report.id, adminId, oldStatus: report.status, newStatus: status, note });
  return updated;
});

function list(req, res) {
  const { error, filters } = parseListQuery(req.query);
  if (error) return res.status(400).json({ error: 'Validation failed', details: error });

  const { data, total } = reportModel.list({
    status: filters.status,
    wasteType: filters.wasteType,
    laboratoryCode: filters.laboratoryCode,
    userId: filters.mine ? req.user.id : undefined,
    page: filters.page,
    limit: filters.limit,
  });

  res.status(200).json({
    data: data.map(reportModel.toPublic),
    page: filters.page,
    limit: filters.limit,
    total,
  });
}

// photoUrl, if present, is already a Cloudinary URL - the browser uploaded the
// image directly to Cloudinary before calling this endpoint. This API never
// talks to Cloudinary itself, it only stores the string it's given.
function create(req, res) {
  const error = validateReportInput(req.body);
  if (error) return res.status(400).json({ error: 'Validation failed', details: error });

  const { laboratoryCode, wasteType, description, photoUrl, deviceCount, hoursLeftOn, observedAt } = req.body;

  if (!laboratoryModel.findByCode(laboratoryCode)) {
    return res.status(404).json({ error: 'Resource not found', details: 'laboratoryCode does not match an existing laboratory.' });
  }

  const report = reportModel.create({
    userId: req.user.id,
    laboratoryCode,
    wasteType,
    description,
    photoUrl: photoUrl ?? null,
    deviceCount,
    hoursLeftOn,
    observedAt: new Date(observedAt).toISOString(),
  });

  res.status(201).json(reportModel.toPublic(report));
}

function getOne(req, res) {
  const report = reportModel.findById(req.params.reportId);
  if (!report) return res.status(404).json({ error: 'Resource not found', details: 'No report matches the supplied ID.' });
  res.status(200).json(reportModel.toPublic(report));
}

function update(req, res) {
  const report = reportModel.findById(req.params.reportId);
  if (!report) return res.status(404).json({ error: 'Resource not found', details: 'No report matches the supplied ID.' });

  if (req.user.role !== 'admin' && report.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden', details: 'You may only edit your own reports.' });
  }
  if (report.status !== 'pending') {
    return res.status(409).json({ error: 'Conflict', details: 'Only pending reports may be edited.' });
  }

  const error = validateReportInput(req.body);
  if (error) return res.status(400).json({ error: 'Validation failed', details: error });

  const { laboratoryCode, wasteType, description, photoUrl, deviceCount, hoursLeftOn, observedAt } = req.body;
  if (!laboratoryModel.findByCode(laboratoryCode)) {
    return res.status(404).json({ error: 'Resource not found', details: 'laboratoryCode does not match an existing laboratory.' });
  }

  const updated = reportModel.replace(report.id, {
    laboratoryCode,
    wasteType,
    description,
    photoUrl: photoUrl ?? null,
    deviceCount,
    hoursLeftOn,
    observedAt: new Date(observedAt).toISOString(),
  });
  res.status(200).json(reportModel.toPublic(updated));
}

function remove(req, res) {
  const report = reportModel.findById(req.params.reportId);
  if (!report) return res.status(404).json({ error: 'Resource not found', details: 'No report matches the supplied ID.' });

  const isOwner = report.user_id === req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isAdmin && !(isOwner && report.status === 'pending')) {
    return res.status(403).json({ error: 'Forbidden', details: 'You may only delete your own pending reports.' });
  }

  reportModel.remove(report.id); // cascades status_updates via DB foreign key
  res.status(204).send();
}

// Admin-only (enforced by requireAdmin in the route). Every successful call
// appends one immutable status_updates row; failed/invalid transitions do not.
function updateStatus(req, res) {
  const report = reportModel.findById(req.params.reportId);
  if (!report) return res.status(404).json({ error: 'Resource not found', details: 'No report matches the supplied ID.' });

  const { status, note } = req.body || {};
  if (!STATUS_TRANSITION_TARGETS.includes(status)) {
    return res.status(400).json({
      error: 'Validation failed',
      details: `status must be one of: ${STATUS_TRANSITION_TARGETS.join(', ')}.`,
    });
  }
  if (!isNonEmptyString(note, { min: 3, max: 300 })) {
    return res.status(400).json({ error: 'Validation failed', details: 'note is required and must be 3 to 300 characters.' });
  }

  const allowedNext = ALLOWED_TRANSITIONS[report.status] || [];
  if (!allowedNext.includes(status)) {
    return res.status(409).json({ error: 'Conflict', details: `Cannot transition from ${report.status} to ${status}.` });
  }

  const updated = applyStatusChange({ report, status, adminId: req.user.id, note });

  res.status(200).json(reportModel.toPublic(updated));
}

// Energy dashboard data. Any logged-in user may read it.
function summary(req, res) {
  res.status(200).json({
    basis: ESTIMATE_BASIS,
    defaultWattsPerDevice: DEFAULT_WATTS,
    ...reportModel.summary(),
  });
}

function listStatusUpdates(req, res) {
  const report = reportModel.findById(req.params.reportId);
  if (!report) return res.status(404).json({ error: 'Resource not found', details: 'No report matches the supplied ID.' });

  const updates = statusUpdateModel.listByReport(report.id);
  res.status(200).json(updates.map(statusUpdateModel.toPublic));
}

module.exports = { list, create, getOne, update, remove, updateStatus, listStatusUpdates, summary };
