function notFound(req, res) {
  res.status(404).json({
    error: 'Resource not found',
    details: 'No matching route for this request.',
  });
}

// Any error thrown (or passed to next()) in a route/controller ends up here,
// so every unexpected failure still comes back as the same JSON error shape.
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Validation failed', details: 'The request body must be valid JSON.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request too large', details: 'The JSON body exceeds 32 KB.' });
  }
  if (err.publicMessage) {
    return res.status(err.status).json({ error: err.publicMessage, details: err.message });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Invalid request', details: 'Check the request URL and body.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error', details: 'An unexpected error occurred.' });
}

module.exports = { notFound, errorHandler };
