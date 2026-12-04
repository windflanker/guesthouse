// Six-digit codes from an authenticator app (RFC 6238 TOTP: SHA-1, 30-second steps), as used by
// Google Authenticator, Microsoft Authenticator and similar apps.
import crypto from 'node:crypto';
import QRCode from 'qrcode';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g).map((c) => B32[parseInt(c, 2)]).join('');
}

function fromBase32(text) {
  let bits = '';
  for (const ch of text.replace(/=+$/, '')) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromBase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}

/**
 * The time step the code belongs to, or null if it is wrong. One step either side is accepted for a phone
 * clock that is a little off. A step at or before `lastStep` is refused, so a code cannot be used twice.
 */
export function checkCode(secret, code, lastStep = 0, now = Date.now()) {
  const given = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return null;
  const step = Math.floor(now / 30000);
  for (const s of [step, step - 1, step + 1]) {
    if (s <= lastStep) continue;
    if (crypto.timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(given))) return s;
  }
  return null;
}

/** What the app needs, as a link and as a QR code picture. */
export async function setupDetails(secret, username) {
  const label = encodeURIComponent(`Officers' Guest House:${username}`);
  const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("Officers' Guest House")}&algorithm=SHA1&digits=6&period=30`;
  const svg = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return { secret, uri, svg };
}

export { codeAt as _codeAt };
