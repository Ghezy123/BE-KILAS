const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kilas-storage-'));
const env = { CLOUDINARY_URL: '' };
const calls = { uploaded: [], destroyed: [] };
let failOn = null;

stub('../src/config/env', env);
stub('../src/middlewares/upload', { REPORTS_DIR: dir, AVATARS_DIR: dir });
stub('cloudinary', {
  v2: {
    config: () => ({ cloud_name: 'demo' }),
    uploader: {
      upload: async (file, opts) => {
        if (path.basename(file) === failOn) throw { message: 'ditolak' };
        assert.ok(fs.existsSync(file));
        calls.uploaded.push(opts);
        return {
          secure_url: `https://res.cloudinary.com/demo/${opts.resource_type}/upload/v1/${opts.folder}/${opts.public_id}${path.extname(file)}`,
        };
      },
      destroy: async (publicId, opts) => calls.destroyed.push([publicId, opts.resource_type]),
    },
  },
});

const storage = require('../src/services/storage.service');

function makeFile(filename, mimetype) {
  fs.writeFileSync(path.join(dir, filename), 'x');
  return { filename, mimetype };
}

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('Storage: tanpa CLOUDINARY_URL file tetap lokal dan bisa dihapus', async () => {
  const file = makeFile('lokal.jpg', 'image/jpeg');
  assert.deepEqual(await storage.storeReportMedia([file]), ['reports/lokal.jpg']);
  assert.ok(fs.existsSync(path.join(dir, 'lokal.jpg')));
  await storage.removeReportMedia('reports/lokal.jpg');
  assert.ok(!fs.existsSync(path.join(dir, 'lokal.jpg')));
});

test('Storage: Cloudinary menyimpan foto & video berurutan lalu membersihkan file sementara', async () => {
  env.CLOUDINARY_URL = 'cloudinary://key:secret@demo';
  const urls = await storage.storeReportMedia([
    makeFile('a.jpg', 'image/jpeg'),
    makeFile('b.mp4', 'video/mp4'),
  ]);
  assert.deepEqual(urls, [
    'https://res.cloudinary.com/demo/image/upload/v1/kilas/reports/a.jpg',
    'https://res.cloudinary.com/demo/video/upload/v1/kilas/reports/b.mp4',
  ]);
  assert.deepEqual(fs.readdirSync(dir), []);
  await storage.removeReportMedia(urls[1]);
  assert.deepEqual(calls.destroyed, [['kilas/reports/b', 'video']]);
});

test('Storage: satu file gagal -> 502 dan file yang sudah terunggah dihapus', async () => {
  calls.destroyed.length = 0;
  failOn = 'd.jpg';
  await assert.rejects(
    storage.storeReportMedia([makeFile('c.jpg', 'image/jpeg'), makeFile('d.jpg', 'image/jpeg')]),
    { status: 502, code: 'MEDIA_UPLOAD_FAILED' },
  );
  assert.deepEqual(calls.destroyed, [['kilas/reports/c', 'image']]);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('Storage: foto profil masuk folder avatars dan tidak bisa menghapus media laporan', async () => {
  calls.destroyed.length = 0;
  const url = await storage.storeAvatar(makeFile('muka.png', 'image/png'));
  assert.equal(url, 'https://res.cloudinary.com/demo/image/upload/v1/kilas/avatars/muka.png');
  await storage.removeAvatar('https://res.cloudinary.com/demo/image/upload/v1/kilas/reports/a.jpg');
  await storage.removeAvatar('https://images.unsplash.com/photo-1.jpg');
  await storage.removeAvatar(null);
  assert.deepEqual(calls.destroyed, []);
  await storage.removeAvatar(url);
  assert.deepEqual(calls.destroyed, [['kilas/avatars/muka', 'image']]);
});

test('Storage: URL luar atau akun Cloudinary lain tidak pernah dihapus', async () => {
  calls.destroyed.length = 0;
  await storage.removeReportMedia('https://images.unsplash.com/photo-1.jpg');
  await storage.removeReportMedia('https://res.cloudinary.com/lain/image/upload/v1/kilas/reports/a.jpg');
  await storage.removeReportMedia('https://res.cloudinary.com/demo/image/upload/v1/pribadi/a.jpg');
  assert.deepEqual(calls.destroyed, []);
});
