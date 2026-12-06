const { writeTransaction } = require('../config/db');
const laboratoryModel = require('../models/laboratoryModel');
const httpError = require('../utils/httpError');
const { hasOnlyFields, hasStringLength, isNonEmptyString, isValidLaboratoryCode } = require('../utils/validators');

function findLaboratory(code) {
  const lab = isValidLaboratoryCode(code) && laboratoryModel.findByCode(code);
  if (!lab) throw httpError(404, 'No laboratory matches the supplied code.');
  return lab;
}

function validateInput(body, fields) {
  const { name, building, floor } = body || {};
  if (!hasOnlyFields(body, fields) ||
      !isNonEmptyString(name, { min: 2, max: 100 }) ||
      !isNonEmptyString(building, { min: 2, max: 100 }) ||
      (floor != null && (!Number.isInteger(floor) || floor < 0 || floor > 100))) {
    throw httpError(400, 'Provide a name and building of 2 to 100 characters and an optional whole-number floor from 0 to 100.');
  }
}

function list(req, res) {
  const { building } = req.query;
  if (building !== undefined && !hasStringLength(building, { min: 1, max: 100 })) {
    throw httpError(400, 'building must be a string of 1 to 100 characters.');
  }
  const labs = laboratoryModel.list({ building });
  res.status(200).json(labs.map(laboratoryModel.toPublic));
}

function getOne(req, res) {
  const lab = findLaboratory(req.params.laboratoryCode);
  res.status(200).json(laboratoryModel.toPublic(lab));
}

function create(req, res) {
  validateInput(req.body, ['laboratoryCode', 'name', 'building', 'floor']);
  const { laboratoryCode, name, building, floor } = req.body || {};
  if (!isValidLaboratoryCode(laboratoryCode)) {
    throw httpError(400, 'laboratoryCode must contain 1 to 30 letters, digits, hyphens, or underscores.');
  }

  const lab = writeTransaction(() => {
    if (laboratoryModel.findByCode(laboratoryCode)) {
      throw httpError(409, 'A laboratory with this code already exists.');
    }
    return laboratoryModel.create({ laboratoryCode, name, building, floor });
  });
  res.status(201).json(laboratoryModel.toPublic(lab));
}

function update(req, res) {
  const { laboratoryCode } = req.params;
  const lab = writeTransaction(() => {
    findLaboratory(laboratoryCode);
    validateInput(req.body, ['name', 'building', 'floor']);
    return laboratoryModel.update(laboratoryCode, req.body);
  });
  res.status(200).json(laboratoryModel.toPublic(lab));
}

function remove(req, res) {
  const { laboratoryCode } = req.params;
  try {
    writeTransaction(() => {
      findLaboratory(laboratoryCode);
      laboratoryModel.remove(laboratoryCode);
    });
  } catch (err) {
    if (err.errcode === 787) { // SQLITE_CONSTRAINT_FOREIGNKEY
      throw httpError(409, 'This laboratory still has reports referencing it and cannot be deleted.');
    }
    throw err;
  }
  res.status(204).send();
}

module.exports = { list, getOne, create, update, remove };
