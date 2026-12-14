const prisma = require('../lib/prisma');
const AppError = require('../utils/AppError');
const { isInsideCampus } = require('../utils/campusBoundary');
const { toReportResponse } = require('../utils/reportMapper');
const { escapeLike } = require('../utils/searchTerm');
const { sendPushToUser } = require('./push.service');
const { storeReportMedia, removeReportMedia, discardUploads } = require('./storage.service');

function isMilestone(count) {
  return count === 25 || count === 50 || (count >= 100 && count % 100 === 0);
}

function buildMilestoneMessage(reportTitle, count) {
  return {
    title: `Laporanmu tembus ${count} upvote!`,
    body: `Laporan "${reportTitle}" sudah dapat ${count} upvote dari warga kampus. Yuk, cek laporannya!`,
  };
}

function validateMediaFiles(files) {
  if (!files || files.length === 0) {
    throw AppError.mediaInvalid('Lampirkan minimal satu foto atau video sebagai bukti laporan');
  }
  if (files.length > 5) {
    throw AppError.mediaInvalid('Maksimal 5 media per laporan');
  }

  const videoCount = files.filter((f) => f.mimetype.toLowerCase().startsWith('video/')).length;
  if (videoCount > 1) {
    throw AppError.mediaInvalid('Hanya boleh maksimal 1 video per laporan');
  }

  for (const file of files) {
    const isVideo = file.mimetype.toLowerCase().startsWith('video/');
    if (!isVideo && file.size > 5 * 1024 * 1024) {
      throw AppError.mediaInvalid(`Ukuran foto "${file.originalname}" melebihi batas 5MB`);
    }
    if (isVideo && file.size > 25 * 1024 * 1024) {
      throw AppError.mediaInvalid(`Ukuran video "${file.originalname}" melebihi batas 25MB`);
    }
  }
}

async function createReport(userId, data, files = []) {

  const inside = isInsideCampus(data.latitude, data.longitude);
  if (!inside) {

    await discardUploads(files);
    throw AppError.outsideCampus('Lokasi laporan berada di luar batas wilayah kampus UNAND');
  }

  try {
    validateMediaFiles(files);
  } catch (err) {
    await discardUploads(files);
    throw err;
  }

  const mediaUrls = await storeReportMedia(files);

  const created = await prisma.$transaction(async (tx) => {
    const report = await tx.report.create({
      data: {
        userId,
        category: data.category,
        title: data.title,
        description: data.description,
        latitude: data.latitude,
        longitude: data.longitude,
        locationName: data.location_name || null,
      },
    });

    const mediaRecords = files.map((file, idx) => ({
      reportId: report.id,
      mediaUrl: mediaUrls[idx],
      mediaType: file.mimetype.toLowerCase().startsWith('video/') ? 'video' : 'image',
      sortOrder: idx,
    }));

    await tx.reportMedia.createMany({
      data: mediaRecords,
    });

    await tx.activityLog.create({
      data: {
        userId,
        actionType: 'buat_laporan',
        reportId: report.id,
        reportTitle: report.title,
      },
    });

    return tx.report.findUnique({
      where: { id: report.id },
      include: {
        user: true,
        media: true,
        upvotes: { where: { userId } },
        bookmarks: { where: { userId } },
      },
    });
  }).catch(async (err) => {

    await Promise.all(mediaUrls.map(removeReportMedia));
    throw err;
  });

  return toReportResponse(created, userId);
}

async function updateReport(userId, reportId, data) {
  const existing = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true, userId: true, createdAt: true },
  });

  if (!existing) {
    throw AppError.notFound('Laporan tidak ditemukan');
  }

  if (existing.userId !== userId) {
    throw AppError.forbidden('Kamu hanya bisa mengubah laporan milikmu sendiri');
  }

  const diffHours = (Date.now() - new Date(existing.createdAt).getTime()) / (1000 * 60 * 60);
  if (diffHours > 24) {
    throw AppError.editWindowExpired(
      'Batas waktu edit (24 jam) untuk laporan ini telah berakhir',
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const reportData = { editedAt: new Date() };
    if (data.title !== undefined) reportData.title = data.title;
    if (data.description !== undefined) reportData.description = data.description;
    if (data.category !== undefined) reportData.category = data.category;

    const res = await tx.report.update({
      where: { id: reportId },
      data: reportData,
      include: {
        user: true,
        media: true,
        upvotes: { where: { userId } },
        bookmarks: { where: { userId } },
      },
    });

    await tx.activityLog.create({
      data: {
        userId,
        actionType: 'ubah_laporan',
        reportId: res.id,
        reportTitle: res.title,
      },
    });

    return res;
  });

  return toReportResponse(updated, userId);
}

async function deleteReport(userId, reportId) {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    include: { media: true },
  });

  if (!report) {
    throw AppError.notFound('Laporan tidak ditemukan');
  }

  if (report.userId !== userId) {
    throw AppError.forbidden('Kamu hanya bisa menghapus laporan milikmu sendiri');
  }

  await prisma.$transaction(async (tx) => {

    await tx.activityLog.create({
      data: {
        userId,
        actionType: 'hapus_laporan',
        reportId: null,
        reportTitle: report.title,
      },
    });

    await tx.report.delete({
      where: { id: reportId },
    });
  });

  await Promise.all((report.media || []).map((m) => removeReportMedia(m.mediaUrl)));

  return { message: 'Laporan berhasil dihapus' };
}

async function getReportById(reportId, currentUserId = null) {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    include: {
      user: true,
      media: true,
      upvotes: currentUserId ? { where: { userId: currentUserId } } : false,
      bookmarks: currentUserId ? { where: { userId: currentUserId } } : false,
    },
  });

  if (!report) {
    throw AppError.notFound('Laporan tidak ditemukan');
  }

  return toReportResponse(report, currentUserId);
}

async function getReports(query, currentUserId = null) {
  const { category, q, sort = 'terbaru', page = 1, limit = 10, user_id, username, bookmarked, from, to } = query;

  const where = {};

  if (category) {
    where.category = category;
  }

  if (user_id) {
    where.userId = user_id;
  }

  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt.gte = from;
    if (to) where.createdAt.lte = to;
  }

  if (username) {
    where.user = { username };
  }

  if (bookmarked && currentUserId) {
    where.bookmarks = { some: { userId: currentUserId } };
  }

  if (q && q.trim()) {

    const term = escapeLike(q.trim());
    where.OR = [
      { title: { contains: term } },
      { description: { contains: term } },
      { locationName: { contains: term } },
    ];
  }

  const orderBy = sort === 'terpopuler'
    ? [{ upvoteCount: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }]
    : [{ createdAt: 'desc' }, { id: 'desc' }];

  const skip = (page - 1) * limit;

  const [reports, total] = await Promise.all([
    prisma.report.findMany({
      where,
      orderBy,
      skip,
      take: limit,
      include: {
        user: true,
        media: true,
        upvotes: currentUserId ? { where: { userId: currentUserId } } : false,
        bookmarks: currentUserId ? { where: { userId: currentUserId } } : false,
      },
    }),
    prisma.report.count({ where }),
  ]);

  const items = reports.map((r) => toReportResponse(r, currentUserId));
  const hasMore = skip + reports.length < total;

  return { items, page, limit, total, has_more: hasMore };
}

async function getMapReports({ category } = {}) {
  const rows = await prisma.report.findMany({
    where: category ? { category } : {},
    select: { id: true, title: true, category: true, latitude: true, longitude: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
  }));
}

async function toggleUpvote(userId, reportId) {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true, userId: true, title: true, upvoteCount: true },
  });

  if (!report) {
    throw AppError.notFound('Laporan tidak ditemukan');
  }

  const existingVote = await prisma.upvote.findUnique({
    where: {
      userId_reportId: { userId, reportId },
    },
  });

  let isUpvoted = false;
  let newCount = report.upvoteCount;

  if (existingVote) {

    await prisma.$transaction([
      prisma.upvote.delete({
        where: { userId_reportId: { userId, reportId } },
      }),
      prisma.report.update({
        where: { id: reportId },
        data: {
          upvoteCount: {
            decrement: report.upvoteCount > 0 ? 1 : 0,
          },
        },
      }),
    ]);
    isUpvoted = false;
    newCount = Math.max(0, report.upvoteCount - 1);
  } else {

    const [, updatedReport] = await prisma.$transaction([
      prisma.upvote.create({
        data: { userId, reportId },
      }),
      prisma.report.update({
        where: { id: reportId },
        data: { upvoteCount: { increment: 1 } },
      }),
      prisma.activityLog.create({
        data: {
          userId,
          actionType: 'upvote_laporan',
          reportId: report.id,
          reportTitle: report.title,
        },
      }),
    ]);

    isUpvoted = true;
    newCount = updatedReport.upvoteCount;

    if (isMilestone(newCount) && report.userId !== userId) {
      await notifyUpvoteMilestone(report, newCount);
    }
  }

  return {
    is_upvoted: isUpvoted,
    upvote_count: newCount,
  };
}

async function notifyUpvoteMilestone(report, count) {
  const { title, body } = buildMilestoneMessage(report.title, count);
  try {
    await prisma.notification.create({
      data: {
        userId: report.userId,
        type: 'upvote_milestone',
        title,
        body,
        reportId: report.id,
        dedupeKey: `upvote_${report.id}_${count}`,
      },
    });
  } catch (err) {
    if (err.code !== 'P2002') {
      console.error('[Notification Error]', err);
    }
    return;
  }

  void sendPushToUser(report.userId, {
    title,
    body,
    data: { type: 'upvote_milestone', reportId: report.id },
  });
}

async function toggleBookmark(userId, reportId) {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true, title: true },
  });

  if (!report) {
    throw AppError.notFound('Laporan tidak ditemukan');
  }

  const existing = await prisma.bookmark.findUnique({
    where: {
      userId_reportId: { userId, reportId },
    },
  });

  let isBookmarked = false;
  if (existing) {
    await prisma.bookmark.delete({
      where: { userId_reportId: { userId, reportId } },
    });
    isBookmarked = false;
  } else {
    await prisma.$transaction([
      prisma.bookmark.create({
        data: { userId, reportId },
      }),
      prisma.activityLog.create({
        data: {
          userId,
          actionType: 'bookmark_laporan',
          reportId: report.id,
          reportTitle: report.title,
        },
      }),
    ]);
    isBookmarked = true;
  }

  return { is_bookmarked: isBookmarked };
}

async function getUserBookmarks(userId, page = 1, limit = 20) {
  const skip = (page - 1) * limit;

  const [bookmarks, total] = await Promise.all([
    prisma.bookmark.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      include: {
        report: {
          include: {
            user: true,
            media: true,
            upvotes: { where: { userId } },
            bookmarks: { where: { userId } },
          },
        },
      },
    }),
    prisma.bookmark.count({ where: { userId } }),
  ]);

  const items = bookmarks
    .filter((b) => b.report != null)
    .map((b) => toReportResponse(b.report, userId));

  const hasMore = skip + bookmarks.length < total;

  return { items, page, limit, total, has_more: hasMore };
}

module.exports = {
  isMilestone,
  buildMilestoneMessage,
  createReport,
  updateReport,
  deleteReport,
  getReportById,
  getReports,
  getMapReports,
  toggleUpvote,
  toggleBookmark,
  getUserBookmarks,
};
