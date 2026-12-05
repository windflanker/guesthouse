const BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:5000').replace(/\/$/, '') + '/api';

// The sign-in token lives in sessionStorage: it is gone when the tab is closed and is never shared with other sites.
let token = '';
try { token = sessionStorage.getItem('tg_token') || ''; } catch {}
export function setToken(value) {
  token = value || '';
  try { token ? sessionStorage.setItem('tg_token', token) : sessionStorage.removeItem('tg_token'); } catch {}
}

async function send(method, path, body) {
  try {
    return await fetch(BASE + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server. It may be waking up; please try again in a minute.');
  }
}

export async function api(method, path, body) {
  const res = await send(method, path, body);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function download(path, filename) {
  const res = await send('GET', path);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not prepare the file.');
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------- dates (India time) ----------
const asDate = (d) => new Date(d + 'T00:00:00Z');
export const prettyDate = (d) => asDate(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const longDate = (d) => asDate(d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const shortDate = (d) => asDate(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayName = (d) => asDate(d).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
export const dayNum = (d) => Number(d.slice(8, 10));
export const stamp = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });
export const istToday = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
export const plusDays = (d, n) => { const x = asDate(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const nightsBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000);
export const mondayOf = (d) => plusDays(d, -((asDate(d).getUTCDay() + 6) % 7));

export const STATUS_TEXT = {
  pending: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved',
  checked_in: 'Checked in', checked_out: 'Checked out', cancelled: 'Cancelled',
};
export const validPhone = (v) => /^(\+?91|0)?[6-9]\d{9}$/.test(String(v).replace(/[\s-]/g, ''));
