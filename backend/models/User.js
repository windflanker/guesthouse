import mongoose from 'mongoose';

// Roles that must use an authenticator app (6-digit code) at sign-in.
export const TOTP_ROLES = ['admin', 'allotment', 'manager'];

export const User = mongoose.model('User', new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  // admin: everything, including users, rooms, settings and the full activity log.
  // allotment: the Allotment Officer. Approves requests and allots rooms at every location.
  // manager: a location manager. Sees bookings and the room board of their locations, checks guests in and out.
  role: { type: String, enum: ['admin', 'allotment', 'manager'], required: true },
  pwHash: { type: String, required: true },
  salt: { type: String, required: true },
  active: { type: Boolean, default: true },
  locations: { type: [String], default: [] }, // location managers only
  phone: { type: String, default: '' }, // WhatsApp number, 10 digits; managers get allotment messages on it
  lastLoginAt: { type: Date, default: null },
  mustChange: { type: Boolean, default: true },
  failed: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  lastFailedAt: { type: Date, default: null },
  // Authenticator app (required for admins). The secret is stored encrypted with DATA_KEY.
  totpOn: { type: Boolean, default: false },
  totpSecret: { type: String, default: '' },
  totpPending: { type: String, default: '' }, // during set-up, until the first code is confirmed
  totpLastStep: { type: Number, default: 0 }, // last code used, so a code works once only
}, { timestamps: true }));

// Sign-in sessions and captchas delete themselves when they expire (MongoDB TTL index).
const sessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});
export const Session = mongoose.model('Session', sessionSchema);

/** Wrong passwords for one account from one address ("username|ip"). Deletes itself an hour after the last one. */
export const LoginFail = mongoose.model('LoginFail', new mongoose.Schema({
  _id: String,
  n: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}));

/** Between the password and the authenticator code: a one-time, 5-minute pass (stored as a keyed hash). */
export const LoginTicket = mongoose.model('LoginTicket', new mongoose.Schema({
  _id: String,
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tries: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}));

export const Captcha = mongoose.model('Captcha', new mongoose.Schema({
  _id: String,
  answerHash: String,
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}));
