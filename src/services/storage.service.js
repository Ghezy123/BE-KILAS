const path = require('node:path');
const fs = require('node:fs').promises;
const env = require('../config/env');
const AppError = require('../utils/AppError');
const { REPORTS_DIR } = require('../middlewares/upload');

/**
 * Penyimpanan media laporan.
 *
 * - CLOUDINARY_URL terisi  -> file dipindah ke Cloudinary, DB menyimpan URL https penuh.
 * - CLOUDINARY_URL kosong  -> file tetap di folder uploads/ (pengembangan lokal).
 *
 * Multer selalu menulis ke uploads/reports/ dulu. Di server gratis (mis. Render)
 * folder itu hilang saat restart, karena itu file dipindah ke Cloudinary.
 */
const CLOUDINARY_FOLDER = 'kilas/reports';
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

/** Hapus file dari folder uploads/reports/. Aman jika file sudah tidak ada. */
async function removeLocalFile(filename) {
  if (!filename) return;
  await fs.unlink(path.join(REPORTS_DIR, path.basename(filename))).catch(() => {});
}

/** Bersihkan file sementara milik request yang ditolak. */
async function discardUploads(files = []) {
  await Promise.all((files || []).map((f) => removeLocalFile(f.filename)));
}

/** Ambil jenis & public_id dari URL Cloudinary milik aplikasi ini, atau null. */
function parseCloudinaryUrl(mediaUrl, cloudName) {
  const match = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video)\/upload\/(?:v\d+\/)?(.+)\.\w+$/i.exec(
    mediaUrl ?? '',
  );
  if (!match || match[1] !== cloudName || !match[3].startsWith(`${CLOUDINARY_FOLDER}/`)) return null;
  return { resourceType: match[2], publicId: match[3] };
}

async function uploadToCloudinary(cloudinary, file) {
  const result = await cloudinary.uploader.upload(path.join(REPORTS_DIR, file.filename), {
    folder: CLOUDINARY_FOLDER,
    public_id: path.parse(file.filename).name,
    resource_type: isVideo(file) ? 'video' : 'image',
    timeout: UPLOAD_TIMEOUT_MS,
  });
  return result.secure_url;
}

/**
 * Simpan semua file laporan secara permanen. Mengembalikan nilai `mediaUrl`
 * untuk DB dengan urutan sama seperti `files`. Jika satu saja gagal, yang
 * sudah terunggah dihapus lagi agar tidak ada file yatim.
 */
async function storeReportMedia(files) {
  const cloudinary = getCloudinary();
  if (!cloudinary) return files.map((f) => `reports/${f.filename}`);

  const results = await Promise.allSettled(files.map((f) => uploadToCloudinary(cloudinary, f)));
  await discardUploads(files);

  const urls = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    const reason = failed.reason?.message ?? failed.reason?.error?.message ?? 'tidak diketahui';
    console.error('[Storage] Gagal mengunggah ke Cloudinary:', reason);
    await Promise.all(urls.map(removeReportMedia));
    throw new AppError(502, 'MEDIA_UPLOAD_FAILED', 'Gagal menyimpan foto/video, coba lagi nanti');
  }
  return urls;
}

/** Hapus satu media laporan dari tempat penyimpanannya. Tidak pernah melempar error. */
async function removeReportMedia(mediaUrl) {
  if (!mediaUrl) return;
  if (!/^https?:\/\//i.test(mediaUrl)) {
    await removeLocalFile(mediaUrl);
    return;
  }

  const cloudinary = getCloudinary();
  const asset = cloudinary && parseCloudinaryUrl(mediaUrl, cloudinary.config().cloud_name);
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
  storeReportMedia,
  removeReportMedia,
  discardUploads,
  parseCloudinaryUrl,
};
