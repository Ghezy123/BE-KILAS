const { DOWNLOAD_URL } = require('../config/mobileApp');

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

function truncate(text, max) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Gambar untuk pratinjau tautan. Video Cloudinary: bingkai pertamanya (.jpg). */
function previewImage(report) {
  const image = report.media.find((m) => m.type === 'image');
  if (image) return image.url;
  const video = report.media[0]?.url;
  return video?.startsWith('https://res.cloudinary.com/') ? video.replace(/\.\w+$/, '.jpg') : null;
}

function layout({ title, head = '', body }) {
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
${head}
<style>
*{box-sizing:border-box}
body{margin:0;background:#f1f5f9;color:#0f172a;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:20px 16px 32px}
.brand{font-weight:800;letter-spacing:.08em;color:#1d4ed8;margin:0 0 14px}
.card{background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0}
.card img,.card video{display:block;width:100%;max-height:60vh;object-fit:contain;background:#0f172a}
.content{padding:18px}
.badge{display:inline-block;background:#dbeafe;color:#1e40af;border-radius:999px;padding:3px 12px;font-size:13px;font-weight:600}
h1{font-size:22px;line-height:1.3;margin:12px 0 6px;overflow-wrap:anywhere}
.meta{color:#475569;font-size:14px;margin:0}
.desc{white-space:pre-line;overflow-wrap:anywhere;margin:14px 0 0}
.btn{display:block;text-align:center;text-decoration:none;font-weight:700;border-radius:12px;padding:14px;margin-top:12px;border:1px solid #1d4ed8;color:#1d4ed8;background:#fff}
.primary{background:#1d4ed8;color:#fff}
@media (prefers-color-scheme:dark){
body{background:#0b1120;color:#e2e8f0}.brand{color:#93c5fd}.card{background:#1e293b;border-color:#334155}
.meta{color:#94a3b8}.badge{background:#1e3a8a;color:#dbeafe}.btn{background:transparent;color:#93c5fd;border-color:#3b82f6}.primary{background:#2563eb;color:#fff}}
</style>
</head>
<body><main><p class="brand">KILAS</p>${body}</main></body>
</html>`;
}

/** Halaman publik satu laporan; `report` berbentuk hasil toReportResponse. */
function renderReportPage(report, pageUrl) {
  const location = report.location_name || 'Kampus UNAND';
  const image = previewImage(report);
  const summary = truncate(`${location} — ${report.description}`, 180);
  const first = report.media[0];

  let mediaHtml = '';
  if (first?.type === 'video') {
    mediaHtml = `<video src="${escapeHtml(first.url)}" controls playsinline preload="metadata"></video>`;
  } else if (first) {
    mediaHtml = `<img src="${escapeHtml(first.url)}" alt="Foto laporan">`;
  }

  return layout({
    title: `${report.title} | KILAS`,
    head: [
      ['og:type', 'article'],
      ['og:site_name', 'KILAS'],
      ['og:title', report.title],
      ['og:description', summary],
      ['og:url', pageUrl],
      ...(image ? [['og:image', image]] : []),
    ]
      .map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`)
      .join('\n'),
    body: `<article class="card">${mediaHtml}
<div class="content"><span class="badge">${escapeHtml(report.badge_label)}</span>
<h1>${escapeHtml(report.title)}</h1>
<p class="meta">${escapeHtml(location)}</p>
<p class="desc">${escapeHtml(report.description)}</p></div></article>
<a class="btn primary" href="kilas://p/${encodeURIComponent(report.id)}">Buka di aplikasi KILAS</a>
<a class="btn" href="${escapeHtml(DOWNLOAD_URL)}">Belum punya? Unduh KILAS untuk Android</a>`,
  });
}

function renderNotFoundPage() {
  return layout({
    title: 'Laporan tidak ditemukan | KILAS',
    body: `<article class="card"><div class="content"><h1>Laporan tidak ditemukan</h1>
<p class="meta">Laporan ini mungkin sudah dihapus oleh pembuatnya, atau tautannya tidak lengkap.</p></div></article>
<a class="btn" href="${escapeHtml(DOWNLOAD_URL)}">Unduh KILAS untuk Android</a>`,
  });
}

module.exports = { renderReportPage, renderNotFoundPage };
