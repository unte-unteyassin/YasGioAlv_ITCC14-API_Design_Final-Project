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
  // Body that isn't valid JSON (thrown by express.json()).
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Validation failed', details: 'Request body must be valid JSON.' });
  }
  // Body larger than the express.json() limit.
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Payload too large', details: 'Request body is too large.' });
  }

  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: err.publicMessage || (status >= 500 ? 'Internal server error' : 'Bad request'),
    details: err.details || (status >= 500 ? 'An unexpected error occurred.' : err.message),
  });
}

module.exports = { notFound, errorHandler };
