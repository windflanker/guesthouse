import mongoose from 'mongoose';

export const Setting = mongoose.model('Setting', new mongoose.Schema({ _id: String, value: String }));

export const EmailLog = mongoose.model('EmailLog', new mongoose.Schema({
  bookingRef: String,
  to: String,
  subject: String,
  status: String,
  error: { type: String, default: '' },
}, { timestamps: true }));

const auditSchema = new mongoose.Schema({
  username: String,
  role: { type: String, default: '' },
  action: String,
  detail: { type: String, default: '' },
  location: { type: String, default: '' },
  ref: { type: String, default: '' }, // booking request number, when the action is about one
  ip: { type: String, default: '' },
}, { timestamps: true });
auditSchema.index({ username: 1, _id: -1 });
auditSchema.index({ location: 1, _id: -1 });
export const Audit = mongoose.model('Audit', auditSchema);
