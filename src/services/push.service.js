const fs = require('node:fs');
const path = require('node:path');

const prisma = require('../lib/prisma');
const env = require('../config/env');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

const ANDROID_CHANNEL_ID = 'kilas_notifikasi';

const STALE_TOKEN_ERRORS = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

let messagingInstance;
let initAttempted = false;

function getMessaging() {
  if (initAttempted) return messagingInstance;
  initAttempted = true;
  messagingInstance = null;

  const configuredPath = env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!configuredPath) {
    console.warn('[Push] FIREBASE_SERVICE_ACCOUNT_PATH kosong, push FCM nonaktif.');
    return null;
  }

  const keyPath = path.resolve(BACKEND_ROOT, configuredPath);
  if (!fs.existsSync(keyPath)) {
    console.warn(`[Push] File service account tidak ditemukan (${configuredPath}), push FCM nonaktif.`);
    return null;
  }

  try {
    const { initializeApp, cert, getApps } = require('firebase-admin/app');
    const { getMessaging: getFcm } = require('firebase-admin/messaging');
    const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    const app = getApps()[0] ?? initializeApp({ credential: cert(serviceAccount) });
    messagingInstance = getFcm(app);
    console.log(`[Push] FCM aktif untuk project ${serviceAccount.project_id}.`);
  } catch (err) {
    console.error('[Push] Gagal inisialisasi Firebase Admin, push FCM nonaktif:', err.message);
    messagingInstance = null;
  }
  return messagingInstance;
}

function isPushEnabled() {
  return getMessaging() !== null;
}

function toStringData(data = {}) {
  const result = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    result[key] = String(value);
  }
  return result;
}

function buildMessage(tokens, { title, body, data }) {
  return {
    tokens,
    notification: { title, body },
    data: toStringData(data),
    android: {
      priority: 'high',
      notification: {
        channelId: ANDROID_CHANNEL_ID,
        priority: 'high',
        icon: 'ic_stat_kilas',
        color: '#0048D4',
        defaultSound: true,
      },
    },
  };
}

async function sendPushToUser(userId, { title, body, data } = {}) {
  const messaging = getMessaging();
  if (!messaging) return { sent: 0, failed: 0, removed: 0, skipped: 'push_disabled' };

  try {
    const devices = await prisma.deviceToken.findMany({
      where: { userId },
      select: { fcmToken: true },
    });
    const tokens = devices.map((d) => d.fcmToken);
    if (tokens.length === 0) return { sent: 0, failed: 0, removed: 0, skipped: 'no_device' };

    const response = await messaging.sendEachForMulticast(buildMessage(tokens, { title, body, data }));

    const staleTokens = [];
    response.responses.forEach((res, i) => {
      if (res.success) return;
      const code = res.error?.code;
      if (STALE_TOKEN_ERRORS.has(code)) {
        staleTokens.push(tokens[i]);
      } else {
        console.error(`[Push] Gagal kirim ke perangkat user ${userId}: ${code ?? res.error?.message}`);
      }
    });

    if (staleTokens.length > 0) {
      await prisma.deviceToken.deleteMany({ where: { fcmToken: { in: staleTokens } } });
    }

    return {
      sent: response.successCount,
      failed: response.failureCount,
      removed: staleTokens.length,
    };
  } catch (err) {
    console.error(`[Push] Error mengirim push ke user ${userId}:`, err.message);
    return { sent: 0, failed: 0, removed: 0, skipped: 'error' };
  }
}

module.exports = {
  sendPushToUser,
  isPushEnabled,
  getMessaging,
  buildMessage,
  toStringData,
};
