import { Router } from 'express';
import { User, Session, Captcha, LoginFail, LoginTicket, TOTP_ROLES } from '../models/User.js';
import { config } from '../config/env.js';
import { sessionUser, audit, limit } from '../middleware/auth.js';
import { fail } from '../middleware/errorHandler.js';
import { mac, hashPassword, safeEqual, randomHex, randomCode, seal, unseal } from '../services/crypto.js';
import { newSecret, checkCode, setupDetails } from '../services/totp.js';
import { captchaSvg, CAPTCHA_ALPHABET } from '../services/captcha.js';

const router = Router();
const SESSION_HOURS = 8;

// Words and runs that password-guessing lists try first, and words anyone could guess for this site.
const GUESSABLE = ['password', 'passw0rd', 'pass@', 'admin', 'guest', 'room', 'welcome', 'qwerty', 'asdf', 'letmein',
  'india', 'army', 'bharat', 'jaihind', 'manager', 'allot', 'maratha', 'domi', 'iloveyou'];
const RUNS = ['0123456789', '9876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** Why a password may not be used, or null if it is fine. */
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 10 || pw.length > 128) return 'Password must be 10 to 128 characters long.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain both letters and numbers.';
  const low = pw.toLowerCase();
  const name = String(username).toLowerCase().replace(/^mgr\./, '');
  if (name.length >= 3 && low.includes(name)) return 'Password must not contain the username.';
  if (GUESSABLE.some((w) => low.includes(w))) return 'Password is too easy to guess. Avoid words like password, admin, guest, army, India or a place name.';
  if (/(.)\1\1\1/.test(low)) return 'Password is too easy to guess. Avoid the same character four times in a row.';
  for (const run of RUNS) for (let i = 0; i + 5 <= run.length; i++) if (low.includes(run.slice(i, i + 5))) return 'Password is too easy to guess. Avoid runs like 12345 or abcde.';
  return null;
}

export async function createUser(username, role, password) {
  const salt = randomHex(16);
  return User.create({ username, role, salt, pwHash: await hashPassword(password, salt) });
}

router.post('/captcha', limit(40, 10), async (req, res) => {
  const id = randomHex(16);
  const text = randomCode(5, CAPTCHA_ALPHABET);
  await Captcha.create({ _id: id, answerHash: mac('captcha', `${id}:${text}`), expiresAt: new Date(Date.now() + 300000) });
  res.json({ id, svg: captchaSvg(text) });
});

/** Each captcha can be tried exactly once. Used by staff sign-in and the public request form. */
export async function captchaOk(id, text) {
  if (typeof id !== 'string' || typeof text !== 'string') return false;
  const row = await Captcha.findByIdAndDelete(id);
  if (!row || row.expiresAt <= new Date()) return false;
  return safeEqual(row.answerHash, mac('captcha', `${id}:${text.trim().toUpperCase()}`));
}

/** Admins must use an authenticator app; others may. */
const needsTotp = (u) => TOTP_ROLES.includes(u.role) && !u.totpOn;

/**
 * Counts a wrong password or code. From one device: 5 block that device for 15 minutes, so someone who only
 * knows a username cannot lock its owner out. For the account: 30 within an hour, from any number of
 * addresses, block it everywhere for 15 minutes (guessing spread over many machines).
 */
async function recordFailure(req, u, here, what) {
  const now = Date.now();
  const key = `${u.username}|${req.ip}`;
  const n = (here?.n || 0) + 1;
  const lockDevice = n >= 5;
  await LoginFail.updateOne({ _id: key }, { n: lockDevice ? 0 : n, lockedUntil: lockDevice ? new Date(now + 900000) : null, expiresAt: new Date(now + 3600000) }, { upsert: true });
  u.failed = (u.lastFailedAt && now - u.lastFailedAt < 3600000 ? u.failed : 0) + 1;
  u.lastFailedAt = new Date(now);
  const lockAccount = u.failed >= 30;
  if (lockAccount) Object.assign(u, { failed: 0, lockedUntil: new Date(now + 900000) });
  await u.save();
  await audit(req, lockAccount ? 'login.locked_account' : lockDevice ? 'login.locked' : 'login.failed', what, u.username);
}

/** Whether this account is blocked on this device, or everywhere. */
async function lockState(req, u) {
  const here = await LoginFail.findById(`${u.username}|${req.ip}`);
  return { here, locked: here?.lockedUntil > Date.now() || u.lockedUntil > Date.now() };
}

async function startSession(req, res, u) {
  const token = randomHex(32);
  await LoginFail.deleteOne({ _id: `${u.username}|${req.ip}` });
  Object.assign(u, { failed: 0, lockedUntil: null, lastLoginAt: new Date() });
  await u.save();
  await Session.create({ tokenHash: mac('session', token), user: u._id, expiresAt: new Date(Date.now() + SESSION_HOURS * 3600000) });
  await audit(req, 'login.ok', u.totpOn ? 'with authenticator code' : '', { username: u.username, role: u.role });
  res.json({ token, username: u.username, role: u.role, mustChange: u.mustChange, needsTotp: needsTotp(u) });
}

router.post('/login', limit(10, 10), async (req, res) => {
  const b = req.body;
  if (!(await captchaOk(b.captchaId, b.captchaText))) fail(400, 'The code did not match. Please enter the new code.');
  const username = String(b.username ?? '').trim().toLowerCase().slice(0, 64);
  const password = String(b.password ?? '').slice(0, 128);
  const denied = () => fail(401, 'Invalid username or password. Accounts lock for 15 minutes after 5 wrong attempts.');

  // First run: create the initial admin from BOOTSTRAP_ADMIN_PASSWORD.
  if (config.bootstrapAdminPassword.length >= 10 && !(await User.exists({}))) {
    await createUser('admin', 'admin', config.bootstrapAdminPassword).catch(() => {});
  }

  const u = await User.findOne({ username });
  if (!u) {
    await hashPassword(password, '00'); // keep timing similar for unknown usernames
    await audit(req, 'login.failed', 'unknown username', username);
    return denied();
  }
  const { here, locked } = await lockState(req, u);
  const good = safeEqual(await hashPassword(password, u.salt), u.pwHash);
  if (locked || !u.active || !good || (b.portal === 'admin' && u.role !== 'admin')) {
    if (!good && !locked) await recordFailure(req, u, here, 'wrong password');
    else if (good && locked) await audit(req, 'login.blocked', 'right password while locked', username);
    return denied();
  }
  if (!u.totpOn) return startSession(req, res, u);

  // Second step: the code from the authenticator app.
  const ticket = randomHex(32);
  await LoginTicket.create({ _id: mac('ticket', ticket), user: u._id, expiresAt: new Date(Date.now() + 300000) });
  res.json({ step: 'code', ticket });
});

router.post('/login/code', limit(10, 10), async (req, res) => {
  const again = () => fail(401, 'The sign-in has expired. Please enter your password again.');
  const t = (await LoginTicket.findById(mac('ticket', String(req.body.ticket ?? '').slice(0, 64)))) ?? again();
  if (t.expiresAt <= new Date()) again();
  const u = await User.findById(t.user);
  if (!u?.active || !u.totpOn) again();
  const { here, locked } = await lockState(req, u);
  if (locked) {
    await LoginTicket.deleteOne({ _id: t._id });
    fail(401, 'Invalid username or password. Accounts lock for 15 minutes after 5 wrong attempts.');
  }
  const step = checkCode(unseal(u.totpSecret), req.body.code, u.totpLastStep);
  if (step === null) {
    t.tries += 1;
    await (t.tries >= 5 ? LoginTicket.deleteOne({ _id: t._id }) : t.save());
    await recordFailure(req, u, here, 'wrong authenticator code');
    fail(401, t.tries >= 5 ? 'Too many wrong codes. Please enter your password again.' : 'The code is not correct. Type the 6-digit code now showing in your authenticator app.');
  }
  await LoginTicket.deleteOne({ _id: t._id });
  u.totpLastStep = step;
  await startSession(req, res, u);
});

router.get('/me', async (req, res) => {
  const s = await sessionUser(req);
  res.json(s ? { username: s.user.username, role: s.user.role, locations: s.user.locations, mustChange: s.user.mustChange, totpOn: s.user.totpOn, needsTotp: needsTotp(s.user) } : { username: null });
});

router.post('/logout', async (req, res) => {
  const s = await sessionUser(req);
  if (s) await Session.deleteOne({ tokenHash: s.tokenHash });
  res.json({ ok: true });
});

router.post('/password', limit(10, 10), async (req, res) => {
  const s = (await sessionUser(req)) ?? fail(401, 'Please sign in.');
  const { current, next } = req.body;
  if (!safeEqual(await hashPassword(String(current ?? ''), s.user.salt), s.user.pwHash)) fail(400, 'Current password is not correct.');
  const problem = passwordProblem(next, s.user.username);
  if (problem) fail(400, problem);
  if (next === current) fail(400, 'New password must be different from the current one.');
  s.user.salt = randomHex(16);
  s.user.pwHash = await hashPassword(next, s.user.salt);
  s.user.mustChange = false;
  await s.user.save();
  await Session.deleteMany({ user: s.user._id, tokenHash: { $ne: s.tokenHash } });
  await audit(req, 'password.changed', '', s.user.username);
  res.json({ ok: true });
});

/** Set-up of the authenticator app, step 1: a new secret, shown as a QR code. */
router.post('/totp/start', limit(10, 10), async (req, res) => {
  const s = (await sessionUser(req)) ?? fail(401, 'Please sign in.');
  if (s.user.mustChange) fail(403, 'Please change your password first.');
  if (s.user.totpOn) fail(409, 'The authenticator app is already set up. To move it to a new phone, ask another admin to reset it.');
  const secret = newSecret();
  s.user.totpPending = seal(secret);
  await s.user.save();
  res.json(await setupDetails(secret, s.user.username));
});

/** Step 2: the first code from the app proves it was added correctly. */
router.post('/totp/confirm', limit(10, 10), async (req, res) => {
  const s = (await sessionUser(req)) ?? fail(401, 'Please sign in.');
  if (s.user.totpOn) fail(409, 'The authenticator app is already set up.');
  if (!s.user.totpPending) fail(400, 'Please start the set-up again.');
  const step = checkCode(unseal(s.user.totpPending), req.body.code, 0) ?? fail(400, "The code is not correct. Type the 6-digit code now showing in the app for Officers' Guest House.");
  Object.assign(s.user, { totpOn: true, totpSecret: s.user.totpPending, totpPending: '', totpLastStep: step });
  await s.user.save();
  await Session.deleteMany({ user: s.user._id, tokenHash: { $ne: s.tokenHash } });
  await audit(req, 'login.totp_enabled', '', s.user.username);
  res.json({ ok: true });
});

export default router;
