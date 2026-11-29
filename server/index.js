const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const { uploadsDir, isPostgres, initSchema } = require('./db');
const { seedDatabase } = require('./seed');
const { sweepAutomaticStatuses } = require('./utils/helpers');

const authRoutes = require('./routes/auth');
const labRoutes = require('./routes/labs');
const inventoryRoutes = require('./routes/inventory');
const requestRoutes = require('./routes/requests');
const returnRoutes = require('./routes/returns');
const reportRoutes = require('./routes/reports');
const notificationRoutes = require('./routes/notifications');
const auditRoutes = require('./routes/audit');

let bootPromise = null;
function ensureAppReady() {
  if (!bootPromise) {
    bootPromise = (async () => {
      await initSchema();
      await seedDatabase(false);
      await sweepAutomaticStatuses();
    })().catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  return bootPromise;
}

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(uploadsDir));

// Ensure database schema & initial 7 CHMSU labs are ready before handling any API request
app.use('/api', async (_req, _res, next) => {
  try {
    await ensureAppReady();
    next();
  } catch (err) {
    next(err);
  }
});

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    database: isPostgres ? 'neon-postgres' : 'sqlite',
    system: 'CHMSU Laboratory Inventory & Borrowing Management System',
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/labs', labRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/returns', returnRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api', auditRoutes);

// Serve built React frontend if available
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(
    express.static(clientDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(err.statusCode || 500).json({ error: err.message || 'Internal server error.' });
});

if (!process.env.VERCEL && require.main === module) {
  ensureAppReady()
    .then(() => {
      setInterval(() => {
        sweepAutomaticStatuses().catch((err) => console.error('Sweep error:', err));
      }, 60 * 1000);

      app.listen(PORT, '0.0.0.0', () => {
        console.log(`CHMSU Lab Inventory API (${isPostgres ? 'Neon Postgres' : 'SQLite'}) running on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to initialize CHMSU Lab Inventory server:', err);
      process.exit(1);
    });
}

module.exports = app;
