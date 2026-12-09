const prisma = require('../lib/prisma');
const env = require('../config/env');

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

/**
 * Mengirim notifikasi pengingat harian in-app (tanpa Firebase/FCM)
 * kepada pengguna dengan `pengingatAktif = true` yang belum melapor hari ini.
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
      await prisma.notification.upsert({
        where: { dedupeKey },
        update: {},
        create: {
          userId: user.id,
          type: 'pengingat_harian',
          title: 'Belum melapor hari ini',
          body: 'Ada kondisi kampus atau informasi penting di sekitar UNAND hari ini? Bagikan lewat KILAS.',
          dedupeKey,
        },
      });
      createdCount += 1;
    } catch (err) {
      console.error('[DailyReminder] Gagal membuat notifikasi:', err.message);
    }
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
  runDailyReminderCheck,
  startDailyReminderJob,
  getWibDateInfo,
};

