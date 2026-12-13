const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

stub('../src/config/env', {
  PUBLIC_BASE_URL: 'http://localhost:3000',
  ENABLE_CRON: false,
});
stub('../src/middlewares/upload', { REPORTS_DIR: path.resolve('uploads/reports') });
stub('../src/services/push.service', {
  sendPushToUser: async (targetUserId, payload) => {
    state.pushes.push({ userId: targetUserId, ...payload });
    return { sent: 1, failed: 0, removed: 0 };
  },
});

const userId = '11111111-1111-4111-8111-111111111111';
const otherUserId = '22222222-2222-4222-8222-222222222222';

const state = {
  lastActivityQuery: null,
  createdActivities: [],
  createdNotifications: [],
  pushes: [],
  updatedUserPrefs: null,
  deviceTokenUpsert: null,
  deviceTokenDeleted: null,
  deletedActivityId: null,
  clearedActivitiesFor: null,
  upvotes: new Set(),
  bookmarks: new Set(),
};

const prisma = {
  $transaction: async (opsOrFn) => {
    if (Array.isArray(opsOrFn)) {
      return Promise.all(opsOrFn);
    }
    return opsOrFn(prisma);
  },
  notification: {
    findMany: async () => [
      {
        id: 'notif-1',
        userId,
        type: 'upvote_milestone',
        title: '5 Upvote',
        body: 'Laporan mencapai 5 upvote',
        reportId: 'rep-1',
        isRead: false,
        createdAt: new Date('2026-12-09T01:00:00Z'),
      },
      {
        id: 'notif-2',
        userId,
        type: 'pengingat_harian',
        title: 'Belum melapor hari ini',
        body: 'Bagikan kondisi kampus',
        reportId: null,
        isRead: true,
        createdAt: new Date('2026-12-08T09:00:00Z'),
      },
    ],
    count: async () => 1,
    findUnique: async ({ where }) =>
      where.id === 'notif-1'
        ? { id: 'notif-1', userId }
        : where.id === 'notif-other'
          ? { id: 'notif-other', userId: otherUserId }
          : null,
    update: async ({ where, data }) => ({ id: where.id, ...data }),
    updateMany: async () => ({ count: 1 }),
    delete: async ({ where }) => ({ id: where.id }),
    deleteMany: async () => ({ count: 2 }),
    upsert: async ({ create }) => {
      state.createdNotifications.push(create);
      return create;
    },
    create: async ({ data }) => {
      if (data.dedupeKey && state.createdNotifications.some((n) => n.dedupeKey === data.dedupeKey)) {
        const err = new Error('Unique constraint failed on dedupe_key');
        err.code = 'P2002';
        throw err;
      }
      state.createdNotifications.push(data);
      return data;
    },
  },
  user: {
    findMany: async (args) => {
      state.reminderQuery = args;
      return [{ id: userId }];
    },
    update: async ({ where, data }) => {
      state.updatedUserPrefs = { id: where.id, ...data };
      return {
        id: where.id,
        email: 'zakky@gmail.com',
        username: 'zakky',
        nama: 'Zakky',
        bio: null,
        fotoProfil: null,
        fakultas: 'FTI',
        jurusan: 'SI',
        pengingatAktif: data.pengingatAktif,
      };
    },
  },
  deviceToken: {
    upsert: async ({ create }) => {
      state.deviceTokenUpsert = create;
      return { id: 'tok-1', ...create };
    },
    deleteMany: async ({ where }) => {
      state.deviceTokenDeleted = where;
      return { count: 1 };
    },
  },
  report: {
    findUnique: async ({ where }) => ({
      id: where.id,
      userId: state.reportOwnerId ?? otherUserId,
      title: 'AC Ruang C204 Mati',
      upvoteCount: state.reportUpvoteCount ?? 4,
    }),
    update: async ({ where, data }) => ({
      id: where.id,
      upvoteCount: (state.reportUpvoteCount ?? 4) + (data.upvoteCount.increment ? 1 : 0),
    }),
  },
  upvote: {
    findUnique: async ({ where }) => {
      const key = `${where.userId_reportId.userId}:${where.userId_reportId.reportId}`;
      return state.upvotes.has(key) ? { userId: where.userId_reportId.userId } : null;
    },
    create: async ({ data }) => {
      state.upvotes.add(`${data.userId}:${data.reportId}`);
      return data;
    },
    delete: async ({ where }) => {
      state.upvotes.delete(`${where.userId_reportId.userId}:${where.userId_reportId.reportId}`);
      return {};
    },
  },
  bookmark: {
    findUnique: async ({ where }) => {
      const key = `${where.userId_reportId.userId}:${where.userId_reportId.reportId}`;
      return state.bookmarks.has(key) ? { userId: where.userId_reportId.userId } : null;
    },
    create: async ({ data }) => {
      state.bookmarks.add(`${data.userId}:${data.reportId}`);
      return data;
    },
    delete: async ({ where }) => {
      state.bookmarks.delete(`${where.userId_reportId.userId}:${where.userId_reportId.reportId}`);
      return {};
    },
  },
  activityLog: {
    findMany: async (query) => {
      state.lastActivityQuery = query;
      return [
        {
          id: 'act-1',
          userId,
          actionType: 'upvote_laporan',
          reportId: 'rep-1',
          reportTitle: 'AC Ruang C204 Mati',
          createdAt: new Date('2026-12-09T02:00:00Z'),
        },
        {
          id: 'act-2',
          userId,
          actionType: 'bookmark_laporan',
          reportId: 'rep-2',
          reportTitle: 'Info Beasiswa',
          createdAt: new Date('2026-12-09T01:00:00Z'),
        },
      ];
    },
    findUnique: async ({ where }) =>
      where.id === 'act-1'
        ? { id: 'act-1', userId }
        : where.id === 'act-other'
          ? { id: 'act-other', userId: otherUserId }
          : null,
    create: async ({ data }) => {
      state.createdActivities.push(data);
      return data;
    },
    delete: async ({ where }) => {
      state.deletedActivityId = where.id;
      return { id: where.id };
    },
    deleteMany: async ({ where }) => {
      state.clearedActivitiesFor = where.userId;
      return { count: 2 };
    },
  },
};

stub('../src/lib/prisma', prisma);

const notifications = require('../src/controllers/notification.controller');
const users = require('../src/controllers/user.controller');
const reports = require('../src/services/report.service');
const dailyReminder = require('../src/jobs/dailyReminder.job');

async function request(handler, req) {
  let result;
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      result = { status: this.statusCode, body };
      return this;
    },
  };
  let caught = null;
  await handler(req, res, (err) => {
    caught = err;
  });
  if (caught) throw caught;
  return result;
}

test('FR-C1: GET /api/notifications mengembalikan items + unreadCount', async () => {
  const res = await request(notifications.getNotifications, { userId });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.items.length, 2);
  assert.equal(res.body.data.unread_count, 1);
  assert.equal(res.body.data.unreadCount, 1);
  assert.equal(res.body.data.items[0].report_id, 'rep-1');
});

test('FR-C1: Mark read & delete notifikasi memvalidasi kepemilikan user', async () => {
  const readRes = await request(notifications.markAsRead, {
    userId,
    params: { id: 'notif-1' },
  });
  assert.equal(readRes.body.data.is_read, true);

  await assert.rejects(
    () => request(notifications.deleteNotification, { userId, params: { id: 'notif-other' } }),
    (err) => err.status === 404,
  );
});

test('FR-C1: PATCH /api/users/me/preferences menyimpan saklar pengingat harian', async () => {
  const res = await request(users.updateMyPreferences, {
    userId,
    body: { dailyReminderEnabled: false },
  });
  assert.equal(res.status, 200);
  assert.equal(state.updatedUserPrefs.pengingatAktif, false);
  assert.equal(res.body.data.pengingat_aktif, false);
  assert.equal(res.body.data.dailyReminderEnabled, false);

  await assert.rejects(
    () => request(users.updateMyPreferences, { userId, body: { dailyReminderEnabled: 'ya' } }),
    (err) => err.status === 422,
  );
});

test('FR-C5: Upvote & Bookmark mencatat ActivityLog hanya saat memberi aksi', async () => {
  state.createdActivities = [];
  const up1 = await reports.toggleUpvote(userId, 'rep-1');
  assert.equal(up1.is_upvoted, true);
  assert.equal(state.createdActivities.at(-1).actionType, 'upvote_laporan');

  const up2 = await reports.toggleUpvote(userId, 'rep-1');
  assert.equal(up2.is_upvoted, false);
  assert.equal(state.createdActivities.length, 1);

  const bm1 = await reports.toggleBookmark(userId, 'rep-1');
  assert.equal(bm1.is_bookmarked, true);
  assert.equal(state.createdActivities.at(-1).actionType, 'bookmark_laporan');

  const bm2 = await reports.toggleBookmark(userId, 'rep-1');
  assert.equal(bm2.is_bookmarked, false);
  assert.equal(state.createdActivities.length, 2);
});

test('FR-C5: GET /api/users/me/activities mendukung filter type & tanggal dan hapus satuan/semua', async () => {
  const res = await request(users.getMyActivities, {
    userId,
    query: {
      type: 'UPVOTE_REPORT',
      startDate: '2026-12-01',
      endDate: '2026-12-09',
    },
  });
  assert.equal(res.status, 200);
  assert.equal(state.lastActivityQuery.where.actionType, 'upvote_laporan');
  assert.ok(state.lastActivityQuery.where.createdAt.gte instanceof Date);
  assert.ok(state.lastActivityQuery.where.createdAt.lte instanceof Date);
  assert.equal(res.body.data[0].action_code, 'UPVOTE_REPORT');

  const delOne = await request(users.deleteMyActivity, {
    userId,
    params: { id: 'act-1' },
  });
  assert.equal(delOne.status, 200);
  assert.equal(state.deletedActivityId, 'act-1');

  await assert.rejects(
    () => request(users.deleteMyActivity, { userId, params: { id: 'act-other' } }),
    (err) => err.status === 404,
  );

  const delAll = await request(users.clearMyActivities, { userId });
  assert.equal(delAll.status, 200);
  assert.equal(state.clearedActivitiesFor, userId);
});

test('FR-C1: Daily reminder job hanya membuat notifikasi setelah pukul 16:00 WIB', async () => {
  state.createdNotifications = [];
  // 10:00 WIB = 03:00 UTC -> belum waktunya
  const before = await dailyReminder.runDailyReminderCheck(new Date('2026-12-09T03:00:00Z'));
  assert.equal(before, 0);

  // 16:05 WIB = 09:05 UTC -> kirim pengingat
  const after = await dailyReminder.runDailyReminderCheck(new Date('2026-12-09T09:05:00Z'));
  assert.equal(after, 1);
  assert.equal(state.createdNotifications[0].type, 'pengingat_harian');
  assert.equal(state.createdNotifications[0].dedupeKey, `reminder_${userId}_2026-12-09`);
});

test('FR-B7: Pengingat harian mengirim push FCM sekali per hari meski job berjalan berulang', async () => {
  state.createdNotifications = [];
  state.pushes = [];

  // Sebelum 16:00 WIB: tidak ada notifikasi maupun push.
  await dailyReminder.runDailyReminderCheck(new Date('2026-12-10T08:59:00Z'));
  assert.equal(state.pushes.length, 0);

  // 16:05 WIB: notifikasi dibuat dan push dikirim.
  const first = await dailyReminder.runDailyReminderCheck(new Date('2026-12-10T09:05:00Z'));
  // Hanya pengguna dengan saklar pengingat aktif yang belum melapor hari itu (WIB).
  assert.equal(state.reminderQuery.where.pengingatAktif, true);
  const createdAt = state.reminderQuery.where.reports.none.createdAt;
  assert.equal(createdAt.gte.toISOString(), '2026-12-09T17:00:00.000Z');
  assert.equal(createdAt.lt.toISOString(), '2026-12-10T17:00:00.000Z');
  assert.equal(first, 1);
  assert.equal(state.pushes.length, 1);
  assert.equal(state.pushes[0].userId, userId);
  assert.equal(state.pushes[0].title, 'Kampus hari ini aman-aman aja? 👀');
  assert.equal(state.pushes[0].body, state.createdNotifications[0].body);
  assert.deepEqual(state.pushes[0].data, { type: 'pengingat_harian' });

  // 16:20 WIB (siklus berikutnya): sudah ada -> tidak ada push ganda.
  const second = await dailyReminder.runDailyReminderCheck(new Date('2026-12-10T09:20:00Z'));
  assert.equal(second, 0);
  assert.equal(state.pushes.length, 1);
  assert.equal(state.createdNotifications.length, 1);

  // Hari berikutnya: pengingat baru dikirim lagi.
  const nextDay = await dailyReminder.runDailyReminderCheck(new Date('2026-12-11T09:05:00Z'));
  assert.equal(nextDay, 1);
  assert.equal(state.pushes.length, 2);

  // parseReminderSchedule mendukung REMINDER_CRON custom dan fallback aman ke 16:00.
  assert.deepEqual(dailyReminder.parseReminderSchedule('30 18 * * *'), { hour: 18, minute: 30 });
  assert.deepEqual(dailyReminder.parseReminderSchedule(undefined), { hour: 16, minute: 0 });
  assert.deepEqual(dailyReminder.parseReminderSchedule('invalid cron'), { hour: 16, minute: 0 });
});

test('FR-A8: Milestone upvote hanya 25, 50, 100, lalu kelipatan 100', () => {
  const milestones = [];
  for (let n = 1; n <= 500; n += 1) if (reports.isMilestone(n)) milestones.push(n);
  assert.deepEqual(milestones, [25, 50, 100, 200, 300, 400, 500]);
});

test('FR-A8: Milestone upvote menyimpan notifikasi dan mengirim push FCM sekali ke pelapor', async () => {
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  state.createdNotifications = [];
  state.pushes = [];
  state.upvotes = new Set();

  try {
    // Upvote ke-5 (bukan milestone lagi): tidak ada notifikasi.
    state.reportUpvoteCount = 4;
    await reports.toggleUpvote(userId, 'rep-ms');
    await flush();
    assert.equal(state.createdNotifications.length, 0);
    assert.equal(state.pushes.length, 0);
    await reports.toggleUpvote(userId, 'rep-ms'); // tarik lagi

    // Upvote ke-25 oleh orang lain: notifikasi + push ke pemilik laporan.
    state.reportUpvoteCount = 24;
    const res = await reports.toggleUpvote(userId, 'rep-ms');
    await flush();
    assert.equal(res.upvote_count, 25);
    assert.equal(state.createdNotifications.length, 1);
    const notif = state.createdNotifications[0];
    assert.equal(notif.userId, otherUserId);
    assert.equal(notif.type, 'upvote_milestone');
    assert.equal(notif.reportId, 'rep-ms');
    assert.equal(notif.dedupeKey, 'upvote_rep-ms_25');
    assert.equal(notif.title, 'Laporanmu tembus 25 upvote!');
    assert.equal(state.pushes.length, 1);
    assert.equal(state.pushes[0].userId, otherUserId);
    assert.equal(state.pushes[0].title, notif.title);
    assert.equal(state.pushes[0].body, notif.body);
    assert.deepEqual(state.pushes[0].data, { type: 'upvote_milestone', reportId: 'rep-ms' });

    // Ditarik lalu diberi lagi di angka 25: tidak ada notifikasi/push ganda.
    await reports.toggleUpvote(userId, 'rep-ms');
    await reports.toggleUpvote(userId, 'rep-ms');
    await flush();
    assert.equal(state.createdNotifications.length, 1);
    assert.equal(state.pushes.length, 1);

    // Upvote dari pelapor sendiri tidak memicu notifikasi.
    state.upvotes = new Set();
    state.reportOwnerId = userId;
    state.reportUpvoteCount = 49;
    await reports.toggleUpvote(userId, 'rep-own');
    await flush();
    assert.equal(state.createdNotifications.length, 1);
    assert.equal(state.pushes.length, 1);
  } finally {
    state.reportUpvoteCount = undefined;
    state.reportOwnerId = undefined;
    state.upvotes = new Set();
  }
});

test('FCM: POST & DELETE /api/users/me/devices mendaftarkan dan menghapus token perangkat', async () => {
  const regRes = await request(users.registerDeviceToken, {
    userId,
    body: { fcm_token: 'fid-token-123', platform: 'android' },
  });
  assert.equal(regRes.status, 200);
  assert.equal(state.deviceTokenUpsert.fcmToken, 'fid-token-123');
  assert.equal(state.deviceTokenUpsert.platform, 'android');

  const delRes = await request(users.unregisterDeviceToken, {
    userId,
    params: { fcmToken: 'fid-token-123' },
  });
  assert.equal(delRes.status, 200);
  assert.equal(state.deviceTokenDeleted.fcmToken, 'fid-token-123');
});

