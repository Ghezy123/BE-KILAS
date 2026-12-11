const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const env = {
  PUBLIC_BASE_URL: 'http://localhost:3000',
  ENABLE_CRON: false,
  ENABLE_TEST_NOTIFICATIONS: true,
};
stub('../src/config/env', env);
stub('../src/middlewares/upload', { REPORTS_DIR: path.resolve('uploads/reports') });

const ownerId = '11111111-1111-4111-8111-111111111111';
const strangerId = '22222222-2222-4222-8222-222222222222';
const state = { created: [], pushes: [] };

stub('../src/services/push.service', {
  isPushEnabled: () => true,
  sendPushToUser: async (userId, payload) => {
    state.pushes.push({ userId, ...payload });
    return { sent: 1, failed: 0, removed: 0 };
  },
});
stub('../src/lib/prisma', {
  deviceToken: { count: async () => 1 },
  notification: {
    create: async ({ data }) => {
      state.created.push(data);
      return data;
    },
  },
  report: {
    findMany: async () => [{ id: 'rep-1', title: 'AC Ruang C204 Mati', upvoteCount: 3 }],
    findUnique: async ({ where }) =>
      where.id === 'rep-1' ? { id: 'rep-1', userId: ownerId, title: 'AC Ruang C204 Mati' } : null,
  },
});

const service = require('../src/services/testNotification.service');
const { sendTestNotification: schema } = require('../src/validators/testing.validator');
const { REMINDER_TITLE } = require('../src/jobs/dailyReminder.job');

function reset() {
  state.created = [];
  state.pushes = [];
  env.ENABLE_TEST_NOTIFICATIONS = true;
}

test('Testing: pengingat harian uji tersimpan di riwayat dan dikirim lewat push, berulang tanpa dedupe', async () => {
  reset();
  await service.sendTestNotification(ownerId, { type: 'pengingat_harian' });
  await service.sendTestNotification(ownerId, { type: 'pengingat_harian' });

  assert.equal(state.created.length, 2);
  assert.equal(state.created[0].title, REMINDER_TITLE);
  assert.equal(state.created[0].dedupeKey, undefined);
  assert.equal(state.pushes.length, 2);
  assert.equal(state.pushes[0].userId, ownerId);
  assert.deepEqual(state.pushes[0].data, { type: 'pengingat_harian' });
});

test('Testing: milestone uji memakai teks asli dan membawa reportId untuk navigasi', async () => {
  reset();
  const res = await service.sendTestNotification(ownerId, {
    type: 'upvote_milestone',
    reportId: 'rep-1',
    milestone: 50,
  });

  assert.equal(res.title, 'Laporanmu tembus 50 upvote!');
  assert.equal(state.created[0].reportId, 'rep-1');
  assert.equal(state.created[0].type, 'upvote_milestone');
  assert.deepEqual(state.pushes[0].data, { type: 'upvote_milestone', reportId: 'rep-1' });
});

test('Testing: milestone uji menolak laporan milik orang lain dan laporan yang tidak ada', async () => {
  reset();
  await assert.rejects(
    () => service.sendTestNotification(strangerId, { type: 'upvote_milestone', reportId: 'rep-1', milestone: 25 }),
    (err) => err.status === 403,
  );
  await assert.rejects(
    () => service.sendTestNotification(ownerId, { type: 'upvote_milestone', reportId: 'nope', milestone: 25 }),
    (err) => err.status === 404,
  );
  assert.equal(state.pushes.length, 0);
});

test('Testing: jeda menjadwalkan pengiriman dan respons kembali lebih dulu', async (t) => {
  reset();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const res = await service.sendTestNotification(ownerId, { type: 'pengingat_harian', delaySeconds: 10 });
  assert.equal(res.scheduled, true);
  assert.equal(state.pushes.length, 0);

  t.mock.timers.tick(10_000);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.pushes.length, 1);
});

test('Testing: menu nonaktif bila ENABLE_TEST_NOTIFICATIONS=false', async () => {
  reset();
  env.ENABLE_TEST_NOTIFICATIONS = false;
  await assert.rejects(
    () => service.sendTestNotification(ownerId, { type: 'pengingat_harian' }),
    (err) => err.status === 403,
  );
  const status = await service.getTestingStatus(ownerId);
  assert.equal(status.enabled, false);
  assert.deepEqual(status.reports, []);
  assert.equal(state.pushes.length, 0);
});

test('Testing: validasi body (milestone wajib laporan & angka yang tersedia, jeda maks 60 detik)', () => {
  assert.equal(schema.safeParse({ type: 'pengingat_harian' }).success, true);
  assert.equal(schema.safeParse({ type: 'upvote_milestone' }).success, false);
  assert.equal(schema.safeParse({ type: 'upvote_milestone', report_id: 'rep-1', milestone: 30 }).success, false);
  assert.equal(schema.safeParse({ type: 'upvote_milestone', report_id: 'rep-1', milestone: 100 }).success, true);
  assert.equal(schema.safeParse({ type: 'pengingat_harian', delay_seconds: 61 }).success, false);
  assert.equal(schema.safeParse({ type: 'lainnya' }).success, false);
});
