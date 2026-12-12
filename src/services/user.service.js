const prisma = require('../lib/prisma');
const { toPublicUrl } = require('../utils/publicUrl');
const { escapeLike } = require('../utils/searchTerm');

/** Username tanpa spasi tepi dan tanpa awalan "@". */
function stripAt(raw) {
  const value = raw.trim();
  return value.startsWith('@') ? value.substring(1).trim() : value;
}

/**
 * FR-B4: mencari pengguna berdasarkan username, nama, atau jurusan (maks. 20).
 * Kata kunci kosong menghasilkan daftar kosong.
 */
async function searchUsers(rawQuery) {
  const cleanQuery = typeof rawQuery === 'string' ? stripAt(rawQuery) : '';

  // Jika belum mengetik atau query kosong, kembalikan array kosong
  if (!cleanQuery) {
    return [];
  }

  // FR-B4: "_" dan "%" dicari sebagai karakter biasa, bukan wildcard LIKE.
  const term = escapeLike(cleanQuery);
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { username: { contains: term } },
        { nama: { contains: term } },
        { jurusan: { contains: term } },
      ],
    },
    select: {
      id: true,
      username: true,
      nama: true,
      bio: true,
      fotoProfil: true,
      fakultas: true,
      jurusan: true,
    },
    take: 20,
    orderBy: {
      username: 'asc',
    },
  });

  const totals = users.length ? await prisma.report.groupBy({
    by: ['userId'],
    where: { userId: { in: users.map((u) => u.id) } },
    _count: { _all: true },
    _sum: { upvoteCount: true },
  }) : [];
  const totalsByUser = new Map(totals.map((row) => [row.userId, row]));
  return users.map((u) => {
    const totals = totalsByUser.get(u.id);
    const reportCount = totals?._count._all || 0;
    const totalUpvotes = totals?._sum.upvoteCount || 0;

    return {
      user_id: u.id,
      username: u.username.replace(/^@/, ''),
      nama: u.nama,
      bio: u.bio,
      foto_profil: toPublicUrl(u.fotoProfil),
      fakultas: u.fakultas,
      jurusan: u.jurusan,
      report_count: reportCount,
      total_upvotes: totalUpvotes,
    };
  });
}

/**
 * FR-B4 & FR-B5: profil publik berdasarkan username, atau `null` bila tidak ada.
 */
async function getPublicProfile(username) {
  const user = await prisma.user.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      nama: true,
      bio: true,
      fotoProfil: true,
      fakultas: true,
      jurusan: true,
    },
  });

  if (!user) return null;

  const totals = await prisma.report.aggregate({
    where: { userId: user.id },
    _count: { _all: true },
    _sum: { upvoteCount: true },
  });
  const reportCount = totals._count._all;
  const totalUpvotes = totals._sum.upvoteCount || 0;

  return {
    user_id: user.id,
    username: user.username.replace(/^@/, ''),
    nama: user.nama,
    bio: user.bio,
    foto_profil: toPublicUrl(user.fotoProfil),
    fakultas: user.fakultas,
    jurusan: user.jurusan,
    report_count: reportCount,
    total_upvotes: totalUpvotes,
  };
}

module.exports = { stripAt, searchUsers, getPublicProfile };
