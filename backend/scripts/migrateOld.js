// One-off: copy bookings from the old guesthouse database into this one.
// The old database is only read, never changed.
//
//   OLD_MONGO_URI=<old db>  MONGO_URI=<new db>  DATA_KEY=<same as on Render>  node scripts/migrateOld.js          (dry run)
//   ... node scripts/migrateOld.js --apply                                                                       (writes)
//
// Safe to run twice: bookings already copied (matched by their old ref) are skipped.
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { Booking } from '../models/Booking.js';
import { Room } from '../models/Room.js';
import { seedRooms, claimRooms, roomLabel } from '../services/rooms.js';
import { newRef } from '../services/bookings.js';
import { sealGuest, ID_TYPES } from '../services/guestInfo.js';
import { cleanPhone, ist } from '../services/util.js';
import dns from 'node:dns';

dns.setServers(['8.8.8.8', '1.1.1.1']); // Atlas SRV lookups fail on some networks otherwise

const apply = process.argv.includes('--apply');
const oldUri = process.env.OLD_MONGO_URI;
if (!oldUri || !config.mongoUri) throw new Error('Set OLD_MONGO_URI and MONGO_URI.');
if (oldUri === config.mongoUri) throw new Error('OLD_MONGO_URI and MONGO_URI must be different databases.');

const STATUS = { Pending: 'pending', Approved: 'approved', Rejected: 'rejected', 'Checked In': 'checked_in', 'Checked Out': 'checked_out', Cancelled: 'cancelled' };
const HOLDS_ROOM = ['approved', 'checked_in', 'checked_out'];

// Old rooms R-101..R-116 are, in order, the 16 rooms of the new list (MOM-01..12, DOM-01..04).
export const newCodeFor = (oldNumber) => {
  const n = Number(String(oldNumber).replace(/\D/g, '')) - 100;
  if (!(n >= 1 && n <= 16)) return null;
  return n <= 12 ? `MOM-${String(n).padStart(2, '0')}` : `DOM-${String(n - 12).padStart(2, '0')}`;
};
console.assert(newCodeFor('R-101') === 'MOM-01' && newCodeFor('R-112') === 'MOM-12' && newCodeFor('R-113') === 'DOM-01' && newCodeFor('R-116') === 'DOM-04' && newCodeFor('X') === null);

await mongoose.connect(config.mongoUri);
const old = await mongoose.createConnection(oldUri).asPromise();
await seedRooms();

const oldRooms = new Map((await old.collection('rooms').find().toArray()).map((r) => [String(r._id), r]));
const rooms = new Map((await Room.find()).map((r) => [r.code, r]));
const done = new Set((await Booking.find({ createdBy: 'migration' }, 'remarks')).map((b) => b.remarks.match(/Old ref ([^\s.]+)/)?.[1]));

let copied = 0, skipped = 0;
const problems = [];
for (const o of await old.collection('bookings').find().sort({ createdAt: 1 }).toArray()) {
  const oldRef = o.ref || String(o._id);
  if (done.has(oldRef)) { skipped++; continue; }
  const f = o.officer || {};
  // The old system never recorded check-in or check-out: an approved stay already over is taken as checked out,
  // one running today as checked in.
  const today = ist().date;
  let status = STATUS[o.status] ?? 'pending';
  if (status === 'approved' && o.room && o.checkout <= today) status = 'checked_out';
  else if (status === 'approved' && o.room && o.checkin <= today) status = 'checked_in';
  const oldRoom = o.room && oldRooms.get(String(o.room));
  const room = oldRoom && rooms.get(newCodeFor(oldRoom.number));
  if (o.room && !room) problems.push(`${oldRef}: old room ${oldRoom?.number ?? o.room} has no match; copied without a room.`);
  const idNumber = String(f.idNumber || '').trim();
  const guest = { rank: f.rank || '', name: f.name || 'Unknown', idType: ID_TYPES.includes(f.idType) ? f.idType : (f.idType || ''), idNumber };
  const checkout = status === 'checked_out' && o.actualCheckout && o.actualCheckout > o.checkin ? o.actualCheckout : o.checkout;
  const k = new Booking({
    ref: newRef(o.checkin),
    location: room?.location ?? "MARATHA Offrs' Mess",
    checkin: o.checkin,
    checkout: o.checkout,
    name: guest.name,
    rank: guest.rank,
    unit: f.unit || '',
    phone: cleanPhone(f.mobile) ?? String(f.mobile || '0000000000'),
    email: f.email || '',
    reference: f.reference || '',
    guestNote: f.arrivalTime ? `Arrival time: ${f.arrivalTime}` : '',
    guests: [idNumber ? sealGuest(guest) : { rank: guest.rank, name: guest.name, idType: guest.idType }],
    status,
    rooms: room ? [room._id] : [],
    roomLabels: room ? [roomLabel(room)] : [],
    source: 'desk',
    createdBy: 'migration',
    cancelReason: o.cancelReason || '',
    remarks: [`Old ref ${oldRef}`, o.room && !room ? 'Room not known (deleted in the old system)' : '', o.groupRef ? `group ${o.groupRef}` : '', o.notes || ''].filter(Boolean).join('. '),
    createdAt: o.createdAt,
  });
  if (apply) {
    await k.save();
    if (room && HOLDS_ROOM.includes(status) && !(await claimRooms(k.ref, [room._id], o.checkin, checkout)))
      problems.push(`${oldRef} -> ${k.ref}: ${room.code} already taken on some of those nights; booking copied, nights not held.`);
  }
  copied++;
}

console.log(`${apply ? 'Copied' : 'Would copy'} ${copied} bookings; ${skipped} already copied.`);
problems.forEach((p) => console.log('  ' + p));
if (!apply) console.log('Dry run only. Add --apply to write.');
await old.close();
await mongoose.disconnect();
