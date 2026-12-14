const AppError = require('../utils/AppError');
const { verifyToken } = require('../utils/jwt');

function requireAuth(req, res, next) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');

  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return next(AppError.unauthenticated());
  }

  try {
    req.userId = verifyToken(token);
  } catch {
    return next(AppError.tokenInvalid());
  }
  next();
}

function optionalAuth(req, res, next) {
  const header = req.get('authorization') ?? '';
  const [scheme, token] = header.split(' ');

  if (scheme?.toLowerCase() === 'bearer' && token) {
    try {
      req.userId = verifyToken(token);
    } catch {
      req.userId = null;
    }
  } else {
    req.userId = null;
  }
  next();
}

module.exports = { requireAuth, optionalAuth };
