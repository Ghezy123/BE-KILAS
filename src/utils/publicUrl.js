const env = require('../config/env');

function toPublicUrl(storedPath) {
  if (!storedPath) return null;
  if (/^https?:\/\//i.test(storedPath)) return storedPath;
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  return `${base}/uploads/${storedPath.replace(/^\/+/, '')}`;
}

module.exports = { toPublicUrl };
