import { Booking } from '../models/Booking.js';
import { Room } from '../models/Room.js';
import { fail } from '../middleware/errorHandler.js';
import { randomCode } from './crypto.js';
import { getSettings } from './settings.js';
import { claimRooms, freeRooms, releaseRooms, roomLabel, locationNames } from './rooms.js';
import { notifyLater } from './email.js';
import { ALL_RANKS, ID_TYPES, cleanIdNumber, sealGuest } from './guestInfo.js';
import { ist, isDate, addDays, nightsBetween, cleanPhone, cleanEmail, cleanName, cleanText } from './util.js';

export const PURPOSES = ['Temporary duty', 'Leave', 'Course', 'Official visit', 'Transit', 'Other'];
// Online requests do not choose a location; the Allotment Officer decides it by allotting rooms.
export const ANY_LOCATION = 'Any';
export const REF_RE = /^GH\d{4}-[2-9A-Z]{6}$/;

// Text from the public form ends up in staff WhatsApp messages; a link there could pass for an official one.
const LINK_RE = /(:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|in|io|co|ly|xyz|info|link|app|me|site|online|top|ru|cn)\b)/i;
export const noLinks = (text, label) => (LINK_RE.test(text) ? fail(400, `Please do not put web links in the ${label}.`) : text);

/** Checks the guest's details. Shared by the public request and the desk booking. */
export async function readGuest(b, { desk = false } = {}) {
  const s = await getSettings();
  const today = ist().date;
  const phone = cleanPhone(b.phone) ?? fail(400, 'Please enter a valid 10-digit mobile number.');
  const emailGiven = String(b.email ?? '').trim();
  const email = emailGiven ? cleanEmail(emailGiven) ?? fail(400, 'Please enter a valid email address, or leave it empty.') : '';
  const { checkin, checkout } = b;
  if (!isDate(checkin) || !isDate(checkout) || checkout <= checkin) fail(400, 'Please choose the check-in and check-out dates.');
  const nights = nightsBetween(checkin, checkout);
  if (desk) {
    if (checkin < addDays(today, -1)) fail(400, 'Check-in cannot be in the past.');
    if (nights > 90) fail(400, 'A stay can be at most 90 nights.');
  } else {
    if (checkin < today) fail(400, 'Check-in cannot be in the past.');
    if (checkin > addDays(today, s.advanceDays)) fail(400, `Requests can be made up to ${s.advanceDays} days ahead.`);
    if (nights > s.maxNights) fail(400, `A stay can be at most ${s.maxNights} nights. For longer stays please call the office.`);
  }
  const location = desk ? String(b.location ?? '') : ANY_LOCATION;
  if (desk && !(await locationNames()).includes(location)) fail(400, 'Please choose a location.');
  // Online requests follow the setting; admin and the Allotment Officer at the desk have no room limit.
  const maxRooms = desk ? 1000 : s.maxRooms;
  const roomsWanted = Number(b.roomsWanted ?? 1);
  if (!Number.isInteger(roomsWanted) || roomsWanted < 1 || roomsWanted > maxRooms) fail(400, `Rooms: 1 to ${maxRooms}.`);
  // One guest per room online; at the desk the guest list is optional.
  const list = Array.isArray(b.guests) ? b.guests.slice(0, 1000) : [];
  if (!desk && list.length !== roomsWanted) fail(400, `Please give the details of ${roomsWanted} guest${roomsWanted === 1 ? '' : 's'}, one for each room.`);
  const guests = list.map((x, i) => {
    const who = list.length > 1 ? ` of guest ${i + 1}` : '';
    const rank = cleanText(x?.rank, 40);
    if (!desk && !ALL_RANKS.includes(rank)) fail(400, `Please choose the rank${who}.`);
    const gname = cleanName(x?.name) ?? fail(400, `Please enter the full name${who}.`);
    const idType = ID_TYPES.includes(x?.idType) ? x.idType : fail(400, `Please choose the photo ID${who}.`);
    const idNumber = cleanIdNumber(idType, x?.idNumber) ?? fail(400, idType === 'Aadhaar Card' ? `The Aadhaar number${who} must have 12 digits.` : `Please enter a valid ${idType} number${who}.`);
    return { rank, name: gname, idType, idNumber };
  });
  const name = guests[0]?.name ?? cleanName(b.name) ?? fail(400, 'Please enter the full name of the guest.');
  const rank = guests[0]?.rank ?? cleanText(b.rank, 40);
  const unit = cleanText(b.unit, 80);
  if (!desk && !unit) fail(400, 'Please enter the unit or organisation.');
  const reference = cleanText(b.reference, 120);
  if (!desk && !reference) fail(400, 'Please enter the reference.');
  if (!desk) {
    noLinks(unit, 'unit');
    noLinks(reference, 'reference');
    noLinks(cleanText(b.guestNote, 300), 'note');
    noLinks(cleanText(b.serviceNo, 30), 'service number');
  }
  const persons = Number(b.persons ?? 1);
  const maxPersons = desk ? 5000 : 20;
  if (!Number.isInteger(persons) || persons < 1 || persons > maxPersons) fail(400, `Persons: 1 to ${maxPersons}.`);
  const purpose = PURPOSES.includes(b.purpose) ? b.purpose : desk ? '' : fail(400, 'Please choose the purpose of the visit.');
  return {
    name, rank, phone, email, checkin, checkout, location, roomsWanted, persons, purpose, unit, reference,
    guests: guests.map(sealGuest), serviceNo: cleanText(b.serviceNo, 30), guestNote: cleanText(b.guestNote, 300),
  };
}

export const newRef = (checkin) => `GH${checkin.slice(5, 7)}${checkin.slice(8, 10)}-${randomCode(6)}`;

/** A request made on the public page. It waits for staff approval; no room is held yet. */
export async function createRequest(body) {
  if (body.consent !== true) fail(400, 'Please tick the declaration to continue.');
  const g = await readGuest(body);
  const free = await freeRooms(g.checkin, g.checkout, { includeVip: false });
  if (free.length < g.roomsWanted) fail(409, 'Rooms are not available for these dates. Please choose other dates.');
  const open = await Booking.countDocuments({ phone: g.phone, status: { $in: ['pending', 'approved'] }, checkout: { $gt: ist().date } });
  if (open >= 3) fail(409, 'This mobile number already has 3 open requests. Please wait for them to be decided, or call the office.');
  const k = await Booking.create({ ...g, ref: newRef(g.checkin) });
  notifyLater('received', k);
  notifyLater('office', k);
  return k;
}

/**
 * Puts the given rooms on a booking: the first approval, or a change of rooms later.
 * After check-in, nights already spent stay with the old rooms.
 */
export async function assignRooms(k, roomIds, scope) {
  if (!Array.isArray(roomIds) || roomIds.length < 1 || roomIds.length > 1000) fail(400, 'Choose at least one room.');
  const ids = [...new Set(roomIds.map(String))];
  const rooms = await Room.find({ _id: { $in: ids.filter((id) => /^[a-f\d]{24}$/.test(id)) }, active: true });
  if (rooms.length !== ids.length) fail(400, 'One of the chosen rooms is not available.');
  if (scope && rooms.some((r) => !scope.includes(r.location))) fail(403, 'You can only allot rooms at your own locations.');

  const today = ist().date;
  const from = k.status === 'checked_in' && today > k.checkin ? today : k.checkin;
  if (from >= k.checkout) fail(400, 'This stay has no nights left to change.');
  const previous = k.rooms.map(String);
  if (previous.length) await releaseRooms(k.ref, from);
  if (!(await claimRooms(k.ref, ids, from, k.checkout))) {
    if (previous.length) await claimRooms(k.ref, previous, from, k.checkout);
    fail(409, 'One of these rooms is already taken for some of these nights. Please refresh and choose again.');
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  rooms.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
  k.rooms = rooms.map((r) => r._id);
  k.roomLabels = rooms.map(roomLabel);
  k.location = rooms[0].location; // so the right location manager sees it
}

export { freeRooms };
