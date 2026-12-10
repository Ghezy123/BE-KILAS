const fs = require('node:fs');
const path = require('node:path');

const prisma = require('../lib/prisma');
const env = require('../config/env');

/**
 * Layanan push notification melalui Firebase Cloud Messaging (FCM).
 *
 * Mengikuti Modul 3 Pemrograman Mobile: pesan dikirim sebagai
 * "notification message" + payload data (lihat Modul 3 bagian 2.2 & 3.10),
 * sehingga notifikasi tampil otomatis saat aplikasi di background/terminated,
 * sementara payload `data` (mis. `type`, `reportId`) dibaca aplikasi untuk
 * menentukan layar tujuan saat notifikasi ditekan.
 *
 * Satu-satunya layanan Firebase yang dipakai backend adalah FCM
 * (revisi PRD NFR-02). Jika file service account tidak ada, push dinonaktifkan
 * dan semua pemanggilan menjadi no-op, sehingga backend tetap berjalan normal.
 *
 * Cara pakai (mis. untuk notifikasi lain):
 *   const { sendPushToUser } = require('./push.service');
 *   await sendPushToUser(userId, { title, body, data: { type: 'upvote_milestone', reportId } });
 */

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

// Channel Android berprioritas tinggi (dibuat aplikasi) agar notifikasi tampil
// sebagai pop-up/heads-up. Harus sama dengan channel di NotificationService (Flutter).
const ANDROID_CHANNEL_ID = 'kilas_notifikasi';

// Kode error FCM yang menandakan token sudah tidak berlaku dan aman dihapus.
const STALE_TOKEN_ERRORS = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

let messagingInstance;
let initAttempted = false;

/** Inisialisasi Firebase Admin secara malas. Mengembalikan null jika push nonaktif. */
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

/** FCM mewajibkan seluruh nilai payload data bertipe string. */
function toStringData(data = {}) {
  const result = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    result[key] = String(value);
  }
  return result;
}

/** Menyusun pesan multicast: notification message + payload data. */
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
        icon: 'ic_stat_kilas', // siluet logo KILAS (res/drawable aplikasi)
        color: '#0048D4', // biru logo KILAS
        defaultSound: true,
      },
    },
  };
}

/**
 * Mengirim push ke seluruh perangkat terdaftar milik satu pengguna.
 * Tidak pernah melempar error: kegagalan push tidak boleh menggagalkan
 * proses utama (mis. pembuatan notifikasi atau upvote).
 *
 * @returns {Promise<{sent: number, failed: number, removed: number, skipped?: string}>}
 */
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
