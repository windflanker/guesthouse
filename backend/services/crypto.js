import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config/env.js';

const scrypt = promisify(crypto.scrypt);

/** Keyed hash: session tokens and captcha answers. */
export const mac = (purpose, msg) => crypto.createHmac('sha256', `mac:${purpose}:${config.dataKey}`).update(msg).digest('hex');

const aesKey = () => crypto.createHash('sha256').update('enc:' + config.dataKey).digest();

export function seal(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed) {
  const raw = Buffer.from(sealed, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

export const hashPassword = async (password, salt) => (await scrypt(password, salt, 64)).toString('hex');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export const randomHex = (bytes) => crypto.randomBytes(bytes).toString('hex');

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const randomCode = (len, alphabet = CODE_ALPHABET) =>
  Array.from({ length: len }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
