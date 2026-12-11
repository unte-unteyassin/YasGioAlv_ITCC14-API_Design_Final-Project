const express = require('express');
const { authenticate, requireAdmin } = require('../middleware/auth');
const reportController = require('../controllers/reportController');
const { parsePositiveInt } = require('../utils/validators');

const router = express.Router();

// reportId must be a positive integer; anything else is a 400, not a 404.
router.param('reportId', (req, res, next, value) => {
  const id = parsePositiveInt(value);
  if (id === null) {
    return res.status(400).json({ error: 'Validation failed', details: 'reportId must be a positive integer.' });
  }
  req.params.reportId = id;
  next();
});

router.get('/', authenticate, reportController.list);
// Must come before '/:reportId' so "summary" is not read as a report ID.
router.get('/summary', authenticate, reportController.summary);
router.post('/', authenticate, reportController.create);
router.get('/:reportId', authenticate, reportController.getOne);
router.put('/:reportId', authenticate, reportController.update);
router.delete('/:reportId', authenticate, reportController.remove);
router.patch('/:reportId/status', authenticate, requireAdmin, reportController.updateStatus);
router.get('/:reportId/status-updates', authenticate, reportController.listStatusUpdates);

module.exports = router;
