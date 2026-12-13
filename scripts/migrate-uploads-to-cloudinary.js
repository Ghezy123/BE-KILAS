/**
 * Pindahkan media laporan lama dari uploads/reports/ ke Cloudinary lalu perbarui DB.
 *
 *   node scripts/migrate-uploads-to-cloudinary.js          (hanya menampilkan)
 *   node scripts/migrate-uploads-to-cloudinary.js --apply  (menjalankan)
 *
 * Memakai DATABASE_URL & CLOUDINARY_URL dari environment / .env.
 * Aman diulang: media yang sudah berupa URL https dilewati. File asli tidak dihapus.
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const env = require('../src/config/env');
const prisma = require('../src/lib/prisma');
const { REPORTS_DIR } = require('../src/middlewares/upload');
const { storeReportMedia } = require('../src/services/storage.service');

async function main() {
  const apply = process.argv.includes('--apply');
  if (!env.CLOUDINARY_URL) throw new Error('CLOUDINARY_URL belum diisi.');
  console.log(`Database: ${new URL(env.DATABASE_URL).hostname}`);

  const media = await prisma.reportMedia.findMany({ where: { mediaUrl: { startsWith: 'reports/' } } });
  console.log(`${media.length} media masih memakai file lokal.`);

  for (const item of media) {
    const filename = path.basename(item.mediaUrl);
    const source = path.join(REPORTS_DIR, filename);
    if (!fs.existsSync(source)) {
      console.log(`- LEWATI ${filename}: file tidak ada di laptop ini`);
      continue;
    }
    if (!apply) {
      console.log(`- AKAN DIPINDAH ${filename}`);
      continue;
    }
    // storeReportMedia menghapus file sumber, jadi simpan salinannya lalu kembalikan.
    const backup = path.join(os.tmpdir(), filename);
    fs.copyFileSync(source, backup);
    try {
      const [mediaUrl] = await storeReportMedia([
        { filename, mimetype: item.mediaType === 'video' ? 'video/mp4' : 'image/jpeg' },
      ]);
      await prisma.reportMedia.update({ where: { id: item.id }, data: { mediaUrl } });
      console.log(`- OK ${mediaUrl}`);
    } finally {
      fs.copyFileSync(backup, source);
      fs.unlinkSync(backup);
    }
  }
}

main()
  .catch((err) => {
    console.error('Gagal:', err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
