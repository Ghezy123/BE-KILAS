const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const userId = '11111111-1111-4111-8111-111111111111';
let user;
let failUpdate = false;
stub('../src/config/env', { PUBLIC_BASE_URL: 'https://api.test', CLOUDINARY_URL: '', NODE_ENV: 'test' });
stub('../src/middlewares/auth', { requireAuth: (req, res, next) => { req.userId = userId; next(); } });
stub('../src/lib/prisma', {
  user: {
    findFirst: async ({ where }) => (where.username === 'dipakai' ? { id: 'lain' } : null),
    findUnique: async () => user,
    update: async ({ data }) => {
      if (failUpdate) throw new Error('db mati');
      user = { ...user, ...data };
      return user;
    },
  },
});

const { AVATARS_DIR } = require('../src/middlewares/upload');
const { errorHandler } = require('../src/middlewares/errorHandler');
const before = new Set(fs.readdirSync(AVATARS_DIR));
const newFiles = () => fs.readdirSync(AVATARS_DIR).filter((f) => !before.has(f));

let server;
let url;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/users', require('../src/routes/user.routes'));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${server.address().port}/users/me`;
});
test.after(() => {
  server.close();
  for (const f of newFiles()) fs.unlinkSync(path.join(AVATARS_DIR, f));
});
test.beforeEach(() => {
  failUpdate = false;
  user = { id: userId, email: 'z@x.id', username: 'zakky', nama: 'Zakky', bio: 'Lama', fotoProfil: null, fakultas: 'FTI', jurusan: 'SI', pengingatAktif: true };
});

async function patch(fields, photo) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (photo) form.append('foto_profil', new Blob(['x'], { type: photo.type }), photo.name);
  const res = await fetch(url, { method: 'PATCH', body: form });
  return { status: res.status, body: await res.json() };
}

test('Profil: data teks tersimpan, "@" dibuang, dan string kosong mengosongkan', async () => {
  const { status, body } = await patch({ nama: ' Zakky Baru ', username: '@Zakky_2', bio: '', jurusan: '' });
  assert.equal(status, 200);
  assert.equal(body.data.nama, 'Zakky Baru');
  assert.equal(body.data.username, 'zakky_2');
  assert.equal(body.data.bio, null);
  assert.equal(body.data.jurusan, null);
  assert.equal(body.data.fakultas, 'FTI');
});

test('Profil: username terpakai ditolak tanpa meninggalkan file', async () => {
  const { status } = await patch({ username: 'dipakai' }, { name: 'a.jpg', type: 'image/jpeg' });
  assert.equal(status, 409);
  assert.deepEqual(newFiles(), []);
});

test('Profil: foto diganti, foto lama terhapus, ekstensi berbahaya diabaikan', async () => {
  const first = await patch({}, { name: 'a.html', type: 'image/png' });
  assert.equal(first.status, 200);
  assert.match(first.body.data.foto_profil, /^https:\/\/api\.test\/uploads\/avatars\/[\w-]+\.jpg$/);
  const second = await patch({}, { name: 'b.png', type: 'image/png' });
  assert.deepEqual(newFiles(), [path.basename(second.body.data.foto_profil)]);
});

test('Profil: gagal simpan ke DB menghapus foto baru', async (t) => {
  t.mock.method(console, 'error', () => {});
  const existing = newFiles();
  failUpdate = true;
  assert.equal((await patch({}, { name: 'c.jpg', type: 'image/jpeg' })).status, 500);
  assert.deepEqual(newFiles(), existing);
  assert.equal((await patch({}, { name: 'c.gif', type: 'image/gif' })).status, 422);
});
