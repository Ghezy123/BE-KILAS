const { Router } = require('express');
const env = require('../config/env');
const { ANDROID_PACKAGE, ANDROID_SHA256_FINGERPRINTS } = require('../config/mobileApp');
const reportService = require('../services/report.service');
const { renderReportPage, renderNotFoundPage } = require('../utils/sharePage');

const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const PAGE_CSP =
  "default-src 'none'; img-src 'self' https:; media-src 'self' https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

router.get('/.well-known/assetlinks.json', (req, res) => {
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_PACKAGE,
        sha256_cert_fingerprints: ANDROID_SHA256_FINGERPRINTS,
      },
    },
  ]);
});

router.get('/p/:id', async (req, res, next) => {
  res.set('Content-Security-Policy', PAGE_CSP);
  try {
    if (!UUID_REGEX.test(req.params.id)) return res.status(404).send(renderNotFoundPage());
    const report = await reportService.getReportById(req.params.id);
    const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
    return res.send(renderReportPage(report, `${base}/p/${report.id}`));
  } catch (err) {
    if (err.status === 404) return res.status(404).send(renderNotFoundPage());
    return next(err);
  }
});

module.exports = router;
