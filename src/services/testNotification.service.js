const prisma = require('../lib/prisma');
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { sendPushToUser, isPushEnabled } = require('./push.service');
const { REMINDER_TITLE, REMINDER_BODY } = require('../jobs/dailyReminder.job');
const { buildMilestoneMessage } = require('./report.service');

const TEST_TYPES = ['pengingat_harian', 'upvote_milestone'];
const MILESTONE_OPTIONS = [25, 50, 100];
const MAX_DELAY_SECONDS = 60;
const MAX_REPORTS_LISTED = 30;

function ensureEnabled() {
  if (!env.ENABLE_TEST_NOTIFICATIONS) {
    throw AppError.forbidden(
      'Menu testing belum aktif di backend. Isi ENABLE_TEST_NOTIFICATIONS=true di .env lalu jalankan ulang server.',
    );
  }
}

async function getTestingStatus(userId) {
  if (!env.ENABLE_TEST_NOTIFICATIONS) {
    return { enabled: false, push_enabled: false, device_count: 0, milestones: MILESTONE_OPTIONS, reports: [] };
  }

  const [deviceCount, reports] = await Promise.all([
    prisma.deviceToken.count({ where: { userId } }),
    prisma.report.findMany({
      where: { userId },
      select: { id: true, title: true, upvoteCount: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_REPORTS_LISTED,
    }),
  ]);

  return {
    enabled: true,
    push_enabled: isPushEnabled(),
    device_count: deviceCount,
    milestones: MILESTONE_OPTIONS,
    reports: reports.map((r) => ({ id: r.id, title: r.title, upvote_count: r.upvoteCount })),
  };
}

async function buildTestNotification(userId, { type, reportId, milestone }) {
  if (type === 'pengingat_harian') {
    return {
      notification: { type, title: REMINDER_TITLE, body: REMINDER_BODY, reportId: null },
      data: { type },
    };
  }

  const report = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true, userId: true, title: true },
  });
  if (!report) throw AppError.notFound('Laporan tidak ditemukan');
  if (report.userId !== userId) {
    throw AppError.forbidden('Uji milestone hanya bisa memakai laporan milikmu sendiri');
  }

  const { title, body } = buildMilestoneMessage(report.title, milestone);
  return {
    notification: { type, title, body, reportId: report.id },
    data: { type, reportId: report.id },
  };
}

async function deliver(userId, { notification, data }) {

  await prisma.notification.create({ data: { userId, ...notification } });
  return sendPushToUser(userId, { title: notification.title, body: notification.body, data });
}

async function sendTestNotification(userId, { type, reportId, milestone, delaySeconds = 0 }) {
  ensureEnabled();
  const payload = await buildTestNotification(userId, { type, reportId, milestone });

  const result = {
    type,
    title: payload.notification.title,
    body: payload.notification.body,
    delay_seconds: delaySeconds,
    push_enabled: isPushEnabled(),
  };

  if (delaySeconds > 0) {
    const timer = setTimeout(() => {
      deliver(userId, payload).catch((err) => {
        console.error('[TestNotification] Gagal mengirim notifikasi uji:', err.message);
      });
    }, delaySeconds * 1000);
    timer.unref?.();
    return { ...result, scheduled: true };
  }

  const push = await deliver(userId, payload);
  return { ...result, scheduled: false, push };
}

module.exports = {
  TEST_TYPES,
  MILESTONE_OPTIONS,
  MAX_DELAY_SECONDS,
  getTestingStatus,
  sendTestNotification,
};
