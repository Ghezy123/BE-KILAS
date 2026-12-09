-- AlterTable: tambah action_type upvote_laporan & bookmark_laporan untuk FR-C5
ALTER TABLE `activity_logs`
  MODIFY `action_type` ENUM(
    'buat_laporan',
    'ubah_laporan',
    'hapus_laporan',
    'upvote_laporan',
    'bookmark_laporan'
  ) NOT NULL;
