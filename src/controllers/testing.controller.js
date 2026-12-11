const { ok } = require('../utils/apiResponse');
const testNotificationService = require('../services/testNotification.service');

/** GET /api/testing/notifications — status menu testing & laporan milik pengguna. */
async function getNotificationTestStatus(req, res, next) {
  try {
    return ok(res, await testNotificationService.getTestingStatus(req.userId));
  } catch (err) {
    return next(err);
  }
}

/** POST /api/testing/notifications — kirim notifikasi uji ke akun sendiri. */
async function sendTestNotification(req, res, next) {
  try {
    const { type, report_id: reportId, milestone, delay_seconds: delaySeconds } = req.validated.body;
    const result = await testNotificationService.sendTestNotification(req.userId, {
      type,
      reportId,
      milestone,
      delaySeconds,
    });
    return ok(res, result, result.scheduled ? 202 : 200);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getNotificationTestStatus,
  sendTestNotification,
};
