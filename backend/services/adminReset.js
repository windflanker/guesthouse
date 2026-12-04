import { User, Session } from '../models/User.js';
import { Setting, Audit } from '../models/Misc.js';
import { mac, hashPassword, randomHex } from './crypto.js';

/**
 * Lost-password recovery for the "admin" account.
 *
 * Set ADMIN_PASSWORD_RESET (10+ characters) in the server's environment and restart. The admin
 * password becomes that value, the account is unlocked, and a new password must be chosen at the
 * next sign-in. Each value is applied once only, so later restarts do not undo the new password.
 * Remove the variable afterwards. Only someone who controls the server's environment can do this.
 */
export async function applyAdminReset() {
  const password = process.env.ADMIN_PASSWORD_RESET || '';
  if (!password) return;
  if (password.length < 10) return console.error('ADMIN_PASSWORD_RESET ignored: it must be at least 10 characters.');

  const mark = mac('admin-reset', password);
  if ((await Setting.findById('admin_reset_applied'))?.value === mark) return; // this value was already used

  const salt = randomHex(16);
  const admin = await User.findOneAndUpdate(
    { username: 'admin' },
    { role: 'admin', salt, pwHash: await hashPassword(password, salt), active: true, mustChange: true, failed: 0, lockedUntil: null, totpOn: false, totpSecret: '', totpPending: '', totpLastStep: 0 },
    { upsert: true, new: true },
  );
  await Session.deleteMany({ user: admin._id });
  await Setting.updateOne({ _id: 'admin_reset_applied' }, { value: mark }, { upsert: true });
  await Audit.create({ username: 'system', action: 'admin.password_reset', detail: 'via ADMIN_PASSWORD_RESET' });
  console.log('The admin password was reset from ADMIN_PASSWORD_RESET. Sign in as "admin", then remove that variable.');
}
