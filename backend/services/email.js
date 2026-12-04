import nodemailer from 'nodemailer';
import { config, mailConfigured } from '../config/env.js';
import { EmailLog } from '../models/Misc.js';
import { escapeHtml as e, prettyDate } from './util.js';

const TITLES = {
  received: 'Request received',
  approved: 'Room confirmed',
  rejected: 'Request not approved',
  cancelled: 'Booking cancelled',
  office: 'New guest room request',
};

function render(kind, b) {
  const td = 'padding:7px 10px;border-bottom:1px solid #e3ddd3;text-align:left;font-size:14px';
  const row = (k, v) => `<tr><td style="${td};color:#6b5d4f">${k}</td><td style="${td}"><b>${e(v)}</b></td></tr>`;
  const lead = {
    received: 'Your request for a guest room has been received. You will hear once it is approved.',
    approved: 'Your guest room is confirmed. Please show the request number at the reception.',
    rejected: `Your request could not be approved${b.rejectReason ? `: ${e(b.rejectReason)}` : '.'}`,
    cancelled: `Your booking has been cancelled${b.cancelReason ? `: ${e(b.cancelReason)}` : '.'}`,
    office: `A new request was made online by ${e(b.rank)} ${e(b.name)} (${e(b.phone)}).`,
  }[kind];
  const rooms = b.roomLabels?.length ? b.roomLabels.join(', ') : `${b.roomsWanted} requested`;
  return `<div style="font-family:Segoe UI,Arial,sans-serif;color:#2a1d14;max-width:620px;margin:auto">
<div style="background:#6e1a1a;color:#fff;padding:16px 20px"><b style="font-size:18px">Officers' Guest House</b></div><div style="height:5px;background:#d9a531"></div>
<div style="padding:20px"><p>${kind === 'office' ? '' : `Dear ${e(b.rank)} ${e(b.name)},`}</p><p>${lead}</p>
<p style="font-size:13px;color:#6b5d4f;margin:16px 0 4px">REQUEST NUMBER</p>
<p style="font-size:24px;font-weight:700;letter-spacing:1px;margin:0;color:#6e1a1a">${e(b.ref)}</p>
<table style="border-collapse:collapse;width:100%;margin:12px 0">
${row('Location', b.location)}${row('Check-in', prettyDate(b.checkin))}${row('Check-out', prettyDate(b.checkout))}${row('Rooms', rooms)}${row('Persons', b.persons)}</table>
<p style="font-size:13px;color:#6b5d4f">See the latest status any time on the website under "Check my request", using the request number and your mobile number.</p>
</div></div>`;
}

/** Sends one of the notices when a mail service is set up, and records it either way. */
export async function notify(kind, b) {
  const to = kind === 'office' ? config.officeMail : b.email;
  if (!to || !mailConfigured()) return;
  const subject = `${TITLES[kind]}: ${b.ref} (${b.location})`;
  const html = render(kind, b);
  let status = 'sent';
  let error = '';
  try {
    if (config.gmailUser && config.gmailAppPassword) {
      const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: config.gmailUser, pass: config.gmailAppPassword }, connectionTimeout: 15000 });
      await transport.sendMail({ from: `Officers' Guest House <${config.gmailUser}>`, to, subject, html });
    } else {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.mailFrom, to: [to], subject, html }),
      });
      if (!res.ok) {
        status = 'failed';
        error = (await res.text()).slice(0, 300);
      }
    }
  } catch (err) {
    status = 'failed';
    error = String(err.message || err).slice(0, 300);
  }
  await EmailLog.create({ bookingRef: b.ref, to, subject, status, error });
}

export const notifyLater = (kind, b) => notify(kind, b).catch((err) => console.error('mail', err));
