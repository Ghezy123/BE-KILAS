const prisma = require('../lib/prisma');
const env = require('../config/env');
const { sendPushToUser } = require('../services/push.service');

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 15 * 60 * 1000; // cek tiap 15 menit

function getWibDateInfo(now = new Date()) {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth();
  const day = wib.getUTCDate();
  const hour = wib.getUTCHours();
  const dateKey = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dayStartUtc = new Date(Date.UTC(year, month, day) - WIB_OFFSET_MS);
  const dayEndUtc = new Date(dayStartUtc.getTime() + 86400000);
  return { hour, dateKey, dayStartUtc, dayEndUtc };
}

const REMINDER_TITLE = 'Kampus hari ini aman-aman aja? 👀';
const REMINDER_BODY =
  'Kamu belum lapor apa-apa hari ini. Nemu fasilitas rusak atau info penting di sekitar UNAND? ' +
  'Ayo Jepret & bagikan di KILAS!';

/**
 * FR-B7 / FR-18: Pengingat harian "Belum melapor hari ini".
 *
 * Untuk pengguna dengan `pengingatAktif = true` yang belum melapor hari ini:
 * 1. menyimpan notifikasi ke Pusat Notifikasi (maks. 1 per pengguna per hari
 *    lewat `dedupeKey`), lalu
 * 2. mengirim push FCM ke perangkatnya, HANYA saat notifikasi baru dibuat.
 *
 * Job berjalan tiap 15 menit, jadi notifikasi yang sudah ada hari itu
 * dilewati agar push tidak terkirim berulang (NFR-10).
 *
 * @returns {Promise<number>} jumlah notifikasi pengingat yang baru dibuat.
 */
async function runDailyReminderCheck(now = new Date()) {
  const { hour, dateKey, dayStartUtc, dayEndUtc } = getWibDateInfo(now);
  if (hour < 16) return 0;

  const users = await prisma.user.findMany({
    where: {
      pengingatAktif: true,
      reports: {
        none: {
          createdAt: {
            gte: dayStartUtc,
            lt: dayEndUtc,
          },
        },
      },
    },
    select: { id: true },
  });

  let createdCount = 0;
  for (const user of users) {
    const dedupeKey = `reminder_${user.id}_${dateKey}`;
    try {
      await prisma.notification.create({
        data: {
          userId: user.id,
          type: 'pengingat_harian',
          title: REMINDER_TITLE,
          body: REMINDER_BODY,
          dedupeKey,
        },
      });
    } catch (err) {
      // P2002: pengingat hari ini sudah pernah dibuat -> lewati tanpa push.
      if (err.code !== 'P2002') {
        console.error('[DailyReminder] Gagal membuat notifikasi:', err.message);
      }
      continue;
    }

    createdCount += 1;
    // Kegagalan push sudah ditangani di dalam sendPushToUser (tidak melempar).
    await sendPushToUser(user.id, {
      title: REMINDER_TITLE,
      body: REMINDER_BODY,
      data: { type: 'pengingat_harian' },
    });
  }
  return createdCount;
}

function startDailyReminderJob() {
  if (!env.ENABLE_CRON) return null;

  // Jalankan pengecekan ringan secara berkala; dedupeKey menjamin 1x per user per hari.
  const timer = setInterval(() => {
    runDailyReminderCheck().catch((err) => {
      console.error('[DailyReminder] Error job:', err.message);
    });
  }, CHECK_INTERVAL_MS);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}

module.exports = {
  REMINDER_TITLE,
  REMINDER_BODY,
  runDailyReminderCheck,
  startDailyReminderJob,
  getWibDateInfo,
};

