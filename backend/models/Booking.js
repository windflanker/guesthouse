import mongoose from 'mongoose';

export const STATUSES = ['pending', 'approved', 'rejected', 'checked_in', 'checked_out', 'cancelled'];

const bookingSchema = new mongoose.Schema({
  ref: { type: String, required: true, unique: true },
  location: { type: String, required: true }, // where the guest asked to stay
  checkin: { type: String, required: true }, // YYYY-MM-DD
  checkout: { type: String, required: true }, // YYYY-MM-DD, the morning the guest leaves
  roomsWanted: { type: Number, default: 1 },
  persons: { type: Number, default: 1 },
  name: { type: String, required: true },
  rank: { type: String, default: '' },
  serviceNo: { type: String, default: '' },
  unit: { type: String, default: '' },
  phone: { type: String, required: true },
  email: { type: String, default: '' },
  purpose: { type: String, default: '' },
  guestNote: { type: String, default: '' },
  reference: { type: String, default: '' }, // who recommends the request
  // One guest per room. The first is the main guest (also kept in rank/name above). ID numbers are sealed with DATA_KEY.
  guests: [{ _id: false, rank: String, name: String, idType: String, idMasked: String, idSealed: String }],
  message: { type: String, default: '' }, // last confirmation or regret message sent to the guest, shown to them online
  status: { type: String, enum: STATUSES, default: 'pending' },
  rooms: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Room' }],
  roomLabels: [String], // "TWG-07 Annexe 1", kept so history reads correctly even if a room is renamed later
  source: { type: String, enum: ['online', 'desk'], default: 'online' },
  createdBy: String,
  decidedBy: String,
  decidedAt: Date,
  rejectReason: { type: String, default: '' },
  cancelReason: { type: String, default: '' },
  cancelledBy: String,
  checkedInAt: Date,
  checkedInBy: String,
  checkedOutAt: Date,
  checkedOutBy: String,
  remarks: { type: String, default: '' }, // staff only
}, { timestamps: true });

bookingSchema.index({ status: 1, checkin: 1 });
bookingSchema.index({ location: 1, checkin: 1 });
bookingSchema.index({ phone: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);

/**
 * One document per room per night that is taken. The _id is "<roomId>:<date>", so the database itself
 * refuses a second booking of the same room on the same night, even when two staff approve at once.
 */
export const RoomNight = mongoose.model('RoomNight', new mongoose.Schema({
  _id: String,
  room: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', index: true },
  date: { type: String, index: true },
  booking: { type: String, index: true }, // booking ref
}));
