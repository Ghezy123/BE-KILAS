const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const AppError = require('../src/utils/AppError');

function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const id = 'e646d96c-df80-4b3d-96f8-98321decac5e';
const report = {
  id,
  title: '<script>alert(1)</script> "AC" rusak',
  description: 'Baris 1 & 2',
  badge_label: 'Kondisi Kampus',
  location_name: 'Gedung C',
  media: [{ type: 'video', url: 'https://res.cloudinary.com/demo/video/upload/v1/kilas/reports/b.mp4' }],
};
stub('../src/config/env', { PUBLIC_BASE_URL: 'https://api.test/' });
stub('../src/services/report.service', {
  getReportById: async (reportId) => {
    if (reportId !== id) throw AppError.notFound();
    return report;
  },
});

let server;
let base;
test.before(async () => {
  server = express().use(require('../src/routes/share.routes')).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('Share: halaman laporan aman dari HTML pengguna dan punya pratinjau', async () => {
  const res = await fetch(`${base}/p/${id}`);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.ok(!html.includes('<script'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &quot;AC&quot; rusak'));
  assert.ok(html.includes(`content="https://api.test/p/${id}"`));
  assert.ok(html.includes('content="https://res.cloudinary.com/demo/video/upload/v1/kilas/reports/b.jpg"'));
  assert.ok(html.includes(`href="kilas://p/${id}"`));
});

test('Share: laporan terhapus atau ID tidak valid menampilkan halaman 404', async () => {
  for (const bad of ['11111111-1111-4111-8111-111111111111', 'abc', '%3Cscript%3E']) {
    const res = await fetch(`${base}/p/${bad}`);
    assert.equal(res.status, 404);
    assert.match(await res.text(), /Laporan tidak ditemukan/);
  }
});

test('Share: assetlinks.json memuat paket dan sidik jari aplikasi', async () => {
  const res = await fetch(`${base}/.well-known/assetlinks.json`);
  const [entry] = await res.json();
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(entry.target.package_name, 'com.example.pemob_kilas');
  assert.match(entry.target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});
