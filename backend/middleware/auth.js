import rateLimit from 'express-rate-limit';
import { Session, TOTP_ROLES } from '../models/User.js';
import { Audit } from '../models/Misc.js';
import { mac } from '../services/crypto.js';
import { fail } from './errorHandler.js';

/** Looks up the signed-in user from the "Authorization: Bearer <token>" header. */
export async function sessionUser(req) {
  const token = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (token.length !== 64) return null;
  const tokenHash = mac('session', token);
  const session = await Session.findOne({ tokenHash, expiresAt: { $gt: new Date() } }).populate('user');
  if (!session?.user?.active) return null;
  return { user: session.user, tokenHash };
}

/** Every permission is decided here on the server; the pages only decide what to draw. */
export const requireRole = (...roles) => async (req, res, next) => {
  const s = (await sessionUser(req)) ?? fail(401, 'Please sign in.');
  if (!roles.includes(s.user.role)) fail(403, 'You do not have access to this.');
  if (s.user.mustChange) fail(403, 'Please change your password first.');
  if (TOTP_ROLES.includes(s.user.role) && !s.user.totpOn) fail(403, 'Please set up the authenticator app first.');
  req.user = s.user;
  next();
};

/**
 * Writes one line to the activity log, which admins can see and filter.
 * `extra` is the username (for sign-in events) or { location, ref } for booking events.
 */
export const audit = (req, action, detail = '', extra = {}) => {
  const x = typeof extra === 'string' ? { username: extra } : extra;
  return Audit.create({
    username: x.username ?? req.user?.username ?? '-', role: x.role ?? req.user?.role ?? '',
    action, detail: String(detail).slice(0, 300), location: x.location || '', ref: x.ref || '', ip: req.ip,
  });
};

/** Only these roles; used inside the desk for actions location managers may not take. */
export const onlyRoles = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) fail(403, 'Only the Allotment Officer or an admin can do this.');
  next();
};

/** Per-IP limit. `max` requests per `minutes`. */
export const limit = (max, minutes) => rateLimit({
  windowMs: minutes * 60000,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a few minutes and try again.' },
});
