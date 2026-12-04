import { Setting } from '../models/Misc.js';
import { DEFAULT_MESSAGES } from './guestInfo.js';

const DEFAULTS = { max_nights: '7', advance_days: '60', max_rooms: '2', office_phone: '', msg_confirm: DEFAULT_MESSAGES.confirm, msg_regret: DEFAULT_MESSAGES.regret };

export async function getSettings() {
  const rows = await Setting.find({ _id: { $in: Object.keys(DEFAULTS) } }).lean();
  const m = { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r._id, r.value])) };
  return {
    maxNights: Number(m.max_nights) || 7, // longest stay that can be requested online
    advanceDays: Number(m.advance_days) || 60, // how far ahead a request can start
    maxRooms: Number(m.max_rooms) || 2, // rooms per online request
    officePhone: m.office_phone,
    // Standard wording of the confirmation and regret messages, with {tokens} filled per booking.
    msgConfirm: m.msg_confirm,
    msgRegret: m.msg_regret,
  };
}

export const putSettings = (pairs) =>
  Setting.bulkWrite(Object.entries(pairs).map(([k, v]) => ({ updateOne: { filter: { _id: k }, update: { value: String(v) }, upsert: true } })));
