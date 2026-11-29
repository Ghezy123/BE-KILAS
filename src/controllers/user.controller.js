const prisma = require('../lib/prisma');
const { ok } = require('../utils/apiResponse');
const { toPublicUrl } = require('../utils/publicUrl');
const { toReportResponse } = require('../utils/reportMapper');

/**
 * GET /api/users/search?q=
 * Mencari pengguna berdasarkan username, nama, atau jurusan (maks. 20 hasil).
 * Jika query kosong, mengembalikan list kosong (awal pencarian kosong).
 */
async function searchUsers(req, res, next) {
  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const cleanQuery = rawQuery.startsWith('@') ? rawQuery.substring(1).trim() : rawQuery;

    // Jika belum mengetik atau query kosong, kembalikan array kosong
    if (!cleanQuery) {
      return ok(res, []);
    }

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { username: { contains: cleanQuery } },
          { nama: { contains: cleanQuery } },
          { jurusan: { contains: cleanQuery } },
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
    const mapped = users.map((u) => {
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

    return ok(res, mapped);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/users/:username
 * Mengembalikan profil publik pengguna berdasarkan username (untuk QR Profile & Profil Publik).
 */
async function getUserByUsername(req, res, next) {
  try {
    const rawUsername = (req.params.username || '').trim();
    const cleanUsername = (rawUsername.startsWith('@') ? rawUsername.substring(1).trim() : rawUsername).toLowerCase();

    if (!cleanUsername) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Username tidak valid' },
      });
    }

    const user = await prisma.user.findUnique({
      where: { username: cleanUsername },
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

    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Pengguna tidak ditemukan' },
      });
    }

    const totals = await prisma.report.aggregate({
      where: { userId: user.id },
      _count: { _all: true },
      _sum: { upvoteCount: true },
    });
    const reportCount = totals._count._all;
    const totalUpvotes = totals._sum.upvoteCount || 0;

    return ok(res, {
      user_id: user.id,
      username: user.username.replace(/^@/, ''),
      nama: user.nama,
      bio: user.bio,
      foto_profil: toPublicUrl(user.fotoProfil),
      fakultas: user.fakultas,
      jurusan: user.jurusan,
      report_count: reportCount,
      total_upvotes: totalUpvotes,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/users/me/activities
 * Mengambil riwayat aktivitas pribadi user saat ini (FR-24 & FR-C6).
 */
async function getMyActivities(req, res, next) {
  try {
    const activities = await prisma.activityLog.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const actionMap = {
      buat_laporan: { type: 'buatLaporan', title: 'Menerbitkan Laporan' },
      ubah_laporan: { type: 'ubahLaporan', title: 'Memperbarui Laporan' },
      hapus_laporan: { type: 'hapusLaporan', title: 'Menghapus Laporan' },
    };

    const mapped = activities.map((a) => {
      const meta = actionMap[a.actionType] || {
        type: 'buatLaporan',
        title: 'Aktivitas Laporan',
      };
      return {
        id: a.id,
        action_type: meta.type,
        title: meta.title,
        description: a.reportTitle || '',
        timestamp: a.createdAt.toISOString(),
        report_id: a.reportId,
      };
    });

    return ok(res, mapped);
  } catch (error) {
    next(error);
  }
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

function toWibParts(date) {
  const wib = new Date(new Date(date).getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth(); // 0..11
  const day = wib.getUTCDate(); // 1..31
  const weekday = (wib.getUTCDay() + 6) % 7; // 0 = Senin .. 6 = Minggu
  const dateKey = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, weekday, dateKey };
}

/**
 * GET /api/users/me/stats?period=minggu|bulan|semua
 * Mengembalikan statistik kontribusi pribadi pengguna yang sedang login (FR-17 & FR-B6),
 * sekaligus daftar laporan terbitan milik pengguna tersebut yang konsisten dengan Profil Publik.
 */
async function getMyStats(req, res, next) {
  try {
    const rawPeriod = typeof req.query.period === 'string' ? req.query.period.trim().toLowerCase() : 'semua';
    const period = ['minggu', 'bulan', 'semua'].includes(rawPeriod) ? rawPeriod : 'semua';

    const now = new Date();
    const nowParts = toWibParts(now);
    const todayStartUtcMs = Date.UTC(nowParts.year, nowParts.month, nowParts.day) - WIB_OFFSET_MS;
    const weekStartUtc = new Date(todayStartUtcMs - nowParts.weekday * 86400000);
    const weekEndUtc = new Date(weekStartUtc.getTime() + 7 * 86400000);
    const monthStartUtc = new Date(Date.UTC(nowParts.year, nowParts.month, 1) - WIB_OFFSET_MS);
    const monthEndUtc = new Date(Date.UTC(nowParts.year, nowParts.month + 1, 1) - WIB_OFFSET_MS);

    const allMyReports = await prisma.report.findMany({
      where: { userId: req.userId },
      include: {
        user: {
          select: { id: true, nama: true, username: true, fotoProfil: true },
        },
        media: {
          orderBy: { sortOrder: 'asc' },
        },
        upvotes: {
          select: { userId: true, createdAt: true },
        },
        bookmarks: {
          where: { userId: req.userId },
          select: { userId: true },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    // Total keseluruhan (100% identik dengan report_count & total_upvotes di Profil Publik)
    const allTimeReports = allMyReports.length;
    const allTimeUpvotes = allMyReports.reduce((sum, r) => sum + (r.upvoteCount || 0), 0);
    const reportsThisMonth = allMyReports.filter(
      (r) => r.createdAt >= monthStartUtc && r.createdAt < monthEndUtc
    ).length;

    // Filter laporan berdasarkan periode yang dipilih
    const filteredReports = allMyReports.filter((r) => {
      if (period === 'minggu') return r.createdAt >= weekStartUtc && r.createdAt < weekEndUtc;
      if (period === 'bulan') return r.createdAt >= monthStartUtc && r.createdAt < monthEndUtc;
      return true;
    });

    // Kumpulkan event upvote berdasarkan waktu upvote diterima (upvotes.created_at)
    // dengan fallback ke createdAt laporan apabila ada selisih dari data seed.
    const dailyUpvotes = new Map();
    const addDailyUpvote = (date, count = 1) => {
      if (count <= 0) return;
      const { dateKey } = toWibParts(date);
      dailyUpvotes.set(dateKey, (dailyUpvotes.get(dateKey) || 0) + count);
    };

    for (const r of allMyReports) {
      const upvoteRows = Array.isArray(r.upvotes) ? r.upvotes : [];
      for (const u of upvoteRows) {
        addDailyUpvote(u.createdAt, 1);
      }
      const remainder = (r.upvoteCount || 0) - upvoteRows.length;
      if (remainder > 0) {
        addDailyUpvote(r.createdAt, remainder);
      }
    }

    // Susun seri grafik tren sesuai periode
    let trendUnit = 'Bulan';
    let trendLabels = [];
    let trendValues = [];

    if (period === 'minggu') {
      trendUnit = 'Hari';
      trendLabels = [...DAY_LABELS];
      trendValues = Array(7).fill(0);
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStartUtc.getTime() + i * 86400000 + 3600000);
        const { dateKey } = toWibParts(d);
        trendValues[i] = dailyUpvotes.get(dateKey) || 0;
      }
    } else if (period === 'bulan') {
      trendUnit = 'Tanggal';
      const daysInMonth = new Date(Date.UTC(nowParts.year, nowParts.month + 1, 0)).getUTCDate();
      trendLabels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
      trendValues = Array(daysInMonth).fill(0);
      const ymPrefix = `${String(nowParts.year).padStart(4, '0')}-${String(nowParts.month + 1).padStart(2, '0')}-`;
      for (let day = 1; day <= daysInMonth; day++) {
        const key = `${ymPrefix}${String(day).padStart(2, '0')}`;
        trendValues[day - 1] = dailyUpvotes.get(key) || 0;
      }
    } else {
      trendUnit = 'Bulan';
      let minYear = nowParts.year;
      let minMonth = nowParts.month;
      for (const r of allMyReports) {
        const p = toWibParts(r.createdAt);
        if (p.year < minYear || (p.year === minYear && p.month < minMonth)) {
          minYear = p.year;
          minMonth = p.month;
        }
      }
      for (const dateKey of dailyUpvotes.keys()) {
        const [yStr, mStr] = dateKey.split('-');
        const y = Number(yStr);
        const m = Number(mStr) - 1;
        if (y < minYear || (y === minYear && m < minMonth)) {
          minYear = y;
          minMonth = m;
        }
      }
      let monthCount = (nowParts.year - minYear) * 12 + (nowParts.month - minMonth) + 1;
      if (monthCount > 12) monthCount = 12;
      if (monthCount < 2) monthCount = 2;

      const startDate = new Date(Date.UTC(nowParts.year, nowParts.month - (monthCount - 1), 1));
      const startYear = startDate.getUTCFullYear();
      const startMonth = startDate.getUTCMonth();

      trendLabels = [];
      trendValues = Array(monthCount).fill(0);
      for (let i = 0; i < monthCount; i++) {
        const d = new Date(Date.UTC(startYear, startMonth + i, 1));
        trendLabels.push(MONTH_LABELS[d.getUTCMonth()]);
      }
      for (const [dateKey, count] of dailyUpvotes.entries()) {
        const [yStr, mStr] = dateKey.split('-');
        const y = Number(yStr);
        const m = Number(mStr) - 1;
        const idx = (y - startYear) * 12 + (m - startMonth);
        if (idx >= 0 && idx < monthCount) {
          trendValues[idx] += count;
        }
      }
    }

    const reportsUpvotesSum = filteredReports.reduce((sum, r) => sum + (r.upvoteCount || 0), 0);
    const trendUpvotesSum = trendValues.reduce((sum, v) => sum + v, 0);
    const totalUpvotesReceived = period === 'semua'
      ? allTimeUpvotes
      : Math.max(reportsUpvotesSum, trendUpvotesSum);

    const conditionCount = filteredReports.filter((r) => r.category === 'kondisi_kampus').length;
    const infoCount = filteredReports.filter((r) => r.category === 'informasi_penting').length;

    let topReport = null;
    if (filteredReports.length > 0) {
      const sorted = filteredReports.slice().sort((a, b) => {
        const diff = (b.upvoteCount || 0) - (a.upvoteCount || 0);
        if (diff !== 0) return diff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      topReport = toReportResponse(sorted[0], req.userId);
    }

    const mappedReports = allMyReports.map((r) => toReportResponse(r, req.userId));

    return ok(res, {
      period,
      all_time_reports: allTimeReports,
      all_time_upvotes: allTimeUpvotes,
      total_reports: filteredReports.length,
      reports_this_month: reportsThisMonth,
      total_upvotes_received: totalUpvotesReceived,
      by_category: {
        kondisi_kampus: conditionCount,
        informasi_penting: infoCount,
      },
      trend: {
        unit: trendUnit,
        labels: trendLabels,
        values: trendValues,
      },
      top_report: topReport,
      reports: mappedReports,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  searchUsers,
  getUserByUsername,
  getMyActivities,
  getMyStats,
};

