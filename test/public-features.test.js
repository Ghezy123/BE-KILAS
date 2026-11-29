const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Test logika API tanpa mengubah database atau membaca kredensial lokal.
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
stub('../src/config/env', { PUBLIC_BASE_URL: 'http://localhost:3000' });
stub('../src/middlewares/upload', { REPORTS_DIR: path.resolve('uploads/reports') });
let reportQuery;
let aggregateQuery;
let groupQuery;
let searchQuery;
const user = { id: '11111111-1111-4111-8111-111111111111', username: 'zakky', nama: 'Nama Sama', bio: '', fotoProfil: null };
const prisma = {
  report: {
    findMany: async (query) => {
      reportQuery = query;
      return Array.from({ length: query.select ? 63 : 20 }, (_, i) => ({
        id: `report-${i}`, title: 'Laporan asli', category: 'kondisi_kampus',
        latitude: '-0.9142', longitude: '100.4608', userId: user.id,
        user, media: [], createdAt: new Date('2026-11-20T00:00:00Z'), upvoteCount: 2,
      }));
    },
    count: async () => 63,
    aggregate: async (query) => { aggregateQuery = query; return { _count: { _all: 63 }, _sum: { upvoteCount: 126 } }; },
    groupBy: async (query) => { groupQuery = query; return [{ userId: user.id, _count: { _all: 63 }, _sum: { upvoteCount: 126 } }]; },
  },
  user: {
    findMany: async (query) => { searchQuery = query; return [user]; },
    findUnique: async (query) => query.where.username === 'zakky' ? user : null,
  },
};
stub('../src/lib/prisma', prisma);
const reports = require('../src/services/report.service');
const users = require('../src/controllers/user.controller');
const schemas = require('../src/validators/report.validator');

async function request(handler, req) {
  let result;
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { result = { status: this.statusCode, body }; return this; } };
  await handler(req, res, (error) => { throw error; });
  return result;
}

test('Peta berisi seluruh titik, bukan hanya satu halaman timeline', async () => {
  const points = await reports.getMapReports();
  assert.equal(points.length, 63);
  assert.equal(reportQuery.take, undefined);
  assert.equal(reportQuery.skip, undefined);
  assert.equal(points[0].latitude, -0.9142);
  assert.deepEqual(Object.keys(points[0]).sort(), ['category', 'id', 'latitude', 'longitude', 'title']);
  await reports.getMapReports({ category: 'informasi_penting' });
  assert.deepEqual(reportQuery.where, { category: 'informasi_penting' });
  assert.equal(schemas.mapQuery.safeParse({ category: 'salah' }).success, false);
});

test('Profil publik mengagregasi seluruh laporan berdasarkan ID pengguna', async () => {
  const result = await request(users.getUserByUsername, { params: { username: '@ZaKkY' } });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.username, 'zakky');
  assert.equal(result.body.data.report_count, 63);
  assert.equal(result.body.data.total_upvotes, 126);
  assert.deepEqual(aggregateQuery.where, { userId: user.id });
  assert.equal('email' in result.body.data, false);
  assert.equal('password_hash' in result.body.data, false);
  const missing = await request(users.getUserByUsername, { params: { username: 'tidakada' } });
  assert.equal(missing.status, 404);
});

test('Pencarian mengirim total dari database dan username yang seragam', async () => {
  const result = await request(users.searchUsers, { query: { q: '@zakky' } });
  assert.equal(result.body.data[0].username, 'zakky');
  assert.equal(result.body.data[0].report_count, 63);
  assert.equal(result.body.data[0].total_upvotes, 126);
  assert.equal(searchQuery.where.OR.length, 3);
  assert.equal(searchQuery.where.OR[0].username.contains, 'zakky');
  assert.deepEqual(groupQuery.where.userId.in, [user.id]);
  const blank = await request(users.searchUsers, { query: {} });
  assert.deepEqual(blank.body.data, []);
});

test('Daftar laporan publik difilter ID dan memiliki urutan paginasi stabil', async () => {
  const parsed = schemas.getReportsQuery.parse({ user_id: user.id, page: '2', limit: '20' });
  const page = await reports.getReports(parsed);
  assert.equal(reportQuery.where.userId, user.id);
  assert.equal(reportQuery.where.user, undefined);
  assert.equal(reportQuery.skip, 20);
  assert.deepEqual(reportQuery.orderBy, [{ createdAt: 'desc' }, { id: 'desc' }]);
  assert.equal(page.has_more, true);
  assert.equal(page.total, 63);
  assert.equal(schemas.getReportsQuery.parse({ username: '@ZaKkY' }).username, 'zakky');
});

test('Statistik pribadi menghitung metrik, kategori, tren, dan laporan terpopuler sesuai ID pengguna', async () => {
  const result = await request(users.getMyStats, { userId: user.id, query: { period: 'semua' } });
  assert.equal(result.status, 200);
  assert.deepEqual(reportQuery.where, { userId: user.id });
  assert.equal(result.body.data.period, 'semua');
  assert.equal(result.body.data.all_time_reports, 20);
  assert.equal(result.body.data.all_time_upvotes, 40);
  assert.equal(result.body.data.total_reports, 20);
  assert.equal(result.body.data.total_upvotes_received, 40);
  assert.equal(result.body.data.by_category.kondisi_kampus, 20);
  assert.equal(result.body.data.by_category.informasi_penting, 0);
  assert.equal(result.body.data.trend.unit, 'Bulan');
  assert.equal(result.body.data.top_report.id, 'report-0');
  assert.equal(result.body.data.reports.length, 20);
});
