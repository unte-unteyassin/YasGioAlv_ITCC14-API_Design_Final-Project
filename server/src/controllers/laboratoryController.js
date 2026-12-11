const laboratoryModel = require('../models/laboratoryModel');
const wattageModel = require('../models/wattageModel');
const { isNonEmptyString, isValidLaboratoryCode, isValidFloor, WASTE_TYPES } = require('../utils/validators');

function list(req, res) {
  const { building } = req.query;
  if (building !== undefined && !isNonEmptyString(building, { min: 1, max: 100 })) {
    return res.status(400).json({ error: 'Validation failed', details: 'building must be a string of 1 to 100 characters.' });
  }
  const labs = laboratoryModel.list({ building });
  res.status(200).json(labs.map(laboratoryModel.toPublic));
}

function getOne(req, res) {
  const lab = laboratoryModel.findByCode(req.params.laboratoryCode);
  if (!lab) {
    return res.status(404).json({ error: 'Resource not found', details: 'No laboratory matches the supplied code.' });
  }
  res.status(200).json(laboratoryModel.toPublic(lab));
}

function create(req, res) {
  const { laboratoryCode, name, building, floor } = req.body || {};

  if (
    !isValidLaboratoryCode(laboratoryCode) ||
    !isNonEmptyString(name, { min: 2, max: 100 }) ||
    !isNonEmptyString(building, { min: 2, max: 100 })
  ) {
    return res.status(400).json({
      error: 'Validation failed',
      details: 'laboratoryCode, name, and building are required and must be valid.',
    });
  }
  if (!isValidFloor(floor)) {
    return res.status(400).json({ error: 'Validation failed', details: 'floor must be a whole number from 0 to 100, or null.' });
  }

  if (laboratoryModel.findByCode(laboratoryCode)) {
    return res.status(409).json({ error: 'Conflict', details: 'A laboratory with this code already exists.' });
  }

  const lab = laboratoryModel.create({ laboratoryCode, name, building, floor: floor ?? null });
  res.status(201).json(laboratoryModel.toPublic(lab));
}

function update(req, res) {
  const { laboratoryCode } = req.params;
  const existing = laboratoryModel.findByCode(laboratoryCode);
  if (!existing) {
    return res.status(404).json({ error: 'Resource not found', details: 'No laboratory matches the supplied code.' });
  }

  const { name, building, floor } = req.body || {};
  if (!isNonEmptyString(name, { min: 2, max: 100 }) || !isNonEmptyString(building, { min: 2, max: 100 })) {
    return res.status(400).json({ error: 'Validation failed', details: 'name and building are required.' });
  }
  if (!isValidFloor(floor)) {
    return res.status(400).json({ error: 'Validation failed', details: 'floor must be a whole number from 0 to 100, or null.' });
  }

  const lab = laboratoryModel.update(laboratoryCode, { name, building, floor: floor ?? null });
  res.status(200).json(laboratoryModel.toPublic(lab));
}

function remove(req, res) {
  const { laboratoryCode } = req.params;
  const existing = laboratoryModel.findByCode(laboratoryCode);
  if (!existing) {
    return res.status(404).json({ error: 'Resource not found', details: 'No laboratory matches the supplied code.' });
  }

  try {
    laboratoryModel.remove(laboratoryCode);
    res.status(204).send();
  } catch (err) {
    // Foreign-key constraint trips when reports still reference this laboratory.
    if (err.code && err.code.startsWith('SQLITE_CONSTRAINT')) {
      return res.status(409).json({
        error: 'Conflict',
        details: 'This laboratory still has reports referencing it and cannot be deleted.',
      });
    }
    throw err;
  }
}

// Watts per device type used for this lab's estimated kWh.
function getWattages(req, res) {
  const { laboratoryCode } = req.params;
  if (!laboratoryModel.findByCode(laboratoryCode)) {
    return res.status(404).json({ error: 'Resource not found', details: 'No laboratory matches the supplied code.' });
  }
  res.status(200).json(wattageModel.toPublic(laboratoryCode, wattageModel.effectiveFor(laboratoryCode)));
}

// Admin sets nameplate watts for some device types, e.g. { "air_conditioner": 1950 }.
// A value of null goes back to the typical default. Types not sent are unchanged.
function setWattages(req, res) {
  const { laboratoryCode } = req.params;
  if (!laboratoryModel.findByCode(laboratoryCode)) {
    return res.status(404).json({ error: 'Resource not found', details: 'No laboratory matches the supplied code.' });
  }
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
    return res.status(400).json({ error: 'Validation failed', details: 'Send an object of wasteType: watts, e.g. { "air_conditioner": 1950 }.' });
  }
  for (const [wasteType, watts] of Object.entries(body)) {
    if (!WASTE_TYPES.includes(wasteType)) {
      return res.status(400).json({ error: 'Validation failed', details: `Keys must be one of: ${WASTE_TYPES.join(', ')}.` });
    }
    if (watts !== null && !(Number.isInteger(watts) && watts >= 1 && watts <= 10000)) {
      return res.status(400).json({ error: 'Validation failed', details: 'watts must be a whole number from 1 to 10000, or null for the default.' });
    }
  }
  wattageModel.setMany(laboratoryCode, body);
  res.status(200).json(wattageModel.toPublic(laboratoryCode, wattageModel.effectiveFor(laboratoryCode)));
}

module.exports = { list, getOne, create, update, remove, getWattages, setWattages };
