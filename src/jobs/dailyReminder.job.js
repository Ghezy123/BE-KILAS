const prisma = require('../lib/prisma');
const env = require('../config/env');
const { sendPushToUser } = require('../services/push.service');
const { WIB_OFFSET_MS, toWibParts } = require('../utils/wib');

const CHECK_INTERVAL_MS = 15 * 60 * 1000; // cek tiap 15 menit
const STARTUP_CHECK_DELAY_MS = 5 * 1000; // cek awal setelah server siap
const DEFAULT_REMINDER_HOUR = 16;
const DEFAULT_REMINDER_MINUTE = 0;

/**
 * Mengambil jadwal (jam & menit WIB) dari `REMINDER_CRON` (format "m h * * *").
 * Jika format non-standar atau kosong, fallback aman ke 16:00 WIB.
 */
function parseReminderSchedule(cronExpr = env.REMINDER_CRON) {
  if (typeof cronExpr !== 'string') {
    return { hour: DEFAULT_REMINDER_HOUR, minute: DEFAULT_REMINDER_MINUTE };
  }
  const parts = cronExpr.trim().split(/\s+/);
  if (parts.length < 2) {
    return { hour: DEFAULT_REMINDER_HOUR, minute: DEFAULT_REMINDER_MINUTE };
  }

  const minute = Number.parseInt(parts[0], 10);
  const hour = Number.parseInt(parts[1], 10);
  const validMinute = Number.isInteger(minute) && minute >= 0 && minute <= 59 && /^\d+$/.test(parts[0]);
  const validHour = Number.isInteger(hour) && hour >= 0 && hour <= 23 && /^\d+$/.test(parts[1]);

  if (!validMinute || !validHour) {
    return { hour: DEFAULT_REMINDER_HOUR, minute: DEFAULT_REMINDER_MINUTE };
  }
  return { hour, minute };
}

function getWibDateInfo(now = new Date()) {
  const { year, month, day, dateKey } = toWibParts(now);
  const wibDate = new Date(now.getTime() + WIB_OFFSET_MS);
  const hour = wibDate.getUTCHours();
  const minute = wibDate.getUTCMinutes();
  const dayStartUtc = new Date(Date.UTC(year, month, day) - WIB_OFFSET_MS);
  const dayEndUtc = new Date(dayStartUtc.getTime() + 86400000);
  return { hour, minute, dateKey, dayStartUtc, dayEndUtc };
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
  const { hour, minute, dateKey, dayStartUtc, dayEndUtc } = getWibDateInfo(now);
  const target = parseReminderSchedule();
  if (hour < target.hour || (hour === target.hour && minute < target.minute)) {
    return 0;
  }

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

  const runSafely = () => {
    runDailyReminderCheck().catch((err) => {
      console.error('[DailyReminder] Error job:', err.message);
    });
  };

  // Cek singkat saat startup agar pengingat tidak telat 15 menit bila server
  // mulai sesudah jadwal pengingat hari itu.
  const startupTimer = setTimeout(runSafely, STARTUP_CHECK_DELAY_MS);
  if (typeof startupTimer.unref === 'function') {
    startupTimer.unref();
  }

  // Jalankan pengecekan ringan secara berkala; dedupeKey menjamin 1x per user per hari.
  const timer = setInterval(runSafely, CHECK_INTERVAL_MS);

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
  parseReminderSchedule,
};

