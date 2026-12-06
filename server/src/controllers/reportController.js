const { writeTransaction } = require('../config/db');
const reportModel = require('../models/reportModel');
const statusUpdateModel = require('../models/statusUpdateModel');
const laboratoryModel = require('../models/laboratoryModel');
const httpError = require('../utils/httpError');
const {
  hasOnlyFields, hasStringLength, isNonEmptyString, isPhotoUrl, isValidLaboratoryCode,
  positiveInteger, REPORT_STATUSES, WASTE_TYPES,
} = require('../utils/validators');

// Only these two transitions are ever allowed, in this order.
const ALLOWED_TRANSITIONS = { pending: 'verified', verified: 'resolved' };
const STATUS_TARGETS = Object.values(ALLOWED_TRANSITIONS);

function validateReportInput(body) {
  if (!hasOnlyFields(body, ['laboratoryCode', 'wasteType', 'description', 'photoUrl'])) {
    throw httpError(400, 'Provide laboratoryCode, wasteType, description, and an optional photoUrl.');
  }
  const { laboratoryCode, wasteType, description, photoUrl } = body || {};
  if (!isValidLaboratoryCode(laboratoryCode)) throw httpError(400, 'laboratoryCode is required and must be valid.');
  if (!WASTE_TYPES.includes(wasteType)) throw httpError(400, `wasteType must be one of ${WASTE_TYPES.join(', ')}.`);
  if (!isNonEmptyString(description, { min: 5, max: 500 })) {
    throw httpError(400, 'description must be between 5 and 500 characters.');
  }
  if (photoUrl != null && !isPhotoUrl(photoUrl)) {
    throw httpError(400, 'photoUrl must be an HTTP or HTTPS URL, or null.');
  }
  return { laboratoryCode, wasteType, description, photoUrl };
}

function findReport(reportId) {
  const id = positiveInteger(reportId);
  const report = id && reportModel.findById(id);
  if (!report) throw httpError(404, 'No report matches the supplied ID.');
  return report;
}

function requireLaboratory(code) {
  if (!laboratoryModel.findByCode(code)) {
    throw httpError(404, 'laboratoryCode does not match an existing laboratory.');
  }
}

function list(req, res) {
  const { status, wasteType, laboratoryCode, mine, page, limit } = req.query;
  const pageNum = page === undefined ? 1 : positiveInteger(page);
  const limitNum = limit === undefined ? 20 : positiveInteger(limit);
  if (!pageNum || !limitNum || limitNum > 100 || !Number.isSafeInteger((pageNum - 1) * limitNum)) {
    throw httpError(400, 'page must be a positive integer and limit must be between 1 and 100.');
  }
  if ((status !== undefined && !REPORT_STATUSES.includes(status)) ||
      (wasteType !== undefined && !WASTE_TYPES.includes(wasteType)) ||
      (laboratoryCode !== undefined && !hasStringLength(laboratoryCode, { min: 1, max: 30 })) ||
      (mine !== undefined && !['true', 'false'].includes(mine))) {
    throw httpError(400, 'Check the status, wasteType, laboratoryCode, and mine filters.');
  }

  const { data, total } = reportModel.list({
    status,
    wasteType,
    laboratoryCode,
    userId: mine === 'true' ? req.user.id : undefined,
    page: pageNum,
    limit: limitNum,
  });

  res.status(200).json({
    data: data.map(reportModel.toPublic),
    page: pageNum,
    limit: limitNum,
    total,
  });
}

// photoUrl, if present, is already a Cloudinary URL - the browser uploaded the
// image directly to Cloudinary before calling this endpoint. This API never
// talks to Cloudinary itself, it only stores the string it's given.
function create(req, res) {
  const input = validateReportInput(req.body);
  const report = writeTransaction(() => {
    requireLaboratory(input.laboratoryCode);
    return reportModel.create({ userId: req.user.id, ...input });
  });

  res.status(201).json(reportModel.toPublic(report));
}

function getOne(req, res) {
  const report = findReport(req.params.reportId);
  res.status(200).json(reportModel.toPublic(report));
}

function update(req, res) {
  const updated = writeTransaction(() => {
    const report = findReport(req.params.reportId);
    if (report.user_id !== req.user.id) {
      throw httpError(403, 'You may only edit your own reports.');
    }
    if (report.status !== 'pending') {
      throw httpError(409, 'Only pending reports may be edited.');
    }

    const input = validateReportInput(req.body);
    requireLaboratory(input.laboratoryCode);
    return reportModel.replace(report.id, input);
  });
  res.status(200).json(reportModel.toPublic(updated));
}

function remove(req, res) {
  writeTransaction(() => {
    const report = findReport(req.params.reportId);
    const isPendingOwner = report.user_id === req.user.id && report.status === 'pending';
    if (req.user.role !== 'admin' && !isPendingOwner) {
      throw httpError(403, 'You may only delete your own pending reports.');
    }
    reportModel.remove(report.id);
  });
  res.status(204).send();
}

// Admin-only (enforced by requireAdmin in the route). Every successful call
// appends one immutable status_updates row; failed/invalid transitions do not.
function updateStatus(req, res) {
  const { status, note } = req.body || {};
  if (!hasOnlyFields(req.body, ['status', 'note']) ||
      !STATUS_TARGETS.includes(status) || !isNonEmptyString(note, { min: 3, max: 300 })) {
    throw httpError(400, 'Provide status verified or resolved and a note of 3 to 300 characters.');
  }

  const updated = writeTransaction(() => {
    const report = findReport(req.params.reportId);
    if (status !== ALLOWED_TRANSITIONS[report.status]) {
      throw httpError(409, `Cannot transition from ${report.status} to ${status}.`);
    }
    const updated = reportModel.updateStatus(report.id, status);
    statusUpdateModel.create({
      reportId: report.id,
      adminId: req.user.id,
      oldStatus: report.status,
      newStatus: status,
      note: note.trim(),
    });
    return updated;
  });

  res.status(200).json(reportModel.toPublic(updated));
}

function listStatusUpdates(req, res) {
  const report = findReport(req.params.reportId);
  const updates = statusUpdateModel.listByReport(report.id);
  res.status(200).json(updates.map(statusUpdateModel.toPublic));
}

module.exports = { list, create, getOne, update, remove, updateStatus, listStatusUpdates };
