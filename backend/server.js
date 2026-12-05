import express from 'express';
import { isIP } from 'node:net';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/env.js';
import { connectDb } from './config/db.js';
import { limit } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import routes from './routes/index.js';
import { applyAdminReset } from './services/adminReset.js';
import { seedRooms } from './services/rooms.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxyHops);
// req.ip is the visitor's address for rate limits, sign-in locks and the activity log (see config/env.js).
app.use((req, res, next) => {
  const given = config.clientIpHeader && String(req.get(config.clientIpHeader) || '').trim();
  if (given && isIP(given)) Object.defineProperty(req, 'ip', { value: given, configurable: true });
  next();
});

app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Only the guest rooms website may call this API from a browser.
app.use(cors({
  origin: (origin, done) => (!origin || config.frontendOrigins.includes(origin) ? done(null, true) : done(new Error('CORS'))),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['Content-Disposition'],
  maxAge: 600,
}));
app.use(limit(240, 1));
app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  if (req.method !== 'GET' && (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body))) req.body = {};
  next();
});

app.get('/', (req, res) => res.json({ service: "Officers' Guest House API" }));
app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

try {
  await connectDb();
} catch (err) {
  // Say what is wrong in plain words. The connection string itself is never printed.
  const text = `${err?.name || ''} ${err?.message || ''}`;
  const reason = /bad auth|authentication failed/i.test(text) ? 'The username or password inside MONGO_URI is wrong. Reset the database user password in Atlas and paste the new one into MONGO_URI.'
    : /ENOTFOUND|querySrv|EBADNAME/i.test(text) ? 'The cluster address inside MONGO_URI is wrong. Copy the connection string again from Atlas > Connect > Drivers.'
    : /ServerSelection|whitelist|timed out|ETIMEDOUT/i.test(text) ? 'Atlas did not accept the connection. In Atlas > Network Access, add 0.0.0.0/0 (Allow Access from Anywhere).'
    : /Invalid scheme|URI|unescaped|malformed/i.test(text) ? 'MONGO_URI is not a valid connection string. It must start with mongodb+srv:// , have no < > brackets, and any special characters in the password must be URL-encoded.'
    : 'See the error name below.';
  console.error(`STARTUP FAILED: could not connect to MongoDB. ${reason}`);
  console.error(`(error type: ${err?.name || 'unknown'}${err?.code ? `, code ${err.code}` : ''})`);
  process.exit(1);
}
await applyAdminReset();
await seedRooms();
app.listen(config.port, () => console.log(`Officers' Guest House API running on port ${config.port}`));
