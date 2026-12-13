const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const multer = require('multer');
const AppError = require('../utils/AppError');

const REPORTS_DIR = path.join(__dirname, '..', '..', 'uploads', 'reports');
const AVATARS_DIR = path.join(__dirname, '..', '..', 'uploads', 'avatars');

// Pastikan folder penyimpanan tersedia
for (const dir of [REPORTS_DIR, AVATARS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);

const reportStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, REPORTS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const randomHex = crypto.randomBytes(8).toString('hex');
    const timestamp = Date.now();
    cb(null, `${timestamp}-${randomHex}${ext}`);
  },
});

// Sebagian klien (mis. package http Flutter tanpa contentType) mengirim
// application/octet-stream. Tebak dari ekstensi agar file sah tidak ditolak.
const MIME_BY_EXTENSION = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
};

function fileFilter(req, file, cb) {
  if (file.mimetype.toLowerCase() === 'application/octet-stream') {
    const guessed = MIME_BY_EXTENSION[path.extname(file.originalname).toLowerCase()];
    // mimetype diperbarui agar service mengenali foto/video dengan benar.
    if (guessed) file.mimetype = guessed;
  }
  if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    return cb(
      AppError.mediaInvalid(
        'Format file tidak didukung. Unggah foto (JPG, PNG, WEBP) atau video (MP4, MOV)',
      ),
    );
  }
  cb(null, true);
}

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const avatarStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, AVATARS_DIR);
  },
  filename: (req, file, cb) => {
    // Ekstensi dari klien tidak dipercaya (mis. .html): file ini disajikan publik.
    const original = path.extname(file.originalname).toLowerCase();
    const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(original) ? original : '.jpg';
    const randomHex = crypto.randomBytes(8).toString('hex');
    const timestamp = Date.now();
    cb(null, `${timestamp}-${randomHex}${ext}`);
  },
});

function avatarFileFilter(req, file, cb) {
  if (file.mimetype.toLowerCase() === 'application/octet-stream') {
    const guessed = MIME_BY_EXTENSION[path.extname(file.originalname).toLowerCase()];
    if (guessed) file.mimetype = guessed;
  }
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    return cb(
      AppError.mediaInvalid(
        'Format foto profil tidak didukung. Gunakan JPG, PNG, atau WEBP',
      ),
    );
  }
  cb(null, true);
}

// Multer instance untuk foto profil (1 file gambar, maksimal 5MB)
const uploadAvatar = multer({
  storage: avatarStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 1,
  },
  fileFilter: avatarFileFilter,
}).single('foto_profil');

// Multer instance untuk media laporan (maksimal 5 file, batas file tunggal 25MB)
const uploadReportMedia = multer({
  storage: reportStorage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB
    files: 5,
  },
  fileFilter,
}).array('media', 5);

module.exports = {
  uploadReportMedia,
  uploadAvatar,
  REPORTS_DIR,
  AVATARS_DIR,
};
