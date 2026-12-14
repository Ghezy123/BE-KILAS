const { Router } = require('express');
const controller = require('../controllers/report.controller');
const validate = require('../middlewares/validate');
const { requireAuth, optionalAuth } = require('../middlewares/auth');
const { uploadReportMedia } = require('../middlewares/upload');
const schemas = require('../validators/report.validator');
const AppError = require('../utils/AppError');

const router = Router();

function rejectMediaUpload(req, res, next) {
  if (req.is('multipart/form-data')) {
    return next(
      AppError.mediaInvalid(
        'Media laporan tidak dapat diubah. Hapus laporan lalu buat ulang untuk mengganti media',
      ),
    );
  }
  next();
}

router.get('/', optionalAuth, validate({ query: schemas.getReportsQuery }), controller.getReports);

router.get('/map', validate({ query: schemas.mapQuery }), controller.getMapReports);

router.get('/bookmarks', requireAuth, controller.getUserBookmarks);

router.get('/:id', optionalAuth, controller.getReportById);

router.post(
  '/',
  requireAuth,
  uploadReportMedia,
  validate({ body: schemas.createReport }),
  controller.createReport,
);

router.put(
  '/:id',
  requireAuth,
  rejectMediaUpload,
  validate({ body: schemas.updateReport }),
  controller.updateReport,
);

router.delete('/:id', requireAuth, controller.deleteReport);

router.post('/:id/upvote', requireAuth, controller.toggleUpvote);

router.post('/:id/bookmark', requireAuth, controller.toggleBookmark);

module.exports = router;
