import { Router } from 'express';
import { Booking, RoomNight } from '../models/Booking.js';
import { Room } from '../models/Room.js';
import { audit, onlyRoles } from '../middleware/auth.js';
import { fail } from '../middleware/errorHandler.js';
import { assignRooms, freeRooms, readGuest, newRef, REF_RE } from '../services/bookings.js';
import { claimRooms, releaseRooms, locationNames } from '../services/rooms.js';
import { notifyLater } from '../services/email.js';
import { ist, isDate, addDays, cleanText } from '../services/util.js';
import { getSettings, putSettings } from '../services/settings.js';
import { fillMessage, openId, TOKENS, MANAGER_MESSAGE } from '../services/guestInfo.js';
import { User } from '../models/User.js';

const router = Router();

/** The locations this user handles: null for all (admin, Allotment Officer); a location manager's own list otherwise. */
const scopeOf = (user) => (user.role === 'manager' ? user.locations || [] : null);
/** Approving, allotting, rejecting, cancelling and desk bookings belong to the Allotment Officer and admins. */
const ALLOT = onlyRoles('allotment', 'admin');
const canAllot = (user) => user.role !== 'manager';
const inScope = (req, filter = {}) => {
  const scope = scopeOf(req.user);
  return scope ? { ...filter, location: { $in: scope } } : filter;
};

const summary = (k) => ({
  ref: k.ref, status: k.status, location: k.location, checkin: k.checkin, checkout: k.checkout,
  name: k.name, rank: k.rank, unit: k.unit, phone: k.phone, roomsWanted: k.roomsWanted, persons: k.persons,
  rooms: k.roomLabels, source: k.source, createdAt: k.createdAt,
});

async function load(req) {
  const ref = String(req.params.ref).toUpperCase();
  if (!REF_RE.test(ref)) fail(400, 'Invalid request number.');
  const k = (await Booking.findOne(inScope(req, { ref }))) ?? fail(404, 'No request found with this number.');
  return k;
}

router.get('/meta', async (req, res) => {
  const names = await locationNames();
  const scope = scopeOf(req.user);
  res.json({ today: ist().date, role: req.user.role, canAllot: canAllot(req.user), locations: scope ? names.filter((n) => scope.includes(n)) : names });
});

/** Every room in scope with its state on one date. */
router.get('/board', async (req, res) => {
  const date = req.query.date || ist().date;
  if (!isDate(date)) fail(400, 'Invalid date.');
  const rooms = await Room.find(inScope(req)).sort({ order: 1 }).lean();
  const nights = await RoomNight.find({ date, room: { $in: rooms.map((r) => r._id) } }).lean();
  const refs = [...new Set(nights.map((n) => n.booking))];
  const bookings = new Map((await Booking.find({ ref: { $in: refs } }).lean()).map((k) => [k.ref, k]));
  const byRoom = new Map(nights.map((n) => [String(n.room), bookings.get(n.booking)]));
  res.json({
    date,
    rooms: rooms.map((r) => {
      const k = byRoom.get(String(r._id));
      return {
        id: String(r._id), code: r.code, name: r.name, location: r.location, vip: r.vip, note: r.note,
        state: !r.active ? 'out' : !k ? 'free' : k.status === 'checked_in' ? 'occupied' : 'booked',
        booking: k ? { ref: k.ref, name: `${k.rank} ${k.name}`.trim(), checkin: k.checkin, checkout: k.checkout } : null,
      };
    }),
  });
});

const VIEWS = {
  pending: () => ({ status: 'pending' }),
  arrivals: (t) => ({ status: 'approved', checkin: { $lte: t } }),
  inhouse: () => ({ status: 'checked_in' }),
  departures: (t) => ({ status: 'checked_in', checkout: { $lte: t } }),
  upcoming: (t) => ({ status: 'approved', checkin: { $gt: t } }),
};

const PAGE_SIZE = 25;

router.get('/bookings', async (req, res) => {
  const today = ist().date;
  const q = cleanText(req.query.q, 60);
  const { from, to } = req.query;
  const dated = isDate(from) && isDate(to);
  if (dated && to < from) fail(400, 'The "To" date must be on or after the "From" date.');
  let filter = {};
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter = { $or: [{ ref: q.toUpperCase() }, { name: rx }, { phone: q.replace(/\D/g, '') || '-' }, { unit: rx }] };
  }
  // Dates: every booking, of any status, with at least one night between From and To.
  if (dated) Object.assign(filter, { checkin: { $lte: to }, checkout: { $gt: from } });
  if (!q && !dated) filter = (VIEWS[req.query.view] || VIEWS.pending)(today);
  if (req.query.location) filter.location = String(req.query.location);
  const where = inScope(req, filter);
  const total = await Booking.countDocuments(where);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
  const found = await Booking.find(where).sort(q && !dated ? { checkin: -1, ref: 1 } : { checkin: 1, createdAt: 1, ref: 1 })
    .skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean();
  const counts = Object.fromEntries(await Promise.all(Object.entries(VIEWS).map(async ([v, f]) => [v, await Booking.countDocuments(inScope(req, f(today)))])));
  res.json({ today, counts, total, page, pages, bookings: found.map(summary) });
});

router.get('/bookings/:ref', async (req, res) => {
  const k = await load(req);
  const today = ist().date;
  const open = ['pending', 'approved', 'checked_in'].includes(k.status) && k.checkout > today;
  const from = k.status === 'checked_in' && today > k.checkin ? today : k.checkin;
  const free = open && from < k.checkout && canAllot(req.user) ? await freeRooms(from, k.checkout, { location: scopeOf(req.user) || undefined, exceptRef: k.ref }) : [];
  const s = await getSettings();
  // Managers of the locations where rooms are allotted (or the location asked for, before allotment).
  let managers = [];
  if (canAllot(req.user)) {
    const locs = k.rooms.length ? [...new Set((await Room.find({ _id: { $in: k.rooms } }, 'location').lean()).map((r) => r.location))] : [k.location];
    managers = (await User.find({ role: 'manager', active: true, locations: { $in: locs } }, 'username locations phone').sort({ username: 1 }).lean())
      .map((u) => ({ username: u.username, locations: u.locations.filter((l) => locs.includes(l)), phone: u.phone || '' }));
  }
  res.json({
    today,
    booking: {
      ...k.toObject(), _id: undefined, __v: undefined, rooms: k.rooms.map(String),
      guests: k.guests.map((g) => ({ rank: g.rank, name: g.name, idType: g.idType, idNumber: openId(g) })),
    },
    // Drafts of the messages to the guest, in the current standard wording.
    drafts: canAllot(req.user) ? { confirm: fillMessage(s.msgConfirm, k), regret: fillMessage(s.msgRegret, k), confirmTemplate: s.msgConfirm, regretTemplate: s.msgRegret, tokens: TOKENS, manager: fillMessage(MANAGER_MESSAGE, k), managers } : null,
    free: free.map((r) => ({ id: String(r._id), code: r.code, name: r.name, location: r.location, vip: r.vip })),
  });
});

/** Free rooms for a stay, for the desk booking form. */
router.get('/free', ALLOT, async (req, res) => {
  const { checkin, checkout } = req.query;
  if (!isDate(checkin) || !isDate(checkout) || checkout <= checkin) fail(400, 'Choose valid dates.');
  const free = await freeRooms(checkin, checkout, { location: scopeOf(req.user) || undefined });
  res.json({ rooms: free.map((r) => ({ id: String(r._id), code: r.code, name: r.name, location: r.location, vip: r.vip })) });
});

/** A booking made by staff (phone call, walk-in, VIP). It is approved at once with the chosen rooms. */
router.post('/bookings', ALLOT, async (req, res) => {
  const g = await readGuest(req.body, { desk: true });
  const scope = scopeOf(req.user);
  if (scope && !scope.includes(g.location)) fail(403, 'You can only book at your own locations.');
  const k = new Booking({ ...g, ref: newRef(g.checkin), source: 'desk', createdBy: req.user.username, remarks: cleanText(req.body.remarks, 500) });
  await assignRooms(k, req.body.rooms, scope);
  Object.assign(k, { status: 'approved', decidedBy: req.user.username, decidedAt: new Date(), roomsWanted: k.rooms.length });
  try {
    await k.save();
  } catch (err) {
    await releaseRooms(k.ref);
    throw err;
  }
  await audit(req, 'booking.created', `${k.ref} ${k.roomLabels.join(', ')}`, { location: k.location, ref: k.ref });
  notifyLater('approved', k);
  res.status(201).json({ ref: k.ref });
});

router.post('/bookings/:ref/approve', ALLOT, async (req, res) => {
  const k = await load(req);
  if (!['pending', 'approved', 'checked_in'].includes(k.status)) fail(409, `This request is ${k.status.replace('_', ' ')}.`);
  if (k.checkout <= ist().date) fail(409, 'This stay is already over.');
  const first = k.status === 'pending';
  const n = Array.isArray(req.body.rooms) ? new Set(req.body.rooms.map(String)).size : 0;
  // Exactly the rooms asked for: no more, no fewer. If they are not free, reject with "No rooms available".
  if (n !== k.roomsWanted) fail(400, `This request is for ${k.roomsWanted} room${k.roomsWanted === 1 ? '' : 's'}. Choose exactly ${k.roomsWanted}.`);
  await assignRooms(k, req.body.rooms, scopeOf(req.user));
  if (first) Object.assign(k, { status: 'approved', decidedBy: req.user.username, decidedAt: new Date() });
  if (req.body.remarks !== undefined) k.remarks = cleanText(req.body.remarks, 500);
  await k.save();
  await audit(req, first ? 'booking.approved' : 'booking.rooms_changed', `${k.ref} ${k.roomLabels.join(', ')}`, { location: k.location, ref: k.ref });
  if (first) notifyLater('approved', k);
  res.json({ ok: true });
});

router.post('/bookings/:ref/reject', ALLOT, async (req, res) => {
  const k = await load(req);
  if (k.status !== 'pending') fail(409, 'Only a pending request can be rejected. Cancel it instead.');
  k.status = 'rejected';
  k.rejectReason = cleanText(req.body.reason, 200) || fail(400, 'Please give a reason. The guest will see it.');
  Object.assign(k, { decidedBy: req.user.username, decidedAt: new Date() });
  await k.save();
  await audit(req, 'booking.rejected', k.ref, { location: k.location, ref: k.ref });
  notifyLater('rejected', k);
  res.json({ ok: true });
});

/** Saves the message sent to the guest (shown to them online); optionally makes its wording the new standard. */
router.post('/bookings/:ref/message', ALLOT, async (req, res) => {
  const k = await load(req);
  const kind = req.body.kind === 'regret' ? 'regret' : 'confirm';
  k.message = cleanText(req.body.text, 1000) || fail(400, 'The message is empty.');
  await k.save();
  await audit(req, 'booking.message', `${k.ref} ${kind}: ${k.message}`, { location: k.location, ref: k.ref });
  if (req.body.template !== undefined) {
    const t = cleanText(req.body.template, 1000) || fail(400, 'The standard wording is empty.');
    await putSettings({ [kind === 'regret' ? 'msg_regret' : 'msg_confirm']: t });
    await audit(req, 'settings.changed', `standard ${kind} message: ${t}`);
  }
  res.json({ ok: true });
});

router.post('/bookings/:ref/checkin', async (req, res) => {
  const k = await load(req);
  if (k.status !== 'approved') fail(409, 'Only an approved booking can be checked in.');
  const today = ist().date;
  if (k.checkin > today) fail(409, `Check-in is on ${k.checkin}. For an early arrival, cancel and book again at the desk.`);
  Object.assign(k, { status: 'checked_in', checkedInAt: new Date(), checkedInBy: req.user.username });
  await k.save();
  await audit(req, 'booking.checked_in', k.ref, { location: k.location, ref: k.ref });
  res.json({ ok: true });
});

router.post('/bookings/:ref/checkout', async (req, res) => {
  const k = await load(req);
  if (k.status !== 'checked_in') fail(409, 'Only a guest who is checked in can be checked out.');
  const today = ist().date;
  // Leaving early frees the rooms from tonight on. Nights already stayed remain on record.
  if (today < k.checkout) {
    await releaseRooms(k.ref, today);
    k.checkout = today > k.checkin ? today : k.checkin;
  }
  Object.assign(k, { status: 'checked_out', checkedOutAt: new Date(), checkedOutBy: req.user.username });
  await k.save();
  await audit(req, 'booking.checked_out', k.ref, { location: k.location, ref: k.ref });
  res.json({ ok: true });
});

router.post('/bookings/:ref/cancel', ALLOT, async (req, res) => {
  const k = await load(req);
  if (!['pending', 'approved'].includes(k.status)) fail(409, k.status === 'checked_in' ? 'The guest is checked in. Check them out instead.' : 'This request is already closed.');
  const reason = cleanText(req.body.reason, 200) || fail(400, 'Please give a reason. The guest will see it.');
  await releaseRooms(k.ref);
  Object.assign(k, { status: 'cancelled', cancelReason: reason, cancelledBy: req.user.username });
  await k.save();
  await audit(req, 'booking.cancelled', k.ref, { location: k.location, ref: k.ref });
  notifyLater('cancelled', k);
  res.json({ ok: true });
});

/** Change the check-out date (extend or shorten the stay) and the staff remarks. */
router.patch('/bookings/:ref', async (req, res) => {
  const k = await load(req);
  const b = req.body;
  if (b.remarks !== undefined && cleanText(b.remarks, 500) !== k.remarks) {
    k.remarks = cleanText(b.remarks, 500);
    await audit(req, 'booking.remarks', `${k.ref}: ${k.remarks}`, { location: k.location, ref: k.ref });
  }
  if (b.checkout !== undefined && b.checkout !== k.checkout) {
    if (!canAllot(req.user)) fail(403, 'Only the Allotment Officer or an admin can change the dates.');
    if (!['pending', 'approved', 'checked_in'].includes(k.status)) fail(409, 'This request is closed.');
    if (!isDate(b.checkout) || b.checkout <= k.checkin || b.checkout < ist().date) fail(400, 'Choose a valid check-out date.');
    if (b.checkout > addDays(k.checkin, 90)) fail(400, 'A stay can be at most 90 nights.');
    if (k.rooms.length) {
      if (b.checkout > k.checkout) {
        const ok = await claimRooms(k.ref, k.rooms.map(String), k.checkout, b.checkout);
        if (!ok) fail(409, 'The room is booked by someone else on one of the extra nights. Change the room first, or choose an earlier date.');
      } else {
        await releaseRooms(k.ref, b.checkout);
      }
    }
    await audit(req, 'booking.dates_changed', `${k.ref} checkout ${k.checkout} -> ${b.checkout}`, { location: k.location, ref: k.ref });
    k.checkout = b.checkout;
  }
  await k.save();
  res.json({ ok: true });
});

export default router;
