import 'dotenv/config';

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  port: Number(process.env.PORT || 5000),
  // The visitor's address. Render sits behind Cloudflare, which puts the true address in this header and
  // overwrites any value a visitor sends. Empty = use X-Forwarded-For with TRUST_PROXY_HOPS instead.
  clientIpHeader: (process.env.CLIENT_IP_HEADER ?? 'cf-connecting-ip').trim().toLowerCase(),
  trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? 1),
  production: process.env.NODE_ENV === 'production',
  // MONGO_URI is the name in render.yaml; the other two are accepted in case it was typed differently.
  mongoUri: (process.env.MONGO_URI || process.env.MONGODB_URI || process.env.MONGO_URL || '').trim(),
  dataKey: process.env.DATA_KEY || '',
  // Sites allowed to call this API from a browser (the Cloudflare address of the website).
  frontendOrigins: list(process.env.FRONTEND_ORIGIN || 'http://localhost:5173'),
  bootstrapAdminPassword: process.env.BOOTSTRAP_ADMIN_PASSWORD || '',
  gmailUser: process.env.GMAIL_USER || '',
  gmailAppPassword: (process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, ''),
  resendApiKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  // Inbox that is told about every new request. Optional.
  officeMail: process.env.OFFICE_MAIL || '',
};

if (config.dataKey.length < 32) {
  console.error('DATA_KEY is missing or shorter than 32 characters. Set it in backend/.env (see .env.example).');
  process.exit(1);
}
if (config.production && !config.mongoUri) {
  console.error('MONGO_URI is required in production.');
  // Names only, never values: shows whether the setting is missing, empty or misnamed.
  const seen = Object.keys(process.env).filter((k) => /mongo|uri|url|db/i.test(k));
  console.error('MONGO_URI is ' + (process.env.MONGO_URI === undefined ? 'not set at all.' : 'set but empty.'));
  console.error('Similar setting names found: ' + (seen.join(', ') || 'none'));
  process.exit(1);
}

export const mailConfigured = () => !!((config.gmailUser && config.gmailAppPassword) || (config.resendApiKey && config.mailFrom));
