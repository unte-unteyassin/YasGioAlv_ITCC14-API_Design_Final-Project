const db = require('../config/db');
const { DEFAULT_WATTS, estimateKwh } = require('../utils/energy');
const wattageModel = require('./wattageModel');

function create({ userId, laboratoryCode, wasteType, description, photoUrl = null, deviceCount, hoursLeftOn, observedAt }) {
  const info = db
    .prepare(`
      INSERT INTO reports (user_id, laboratory_code, waste_type, description, photo_url,
                           device_count, hours_left_on, observed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, laboratoryCode, wasteType, description, photoUrl, deviceCount, hoursLeftOn, observedAt);
  return findById(info.lastInsertRowid);
}

function findById(id) {
  return db.prepare(`SELECT * FROM reports WHERE id = ?`).get(id);
}

function list({ status, wasteType, laboratoryCode, userId, page = 1, limit = 20 }) {
  const clauses = [];
  const params = [];

  if (status) { clauses.push('status = ?'); params.push(status); }
  if (wasteType) { clauses.push('waste_type = ?'); params.push(wasteType); }
  if (laboratoryCode) { clauses.push('laboratory_code = ?'); params.push(laboratoryCode); }
  if (userId) { clauses.push('user_id = ?'); params.push(userId); }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const total = db.prepare(`SELECT COUNT(*) AS count FROM reports ${where}`).get(...params).count;
  const data = db
    .prepare(`SELECT * FROM reports ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  return { data, total };
}

function replace(id, { laboratoryCode, wasteType, description, photoUrl = null, deviceCount, hoursLeftOn, observedAt }) {
  db.prepare(`
    UPDATE reports
    SET laboratory_code = ?, waste_type = ?, description = ?, photo_url = ?,
        device_count = ?, hours_left_on = ?, observed_at = ?,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(laboratoryCode, wasteType, description, photoUrl, deviceCount, hoursLeftOn, observedAt, id);
  return findById(id);
}

function updateStatus(id, newStatus) {
  db.prepare(`
    UPDATE reports
    SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(newStatus, id);
  return findById(id);
}

// Totals per laboratory and per waste type for the energy dashboard.
// Rejected reports are excluded. estimatedKwh only counts reports a technician
// has confirmed (verified or resolved); pending ones are shown separately.
function summary() {
  const rows = db.prepare(`
    SELECT r.laboratory_code, l.name AS laboratory_name, r.waste_type, r.status,
           r.device_count, r.hours_left_on
    FROM reports r JOIN laboratories l ON l.laboratory_code = r.laboratory_code
    WHERE r.status != 'rejected'
  `).all();

  const wattsFor = wattageModel.effectiveForAll();
  const empty = () => ({ reports: 0, confirmedReports: 0, pendingReports: 0, estimatedKwh: 0 });
  const totals = empty();
  const byLab = new Map();
  const byType = new Map(Object.keys(DEFAULT_WATTS).map((t) => [t, { wasteType: t, ...empty() }]));

  for (const r of rows) {
    if (!byLab.has(r.laboratory_code)) {
      byLab.set(r.laboratory_code, { laboratoryCode: r.laboratory_code, name: r.laboratory_name, ...empty() });
    }
    const confirmed = r.status === 'verified' || r.status === 'resolved';
    const kwh = confirmed ? estimateKwh(wattsFor(r.laboratory_code, r.waste_type), r.device_count, r.hours_left_on) : 0;
    for (const bucket of [totals, byLab.get(r.laboratory_code), byType.get(r.waste_type)]) {
      bucket.reports += 1;
      if (confirmed) bucket.confirmedReports += 1; else bucket.pendingReports += 1;
      bucket.estimatedKwh += kwh;
    }
  }

  const round = (b) => ({ ...b, estimatedKwh: Math.round(b.estimatedKwh * 100) / 100 });
  const byKwh = (a, b) => b.estimatedKwh - a.estimatedKwh || b.reports - a.reports;
  return {
    totals: round(totals),
    byLaboratory: [...byLab.values()].map(round).sort(byKwh),
    byWasteType: [...byType.values()].map(round).sort(byKwh),
  };
}

// DB cascade (see config/db.js) takes care of deleting status_updates too.
function remove(id) {
  db.prepare(`DELETE FROM reports WHERE id = ?`).run(id);
}

// Estimate only: lab watts per device x count x hours. Never derived from the photo.
function energyEstimate(report) {
  const { watts, source } = wattageModel.effectiveFor(report.laboratory_code)[report.waste_type];
  return {
    wattsPerDevice: watts,
    wattsSource: source,
    estimatedKwh: estimateKwh(watts, report.device_count, report.hours_left_on),
  };
}

function toPublic(report) {
  if (!report) return null;
  return {
    id: report.id,
    userId: report.user_id,
    laboratoryCode: report.laboratory_code,
    wasteType: report.waste_type,
    description: report.description,
    photoUrl: report.photo_url,
    deviceCount: report.device_count,
    hoursLeftOn: report.hours_left_on,
    observedAt: report.observed_at,
    energyEstimate: energyEstimate(report),
    status: report.status,
    createdAt: report.created_at,
    updatedAt: report.updated_at,
  };
}

module.exports = { create, findById, list, replace, updateStatus, remove, toPublic, summary };
