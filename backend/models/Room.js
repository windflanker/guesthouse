import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true }, // e.g. TWG-07
  name: { type: String, required: true },
  location: { type: String, required: true },
  order: { type: Number, default: 0 }, // position within its location, as in the room list
  vip: { type: Boolean, default: false }, // VIP rooms are allotted by staff only, never offered online
  active: { type: Boolean, default: true }, // false = out of service
  note: { type: String, default: '' },
}, { timestamps: true });

roomSchema.index({ location: 1, order: 1 });

export const Room = mongoose.model('Room', roomSchema);
