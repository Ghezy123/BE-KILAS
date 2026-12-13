const path = require('node:path');
const fs = require('node:fs').promises;
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { REPORTS_DIR, AVATARS_DIR } = require('../middlewares/upload');

/**
 * Penyimpanan media laporan dan foto profil.
 *
 * - CLOUDINARY_URL terisi  -> file dipindah ke Cloudinary, DB menyimpan URL https penuh.
 * - CLOUDINARY_URL kosong  -> file tetap di folder uploads/ (pengembangan lokal).
 *
 * Multer selalu menulis ke folder uploads/ dulu. Di server gratis (mis. Render)
 * folder itu hilang saat restart, karena itu file dipindah ke Cloudinary.
 */
const REPORTS = { dir: REPORTS_DIR, prefix: 'reports', cloudFolder: 'kilas/reports' };
const AVATARS = { dir: AVATARS_DIR, prefix: 'avatars', cloudFolder: 'kilas/avatars' };
const UPLOAD_TIMEOUT_MS = 60 * 1000;

let client;

/** Klien Cloudinary, atau null jika tidak dikonfigurasi. */
function getCloudinary() {
  if (!env.CLOUDINARY_URL) return null;
  if (!client) {
    const { v2 } = require('cloudinary');
    const url = new URL(env.CLOUDINARY_URL);
    v2.config({
      cloud_name: url.hostname,
      api_key: decodeURIComponent(url.username),
      api_secret: decodeURIComponent(url.password),
      secure: true,
    });
    client = v2;
  }
  return client;
}

function isVideo(file) {
  return file.mimetype.toLowerCase().startsWith('video/');
}

/** Hapus file dari folder uploads/ milik `target`. Aman jika file sudah tidak ada. */
async function removeLocalFile(target, filename) {
  if (!filename) return;
  await fs.unlink(path.join(target.dir, path.basename(filename))).catch(() => {});
}

async function discard(target, files) {
  await Promise.all((files || []).map((f) => removeLocalFile(target, f.filename)));
}

/** Ambil jenis & public_id dari URL Cloudinary milik aplikasi ini, atau null. */
function parseCloudinaryUrl(mediaUrl, cloudName, folder = REPORTS.cloudFolder) {
  const match = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:v\d+\/)?(.+)\.\w+$/i.exec(
    mediaUrl ?? '',
  );
  if (!match || match[1] !== cloudName || !match[3].startsWith(`${folder}/`)) return null;
  return { resourceType: match[2], publicId: match[3] };
}

async function uploadToCloudinary(cloudinary, target, file) {
  const result = await cloudinary.uploader.upload(path.join(target.dir, file.filename), {
    folder: target.cloudFolder,
    public_id: path.parse(file.filename).name,
    resource_type: isVideo(file) ? 'video' : 'image',
    timeout: UPLOAD_TIMEOUT_MS,
  });
  return result.secure_url;
}

/**
 * Simpan semua file secara permanen. Mengembalikan nilai untuk kolom URL di
 * DB dengan urutan sama seperti `files`. Jika satu saja gagal, yang
 * sudah terunggah dihapus lagi agar tidak ada file yatim.
 */
async function store(target, files) {
  const cloudinary = getCloudinary();
  if (!cloudinary) return files.map((f) => `${target.prefix}/${f.filename}`);

  const results = await Promise.allSettled(files.map((f) => uploadToCloudinary(cloudinary, target, f)));
  await discard(target, files);

  const urls = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    const reason = failed.reason?.message ?? failed.reason?.error?.message ?? 'tidak diketahui';
    console.error('[Storage] Gagal mengunggah ke Cloudinary:', reason);
    await Promise.all(urls.map((url) => remove(target, url)));
    throw new AppError(502, 'MEDIA_UPLOAD_FAILED', 'Gagal menyimpan foto/video, coba lagi nanti');
  }
  return urls;
}

/** Hapus satu file dari tempat penyimpanannya. Tidak pernah melempar error. */
async function remove(target, mediaUrl) {
  if (!mediaUrl) return;
  if (!/^https?:\/\//i.test(mediaUrl)) {
    await removeLocalFile(target, mediaUrl);
    return;
  }

  const cloudinary = getCloudinary();
  const asset = cloudinary && parseCloudinaryUrl(mediaUrl, cloudinary.config().cloud_name, target.cloudFolder);
  if (!asset) return; // URL luar (mis. data seed): bukan milik kita
  try {
    await cloudinary.uploader.destroy(asset.publicId, {
      resource_type: asset.resourceType,
      invalidate: true,
    });
  } catch (err) {
    console.error('[Storage] Gagal menghapus dari Cloudinary:', err?.message ?? 'tidak diketahui');
  }
}

module.exports = {
  storeReportMedia: (files) => store(REPORTS, files),
  removeReportMedia: (mediaUrl) => remove(REPORTS, mediaUrl),
  /** Bersihkan file sementara milik request yang ditolak. */
  discardUploads: (files) => discard(REPORTS, files),

  storeAvatar: async (file) => (await store(AVATARS, [file]))[0],
  removeAvatar: (avatarUrl) => remove(AVATARS, avatarUrl),
  discardAvatar: (file) => discard(AVATARS, file ? [file] : []),
  parseCloudinaryUrl,
};
