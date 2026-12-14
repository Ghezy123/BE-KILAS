const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');

const { ok } = require('./utils/apiResponse');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.use(
  helmet({

    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use(
  '/uploads',
  express.static(path.join(__dirname, '..', 'uploads'), { index: false, maxAge: '7d' }),
);

app.get('/api/health', (req, res) => {
  ok(res, { status: 'ok', time: new Date().toISOString() });
});

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/reports', require('./routes/report.routes'));
app.use('/api/notifications', require('./routes/notification.routes'));
app.use('/api/testing', require('./routes/testing.routes'));

app.use(require('./routes/share.routes'));

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
