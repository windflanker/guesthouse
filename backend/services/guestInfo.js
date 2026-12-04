import { seal, unseal } from './crypto.js';

/** Ranks offered on the request form: officers of the three services, then Mr and Mrs for civilians. */
export const RANKS = [
  ['Army', ['Gen', 'Lt Gen', 'Maj Gen', 'Brig', 'Col', 'Lt Col', 'Maj', 'Capt', 'Lt']],
  ['Navy', ['Adm', 'V Adm', 'R Adm', 'Cmde', 'Capt (IN)', 'Cdr', 'Lt Cdr', 'Lt (IN)', 'S Lt']],
  ['Air Force', ['Air Chf Mshl', 'Air Mshl', 'AVM', 'Air Cmde', 'Gp Capt', 'Wg Cdr', 'Sqn Ldr', 'Flt Lt', 'Fg Offr']],
  ['Civilian', ['Mr', 'Mrs']],
];
export const ALL_RANKS = RANKS.flatMap(([, list]) => list);

export const ID_TYPES = ['Service ID', 'Aadhaar Card', 'Driving Licence', 'Passport', 'Voter ID'];

/** Checks an ID number for its type. Returns the cleaned number, or null. */
export function cleanIdNumber(type, value) {
  const v = String(value ?? '').toUpperCase().replace(/[\s.]/g, '');
  if (type === 'Aadhaar Card') return /^\d{12}$/.test(v) ? v : null;
  return /^[A-Z0-9/-]{4,20}$/.test(v) ? v : null;
}

/** Only the last 4 characters are kept readable outside the sealed copy. */
export const maskId = (v) => '•'.repeat(Math.max(0, v.length - 4)) + v.slice(-4);

export const sealGuest = (g) => ({ rank: g.rank, name: g.name, idType: g.idType, idMasked: maskId(g.idNumber), idSealed: seal(g.idNumber) });

/** The ID number in full, for staff. */
export function openId(g) {
  try { return g.idSealed ? unseal(g.idSealed) : ''; } catch { return g.idMasked || ''; }
}

// ---------- messages to the guest ----------
export const DEFAULT_MESSAGES = {
  confirm: 'Dear {rank} {name}, Your request for {rooms} guest room for {checkin} to {checkout} ({nights} Night Halts) is confirmed. Check-out time is 1000h. The guest room NCO will get in touch shortly pl.',
  regret: 'Dear {rank} {name}, We regret that your request for {rooms} guest room for {checkin} to {checkout} ({nights} Night Halts) cannot be met as no rooms are available on these dates. Pl contact the guest room office for other dates.',
};

export const TOKENS = ['rank', 'name', 'rooms', 'checkin', 'checkout', 'nights', 'location', 'ref', 'room_list'];

/** What the location manager is told when rooms at their location are allotted. */
export const MANAGER_MESSAGE = 'Guest room allotted. Req no {ref}: {rank} {name}, Mob {phone}, {unit}. Room(s) {room_list}, {checkin} to {checkout} ({nights} Night Halts), {persons} person(s). Ref: {reference}.';

const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function tokenValues(k) {
  const nights = Math.round((Date.parse(k.checkout) - Date.parse(k.checkin)) / 864e5);
  return {
    rank: k.rank || '', name: k.name, rooms: String(k.roomLabels?.length || k.roomsWanted), checkin: day(k.checkin), checkout: day(k.checkout),
    nights: String(nights), location: k.location, ref: k.ref, room_list: (k.roomLabels || []).join(', '),
    phone: k.phone, unit: k.unit || '-', reference: k.reference || '-', persons: String(k.persons),
  };
}

export const fillMessage = (template, k) => {
  const v = tokenValues(k);
  return template.replace(/\{(\w+)\}/g, (m, t) => (t in v ? v[t] : m)).replace(/ {2,}/g, ' ');
};
