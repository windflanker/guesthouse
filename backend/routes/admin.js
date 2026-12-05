import { Router } from 'express';
import mongoose from 'mongoose';
import { Booking, RoomNight } from '../models/Booking.js';
import { Room } from '../models/Room.js';
import { User, Session, LoginFail } from '../models/User.js';
import { Audit, EmailLog } from '../models/Misc.js';
import { config, mailConfigured } from '../config/env.js';
import { audit } from '../middleware/auth.js';
import { fail } from '../middleware/errorHandler.js';
import { getSettings, putSettings } from '../services/settings.js';
import { hashPassword, randomHex, randomCode } from '../services/crypto.js';
import { locationNames } from '../services/rooms.js';
import { ist, isDate, addDays, nightsBetween, cleanText, cleanPhone } from '../services/util.js';
import { createUser, passwordProblem } from './auth.js';

const router = Router();
const validId = (id) => mongoose.isValidObjectId(id) || fail(404, 'Not found.');

// ---------- users ----------
router.get('/users', async (req, res) => {
  const users = await User.find().sort({ username: 1 });
  res.json({
    me: String(req.user._id),
    locations: await locationNames(),
    users: users.map((u) => ({ id: String(u._id), username: u.username, role: u.role, active: u.active, mustChange: u.mustChange, totpOn: u.totpOn, locations: u.locations, phone: u.phone || '', lastLoginAt: u.lastLoginAt, createdAt: u.createdAt })),
  });
});

const ROLES = ['admin', 'allotment', 'manager'];
/** Removes the sign-in blocks of one account on every device. */
const unlockDevices = (username) => LoginFail.deleteMany({ _id: { $regex: '^' + username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\|' } });

/** Username for the manager of a location. */
// First word only: "MARATHA Offrs' Mess" -> "mgr.maratha".
export const managerName = (location) => 'mgr.' + location.toLowerCase().match(/[a-z0-9]+/)[0];

/** A temporary password that meets the rules: 12 characters, letters and numbers. */
function tempPassword() {
  for (;;) {
    const pw = randomCode(12, 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    if (!passwordProblem(pw, 'x')) return pw;
  }
}

/**
 * Creates the standard accounts that are missing: the Allotment Officer ("allotment") and one
 * manager per location. Their temporary passwords are returned once, here, and must be changed at first sign-in.
 */
router.post('/users/standard', async (req, res) => {
  const wanted = [{ username: 'allotment', role: 'allotment', locations: [] },
    ...(await locationNames()).map((l) => ({ username: managerName(l), role: 'manager', locations: [l] }))];
  const created = [];
  for (const w of wanted) {
    if (await User.exists({ username: w.username })) continue;
    const password = tempPassword();
    const u = await createUser(w.username, w.role, password);
    u.locations = w.locations;
    await u.save();
    created.push({ ...w, password });
  }
  if (created.length) await audit(req, 'user.created', `standard accounts: ${created.map((c) => c.username).join(', ')}`);
  res.status(created.length ? 201 : 200).json({ created });
});

async function cleanLocations(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) fail(400, 'Choose the locations.');
  const known = await locationNames();
  if (list.some((l) => !known.includes(l))) fail(400, 'Unknown location.');
  return [...new Set(list)];
}

router.post('/users', async (req, res) => {
  const b = req.body;
  const username = String(b.username ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) fail(400, 'Username: 3 to 32 characters, using letters, numbers, dot, dash or underscore.');
  if (!ROLES.includes(b.role)) fail(400, 'Choose a role.');
  // No password given: the site makes one and shows it once.
  const password = String(b.password ?? '') || tempPassword();
  const problem = passwordProblem(password, username);
  if (problem) fail(400, problem);
  if (await User.exists({ username })) fail(409, 'This username is already taken.');
  const u = await createUser(username, b.role, password);
  if (b.role === 'manager') {
    u.locations = await cleanLocations(b.locations);
    if (!u.locations.length) {
      await User.deleteOne({ _id: u._id });
      fail(400, 'Tick at least one location for a location manager.');
    }
  }
  await u.save();
  await audit(req, 'user.created', `${username} (${b.role}${u.locations.length ? `: ${u.locations.join(', ')}` : ''})`);
  res.status(201).json({ ok: true, username, password: b.password ? undefined : password });
});

router.patch('/users/:id', async (req, res) => {
  const b = req.body;
  validId(req.params.id);
  const target = (await User.findById(req.params.id)) ?? fail(404, 'User not found.');
  const self = String(target._id) === String(req.user._id);
  if (typeof b.active === 'boolean') {
    if (self) fail(400, 'You cannot disable your own account.');
    Object.assign(target, { active: b.active, failed: 0, lockedUntil: null });
    await target.save();
    await unlockDevices(target.username);
    await Session.deleteMany({ user: target._id });
    await audit(req, b.active ? 'user.enabled' : 'user.disabled', target.username);
  }
  if (b.phone !== undefined) {
    const given = String(b.phone ?? '').trim();
    target.phone = given ? cleanPhone(given) ?? fail(400, 'Enter a 10-digit mobile number, or leave it empty.') : '';
    await target.save();
    await audit(req, 'user.phone', `${target.username}: ${target.phone || 'removed'}`);
  }
  if (b.locations !== undefined) {
    if (target.role !== 'manager') fail(400, 'Only location managers have locations.');
    const locs = await cleanLocations(b.locations);
    if (!locs.length) fail(400, 'A location manager needs at least one location.');
    target.locations = locs;
    await target.save();
    await audit(req, 'user.locations', `${target.username}: ${target.locations.join(', ') || 'all'}`);
  }
  if (b.resetTotp === true) {
    // Lost or new phone. Not for one's own account, so a stolen session cannot move it to another phone.
    if (self) fail(400, 'Another admin must reset your authenticator app. If you are the only admin, use ADMIN_PASSWORD_RESET on Render.');
    Object.assign(target, { totpOn: false, totpSecret: '', totpPending: '', totpLastStep: 0 });
    await target.save();
    await Session.deleteMany({ user: target._id });
    await audit(req, 'user.totp_reset', target.username);
  }
  let made;
  if (b.password !== undefined) {
    // true: the site makes the temporary password and returns it once.
    const password = b.password === true ? (made = tempPassword()) : String(b.password);
    const problem = passwordProblem(password, target.username);
    if (problem) fail(400, problem);
    target.salt = randomHex(16);
    Object.assign(target, { pwHash: await hashPassword(password, target.salt), mustChange: true, failed: 0, lockedUntil: null });
    await target.save();
    if (!self) await Session.deleteMany({ user: target._id });
    await unlockDevices(target.username);
    await audit(req, 'user.password_reset', target.username);
  }
  res.json({ ok: true, password: made });
});

/** Only a disabled account, never your own, and never the last admin. Bookings keep the name as text. */
router.delete('/users/:id', async (req, res) => {
  validId(req.params.id);
  const target = (await User.findById(req.params.id)) ?? fail(404, 'User not found.');
  if (String(target._id) === String(req.user._id)) fail(400, 'You cannot delete your own account.');
  if (target.active) fail(400, 'Disable the account first, then delete it.');
  if (target.role === 'admin' && !(await User.exists({ role: 'admin', _id: { $ne: target._id } }))) fail(400, 'The last admin account cannot be deleted.');
  await Session.deleteMany({ user: target._id });
  await unlockDevices(target.username);
  await User.deleteOne({ _id: target._id });
  await audit(req, 'user.deleted', `${target.username} (${target.role})`);
  res.json({ ok: true });
});

// ---------- rooms ----------
router.get('/rooms', async (req, res) => {
  const rooms = await Room.find().sort({ location: 1, order: 1 }).lean();
  res.json({
    locations: await locationNames(),
    rooms: rooms.map((r) => ({ id: String(r._id), code: r.code, name: r.name, location: r.location, order: r.order, vip: r.vip, active: r.active, note: r.note })),
  });
});

function roomFields(b, partial) {
  const out = {};
  if (!partial || b.name !== undefined) out.name = cleanText(b.name, 60) || fail(400, 'Room name is required.');
  if (!partial || b.location !== undefined) {
    out.location = cleanText(b.location, 40);
    if (!/^\p{L}[\p{L}\d .'-]{1,39}$/u.test(out.location)) fail(400, 'Location name: letters, 2 to 40 characters.');
  }
  if (!partial || b.code !== undefined) {
    out.code = cleanText(b.code, 12).toUpperCase();
    if (!/^[A-Z0-9-]{2,12}$/.test(out.code)) fail(400, 'Room code: 2 to 12 letters, numbers or dashes (like TWG-12).');
  }
  if (b.vip !== undefined) out.vip = b.vip === true;
  if (b.active !== undefined) out.active = b.active === true;
  if (b.note !== undefined) out.note = cleanText(b.note, 200);
  if (b.order !== undefined) {
    if (!Number.isInteger(b.order) || b.order < 0 || b.order > 9999) fail(400, 'Order must be a whole number.');
    out.order = b.order;
  }
  return out;
}

router.post('/rooms', async (req, res) => {
  const f = roomFields(req.body, false);
  if (await Room.exists({ code: f.code })) fail(409, 'Another room already has this code.');
  if (f.order === undefined) f.order = ((await Room.findOne({ location: f.location }).sort({ order: -1 }))?.order || 0) + 1;
  await Room.create(f);
  await audit(req, 'room.created', `${f.code} ${f.name} (${f.location})`);
  res.status(201).json({ ok: true });
});

router.patch('/rooms/:id', async (req, res) => {
  validId(req.params.id);
  const r = (await Room.findById(req.params.id)) ?? fail(404, 'Room not found.');
  const f = roomFields(req.body, true);
  if (f.code && f.code !== r.code && (await Room.exists({ code: f.code }))) fail(409, 'Another room already has this code.');
  if (f.location && f.location !== r.location && (await RoomNight.exists({ room: r._id, date: { $gte: ist().date } }))) {
    fail(409, 'This room has bookings from today on. Move or finish those first, then change its location.');
  }
  const changes = Object.entries(f).filter(([k, v]) => r[k] !== v).map(([k, v]) => `${k}=${v}`).join(' ');
  Object.assign(r, f);
  await r.save();
  if (changes) await audit(req, 'room.changed', `${r.code}: ${changes}`);
  res.json({ ok: true });
});

// ---------- settings ----------
router.get('/settings', async (req, res) => res.json(await getSettings()));

router.put('/settings', async (req, res) => {
  const b = req.body;
  const int = (v, lo, hi, label) => (Number.isInteger(v) && v >= lo && v <= hi ? v : fail(400, `${label} must be between ${lo} and ${hi}.`));
  const pairs = {
    max_nights: int(b.maxNights, 1, 60, 'Longest stay'),
    advance_days: int(b.advanceDays, 1, 365, 'Days ahead'),
    max_rooms: int(b.maxRooms, 1, 10, 'Rooms per request'),
    office_phone: cleanText(b.officePhone, 40),
    ...(b.msgConfirm !== undefined && { msg_confirm: cleanText(b.msgConfirm, 1000) || fail(400, 'The confirmation message is empty.') }),
    ...(b.msgRegret !== undefined && { msg_regret: cleanText(b.msgRegret, 1000) || fail(400, 'The regret message is empty.') }),
  };
  await putSettings(pairs);
  await audit(req, 'settings.changed', Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join(' '));
  res.json({ ok: true });
});

// ---------- reports ----------
function range(req) {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to) || from > to) fail(400, 'Choose a valid date range.');
  if (addDays(from, 800) < to) fail(400, 'Date range is too long.');
  return [from, to];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/**
 * Occupancy per location for each week (Monday to Sunday) or calendar month inside from..to.
 * Partial weeks and months at the edges count only their days inside the range.
 */
export function occupancyBy(kind, from, to, locations, perDay) {
  const buckets = [];
  for (let start = from; start <= to;) {
    let end;
    if (kind === 'month') end = addDays(addDays(start.slice(0, 8) + '01', 32).slice(0, 8) + '01', -1);
    else end = addDays(start, (7 - new Date(start + 'T00:00:00Z').getUTCDay()) % 7); // up to Sunday
    if (end > to) end = to;
    const days = nightsBetween(start, end) + 1;
    const label = kind === 'month' ? `${MONTHS[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}` : `${dayLabel(start)} – ${dayLabel(end)}`;
    buckets.push({
      label, from: start, to: end,
      locations: locations.map((l) => {
        const n = perDay.filter((x) => x.location === l.name && x.date >= start && x.date <= end).reduce((a, x) => a + x.n, 0);
        const capacity = l.rooms * days;
        return { name: l.name, nights: n, capacity, occupancy: capacity ? Math.round((n / capacity) * 100) : 0 };
      }),
    });
    start = addDays(end, 1);
  }
  return buckets;
}
{
  const t = occupancyBy('week', '2026-12-02', '2026-12-15', [{ name: 'A', rooms: 2 }], [{ date: '2026-12-07', location: 'A', n: 2 }]);
  console.assert(t.length === 3 && t[0].to === '2026-12-06' && t[1].from === '2026-12-07' && t[1].locations[0].occupancy === 14 && t[2].to === '2026-12-15', 'occupancyBy week');
  const mo = occupancyBy('month', '2026-12-20', '2027-02-03', [{ name: 'A', rooms: 1 }], []);
  console.assert(mo.map((x) => x.label).join() === 'Dec 2026,Jan 2027,Feb 2027' && mo[0].to === '2026-12-31' && mo[2].to === '2027-02-03', 'occupancyBy month');
}

router.get('/stats', async (req, res) => {
  const [from, to] = range(req);
  const days = nightsBetween(from, to) + 1;
  const [rooms, nights, byStatus, byPurpose, bySource] = await Promise.all([
    Room.aggregate([{ $match: { active: true } }, { $group: { _id: '$location', n: { $sum: 1 }, vip: { $sum: { $cond: ['$vip', 1, 0] } } } }]),
    RoomNight.aggregate([
      { $match: { date: { $gte: from, $lte: to } } },
      { $lookup: { from: 'rooms', localField: 'room', foreignField: '_id', as: 'r' } },
      { $unwind: '$r' },
      { $facet: {
        byLocation: [{ $group: { _id: '$r.location', n: { $sum: 1 } } }],
        byDay: [{ $group: { _id: '$date', n: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        byDayLocation: [{ $group: { _id: { date: '$date', location: '$r.location' }, n: { $sum: 1 } } }],
      } },
    ]),
    Booking.aggregate([{ $match: { checkin: { $gte: from, $lte: to } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: { checkin: { $gte: from, $lte: to }, status: { $nin: ['rejected', 'cancelled'] } } }, { $group: { _id: '$purpose', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    Booking.aggregate([{ $match: { checkin: { $gte: from, $lte: to } } }, { $group: { _id: '$source', n: { $sum: 1 } } }]),
  ]);
  const used = new Map(nights[0].byLocation.map((x) => [x._id, x.n]));
  const order = await locationNames();
  const totalRooms = rooms.reduce((a, r) => a + r.n, 0);
  const locations = order.map((name) => {
    const r = rooms.find((x) => x._id === name) || { n: 0, vip: 0 };
    const n = used.get(name) || 0;
    return { name, rooms: r.n, vip: r.vip, nights: n, capacity: r.n * days, occupancy: r.n ? Math.round((n / (r.n * days)) * 100) : 0 };
  });
  const status = Object.fromEntries(byStatus.map((x) => [x._id, x.n]));
  const sources = Object.fromEntries(bySource.map((x) => [x._id, x.n]));
  const nightsUsed = locations.reduce((a, l) => a + l.nights, 0);
  const perDay = nights[0].byDayLocation.map((x) => ({ date: x._id.date, location: x._id.location, n: x.n }));
  res.json({
    from, to, days,
    totals: {
      rooms: totalRooms, nights: nightsUsed, occupancy: totalRooms ? Math.round((nightsUsed / (totalRooms * days)) * 100) : 0,
      requests: Object.values(status).reduce((a, b) => a + b, 0), online: sources.online || 0, desk: sources.desk || 0,
      // Stays that went ahead: approved and later checked in or out.
      bookings: (status.approved || 0) + (status.checked_in || 0) + (status.checked_out || 0),
      pending: status.pending || 0, rejected: status.rejected || 0, cancelled: status.cancelled || 0,
    },
    locations,
    periods: { week: occupancyBy('week', from, to, locations, perDay), month: occupancyBy('month', from, to, locations, perDay) },
    byDay: nights[0].byDay.map((x) => ({ label: x._id, n: x.n, of: totalRooms })),
    byPurpose: byPurpose.map((x) => ({ label: x._id || 'Not given', n: x.n })),
  });
});

router.get('/export', async (req, res) => {
  const [from, to] = range(req);
  const found = await Booking.find({ checkin: { $lte: to }, checkout: { $gt: from } }).sort({ checkin: 1, ref: 1 }).lean();
  // Leading = + - @ would run as a formula when the file is opened in Excel, so those cells are prefixed.
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = ['Request no', 'Status', 'Location', 'Check-in', 'Check-out', 'Nights', 'Rooms', 'Rooms wanted', 'Persons', 'Rank', 'Name', 'Service no', 'Unit',
    'Mobile', 'Email', 'Reference', 'Guests (rank, name, photo ID)', 'Purpose', 'Guest note', 'Made via', 'Made by', 'Decided by', 'Reject reason', 'Cancel reason', 'Checked in by', 'Checked out by', 'Staff remarks', 'Requested on'];
  const lines = found.map((k) => [k.ref, k.status, k.location, k.checkin, k.checkout, nightsBetween(k.checkin, k.checkout), (k.roomLabels || []).join('; '), k.roomsWanted, k.persons,
    k.rank, k.name, k.serviceNo, k.unit, k.phone, k.email, k.reference, (k.guests || []).map((g) => `${g.rank} ${g.name} (${g.idType} ${g.idMasked})`).join('; '), k.purpose, k.guestNote, k.source, k.createdBy || '', k.decidedBy || '', k.rejectReason, k.cancelReason,
    k.checkedInBy || '', k.checkedOutBy || '', k.remarks, k.createdAt?.toISOString().slice(0, 10)].map(cell).join(','));
  await audit(req, 'export.csv', `${from} to ${to}`);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="guest-rooms-${from}-to-${to}.csv"` });
  res.send('﻿' + [head.map(cell).join(','), ...lines].join('\r\n'));
});

/** Activity log filters: user, role, location, kind of action, text, dates (India time). */
function auditFilter(q) {
  const f = {};
  if (q.username) f.username = String(q.username);
  if (q.role) f.role = String(q.role);
  if (q.location) f.location = String(q.location);
  const kinds = { login: /^(login|password)\./, booking: /^(booking|request)\./, user: /^user\./, room: /^room\./, settings: /^(settings|export|admin)\./ };
  if (kinds[q.kind]) f.action = kinds[q.kind];
  const text = cleanText(q.q, 60);
  if (text) {
    const rx = new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    f.$or = [{ detail: rx }, { ref: text.toUpperCase() }, { action: rx }];
  }
  const at = {};
  if (isDate(q.from)) at.$gte = new Date(q.from + 'T00:00:00+05:30');
  if (isDate(q.to)) at.$lt = new Date(addDays(q.to, 1) + 'T00:00:00+05:30');
  if (at.$gte || at.$lt) f.createdAt = at;
  return f;
}
const auditRow = (a) => ({ id: String(a._id), username: a.username, role: a.role, action: a.action, detail: a.detail, location: a.location, ref: a.ref, ip: a.ip, at: a.createdAt });

router.get('/audit', async (req, res) => {
  const f = auditFilter(req.query);
  if (req.query.before && mongoose.isValidObjectId(req.query.before)) f._id = { $lt: new mongoose.Types.ObjectId(String(req.query.before)) };
  const [entries, usernames] = await Promise.all([
    Audit.find(f).sort({ _id: -1 }).limit(101).lean(),
    req.query.before ? [] : Audit.distinct('username'),
  ]);
  res.json({
    entries: entries.slice(0, 100).map(auditRow), more: entries.length > 100,
    usernames: usernames.sort(), locations: req.query.before ? [] : await locationNames(),
  });
});

router.get('/audit/export', async (req, res) => {
  const rows = await Audit.find(auditFilter(req.query)).sort({ _id: -1 }).limit(20000).lean();
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const when = (d) => new Date(d.getTime() + 19800000).toISOString().slice(0, 16).replace('T', ' ');
  const lines = rows.map((a) => [when(a.createdAt), a.username, a.role, a.action, a.location, a.ref, a.detail, a.ip].map(cell).join(','));
  await audit(req, 'export.activity', `${rows.length} rows`);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="activity-log.csv"' });
  res.send('﻿' + [['When (IST)', 'User', 'Role', 'Action', 'Location', 'Request no', 'Detail', 'From IP'].map(cell).join(','), ...lines].join('\r\n'));
});

router.get('/emails', async (req, res) => {
  const emails = await EmailLog.find().sort({ _id: -1 }).limit(100).lean();
  res.json({
    officeMail: config.officeMail, sending: mailConfigured(),
    emails: emails.map((m) => ({ ref: m.bookingRef, to: m.to, subject: m.subject, status: m.status, error: m.error, at: m.createdAt })),
  });
});

export default router;
