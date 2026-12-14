function ok(res, data = null, status = 200) {
  return res.status(status).json({ success: true, data });
}

function created(res, data = null) {
  return ok(res, data, 201);
}

function noContent(res) {
  return res.status(204).end();
}

function paginated(res, items, page, limit, hasMore) {
  return ok(res, { items, page, limit, has_more: hasMore });
}

module.exports = { ok, created, noContent, paginated };
