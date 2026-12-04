import { Room } from '../models/Room.js';
import { RoomNight } from '../models/Booking.js';
import { SEED_ROOMS, LOCATIONS } from '../data/rooms.js';
import { nightsOf } from './util.js';

/** First start: load the guest room list. Later starts leave the rooms alone. */
export async function seedRooms() {
  if (await Room.exists({})) return;
  await Room.insertMany(SEED_ROOMS);
  console.log(`Loaded ${SEED_ROOMS.length} guest rooms from the room list.`);
}

/** Locations in the usual order, followed by any added later in Admin > Rooms. */
export async function locationNames() {
  const used = await Room.distinct('location');
  const known = LOCATIONS.map((l) => l.name);
  return [...known.filter((n) => used.includes(n)), ...used.filter((n) => !known.includes(n)).sort()];
}

/** Ids (as strings) of rooms taken on any night between checkin and checkout. */
export async function takenRoomIds(checkin, checkout, exceptRef = null) {
  const filter = { date: { $gte: checkin, $lt: checkout } };
  if (exceptRef) filter.booking = { $ne: exceptRef };
  return new Set((await RoomNight.distinct('room', filter)).map(String));
}

/** Rooms in service and free for the whole stay. */
export async function freeRooms(checkin, checkout, { location, includeVip = true, exceptRef } = {}) {
  const filter = { active: true };
  if (location) filter.location = Array.isArray(location) ? { $in: location } : location;
  if (!includeVip) filter.vip = false;
  const [rooms, taken] = await Promise.all([Room.find(filter).sort({ location: 1, order: 1 }).lean(), takenRoomIds(checkin, checkout, exceptRef)]);
  return rooms.filter((r) => !taken.has(String(r._id)));
}

/**
 * Takes the rooms for every night of the stay. All or nothing: if any room-night is already taken,
 * the nights taken so far are given back and false is returned.
 */
export async function claimRooms(ref, roomIds, checkin, checkout) {
  const docs = roomIds.flatMap((room) => nightsOf(checkin, checkout).map((date) => ({ _id: `${room}:${date}`, room, date, booking: ref })));
  try {
    await RoomNight.insertMany(docs, { ordered: true });
    return true;
  } catch (err) {
    if (err.code !== 11000 && !err.writeErrors) throw err;
    await RoomNight.deleteMany({ booking: ref, _id: { $in: docs.map((d) => d._id) } });
    return false;
  }
}

/** Gives back a booking's nights, all of them or those from `fromDate` on. */
export const releaseRooms = (ref, fromDate = null) =>
  RoomNight.deleteMany(fromDate ? { booking: ref, date: { $gte: fromDate } } : { booking: ref });

export const roomLabel = (r) => `${r.code} ${r.name}`;
