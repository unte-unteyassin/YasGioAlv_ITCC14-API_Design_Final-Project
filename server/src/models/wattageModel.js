const db = require('../config/db');
const { DEFAULT_WATTS } = require('../utils/energy');

// Lab-specific watts per device type. Missing rows fall back to DEFAULT_WATTS.

function overridesFor(laboratoryCode) {
  const rows = db.prepare(`SELECT waste_type, watts FROM lab_device_wattages WHERE laboratory_code = ?`).all(laboratoryCode);
  return Object.fromEntries(rows.map((r) => [r.waste_type, r.watts]));
}

// { wasteType: { watts, source } } for every waste type of one laboratory.
function effectiveFor(laboratoryCode) {
  const overrides = overridesFor(laboratoryCode);
  return Object.fromEntries(Object.keys(DEFAULT_WATTS).map((t) => [
    t,
    t in overrides ? { watts: overrides[t], source: 'laboratory' } : { watts: DEFAULT_WATTS[t], source: 'default' },
  ]));
}

// Same as effectiveFor, for every laboratory at once: Map(labCode -> map).
function effectiveForAll() {
  const result = new Map();
  for (const r of db.prepare(`SELECT laboratory_code, waste_type, watts FROM lab_device_wattages`).all()) {
    if (!result.has(r.laboratory_code)) result.set(r.laboratory_code, {});
    result.get(r.laboratory_code)[r.waste_type] = r.watts;
  }
  return (labCode, wasteType) => {
    const own = result.get(labCode);
    return own && wasteType in own ? own[wasteType] : DEFAULT_WATTS[wasteType];
  };
}

// changes: { wasteType: watts | null }. null removes the lab's value (back to default).
const setMany = db.transaction((laboratoryCode, changes) => {
  const upsert = db.prepare(`
    INSERT INTO lab_device_wattages (laboratory_code, waste_type, watts) VALUES (?, ?, ?)
    ON CONFLICT (laboratory_code, waste_type) DO UPDATE SET watts = excluded.watts
  `);
  const del = db.prepare(`DELETE FROM lab_device_wattages WHERE laboratory_code = ? AND waste_type = ?`);
  for (const [wasteType, watts] of Object.entries(changes)) {
    if (watts === null) del.run(laboratoryCode, wasteType);
    else upsert.run(laboratoryCode, wasteType, watts);
  }
});

function toPublic(laboratoryCode, effective) {
  return {
    laboratoryCode,
    wattsPerDevice: Object.entries(effective).map(([wasteType, v]) => ({ wasteType, watts: v.watts, source: v.source })),
  };
}

module.exports = { effectiveFor, effectiveForAll, setMany, toPublic };
