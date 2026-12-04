import { Router } from 'express';
import { Booking } from '../models/Booking.js';
import { Room } from '../models/Room.js';
import { mailConfigured } from '../config/env.js';
import { limit, audit } from '../middleware/auth.js';
import { captchaOk } from './auth.js';
import { fail } from '../middleware/errorHandler.js';
import { createRequest, freeRooms, PURPOSES, REF_RE, noLinks } from '../services/bookings.js';
import { RANKS, ID_TYPES } from '../services/guestInfo.js';
import { releaseRooms, locationNames } from '../services/rooms.js';
import { getSettings } from '../services/settings.js';
import { notifyLater } from '../services/email.js';
import { ist, isDate, addDays, nightsBetween, cleanPhone, cleanText } from '../services/util.js';

const router = Router();

router.get('/info', async (req, res) => {
  const [s, names, counts] = await Promise.all([
    getSettings(),
    locationNames(),
    Room.aggregate([{ $match: { active: true, vip: false } }, { $group: { _id: '$location', n: { $sum: 1 } } }]),
  ]);
  const n = new Map(counts.map((c) => [c._id, c.n]));
  res.json({
    today: ist().date, maxNights: s.maxNights, advanceDays: s.advanceDays, maxRooms: s.maxRooms, officePhone: s.officePhone,
    purposes: PURPOSES, ranks: RANKS, idTypes: ID_TYPES, emailOn: mailConfigured(),
    locations: names.filter((name) => n.get(name) > 0).map((name) => ({ name })),
  });
});

/**
 * How many rooms a guest may ask for: the free non-VIP rooms at all locations, capped at the
 * rooms-per-request setting. The real number of vacant rooms is never sent.
 */
router.get('/availability', limit(120, 5), async (req, res) => {
  const { checkin, checkout } = req.query;
  const s = await getSettings();
  const today = ist().date;
  if (!isDate(checkin) || !isDate(checkout) || checkout <= checkin || checkin < today) fail(400, 'Choose valid dates.');
  if (checkin > addDays(today, s.advanceDays) || nightsBetween(checkin, checkout) > s.maxNights) fail(400, 'These dates cannot be requested online.');
  const free = await freeRooms(checkin, checkout, { includeVip: false });
  res.json({ checkin, checkout, max: Math.min(free.length, s.maxRooms) });
});

router.post('/requests', limit(8, 60), async (req, res) => {
  // The picture code stops scripts from filling the request queue with junk.
  if (!(await captchaOk(req.body.captchaId, req.body.captchaText))) fail(400, 'The security code did not match. Please type the new code.');
  const k = await createRequest(req.body);
  await audit(req, 'request.received', `${k.ref} ${k.rank} ${k.name}, ${k.roomsWanted} room(s), ${k.checkin} to ${k.checkout}`, { username: 'guest (online)', role: 'guest', location: k.location, ref: k.ref });
  res.status(201).json(publicView(k));
});

/** What the guest may see: no staff remarks, no other people's details, no allotted room or location. */
export const publicView = (k) => ({
  ref: k.ref, status: k.status, checkin: k.checkin, checkout: k.checkout,
  roomsWanted: k.roomsWanted, persons: k.persons, name: k.name, rank: k.rank, purpose: k.purpose,
  rejectReason: k.rejectReason, cancelReason: k.cancelReason, createdAt: k.createdAt,
  message: ['approved', 'checked_in', 'checked_out', 'rejected'].includes(k.status) ? k.message : '',
});

async function findOwn(body) {
  const ref = String(body.ref ?? '').trim().toUpperCase();
  const phone = cleanPhone(body.phone);
  if (!REF_RE.test(ref) || !phone) fail(400, 'Enter the request number (like GH1205-ABC234) and the mobile number used for it.');
  return (await Booking.findOne({ ref, phone })) ?? fail(404, 'No request matches this number and mobile number.');
}

// POST, so the mobile number never appears in a URL or server log.
router.post('/status', limit(20, 10), async (req, res) => {
  res.json(publicView(await findOwn(req.body)));
});

router.post('/cancel', limit(10, 10), async (req, res) => {
  const k = await findOwn(req.body);
  if (!['pending', 'approved'].includes(k.status)) fail(409, 'This request can no longer be cancelled online. Please call the office.');
  if (k.checkin < ist().date) fail(409, 'The stay has already started. Please speak to the reception.');
  await releaseRooms(k.ref);
  Object.assign(k, { status: 'cancelled', cancelReason: noLinks(cleanText(req.body.reason, 200), 'reason') || 'Cancelled by the guest', cancelledBy: 'guest' });
  await k.save();
  await audit(req, 'booking.cancelled', `${k.ref} by the guest`, { username: 'guest (online)', role: 'guest', location: k.location, ref: k.ref });
  notifyLater('cancelled', k);
  res.json(publicView(k));
});

export default router;
