const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const ALGORITHM = 'HS256';

function signToken(userId) {
  return jwt.sign({}, env.JWT_SECRET, {
    subject: userId,

    jwtid: randomUUID(),
    expiresIn: env.JWT_EXPIRES_IN,
    algorithm: ALGORITHM,
  });
}

function verifyToken(token) {
  const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: [ALGORITHM] });
  if (!payload.sub) throw new jwt.JsonWebTokenError('Token tanpa subject');
  return payload.sub;
}

module.exports = { signToken, verifyToken };
