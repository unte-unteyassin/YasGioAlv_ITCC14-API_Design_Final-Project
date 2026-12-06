const messages = {
  400: 'Validation failed',
  403: 'Forbidden',
  404: 'Resource not found',
  409: 'Conflict',
};

function httpError(status, details) {
  return Object.assign(new Error(details), { status, publicMessage: messages[status] });
}

module.exports = httpError;
