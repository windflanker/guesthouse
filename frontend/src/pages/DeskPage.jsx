import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, istToday, nightsBetween, plusDays, prettyDate, shortDate, stamp, validPhone } from '../api.js';
import StaffGate from '../components/StaffGate.jsx';
import { Dashboard } from './AdminPage.jsx';
import { Message, Notice, ROLE_TEXT, StatusTag, Table, Tabs, useAction } from '../components/ui.jsx';

export default function DeskPage() {
  return <StaffGate portal="manager">{(user, changePassword) => <Desk user={user} changePassword={changePassword} />}</StaffGate>;
}

const VIEWS = [['pending', 'Requests'], ['arrivals', 'Arrivals'], ['inhouse', 'In house'], ['departures', 'Departures'], ['upcoming', 'Upcoming']];

function Desk({ user, changePassword }) {
  const [tab, setTab] = useState('list');
  const [meta, setMeta] = useState(null);
  const [open, setOpen] = useState(null); // request number being viewed
  const [listF, setListF] = useState(LIST_START);
  useEffect(() => { api('GET', '/desk/meta').then(setMeta, () => {}); }, []);
  if (!meta) return <main className="wrap"><p className="muted">Loading…</p></main>;
  const show = (ref) => setOpen(ref);
  return (
    <main className="wrap">
      <div className="solid" style={{ padding: '.8rem 1.2rem' }}>
        <b>{ROLE_TEXT[meta.role]}</b>
        <span className="muted"> · {meta.canAllot ? 'all locations' : meta.locations.length ? meta.locations.join(', ') : 'no location assigned yet: ask the admin'}</span>
      </div>
      <Tabs tabs={[...(meta.canAllot ? [['dash', 'Dashboard']] : []), ['list', 'Bookings'], ['board', 'Room board'], ...(meta.canAllot ? [['new', 'New booking']] : []), ['account', 'Account']]} value={open ? '' : tab} onChange={(t) => { setOpen(null); setTab(t); }} />
      {open ? <Detail ref_={open} canAllot={meta.canAllot} onClose={() => setOpen(null)} />
        : tab === 'list' ? <List onOpen={show} meta={meta} f={listF} setF={setListF} />
        : tab === 'board' ? <Board meta={meta} onOpen={show} />
        : tab === 'new' ? <NewBooking meta={meta} onDone={show} />
        : tab === 'dash' ? <Dashboard />
        : (
          <div className="solid">
            <h2>Account</h2>
            <p className="muted">Signed in as {user.username} ({ROLE_TEXT[user.role]}). Locations: {meta.locations.join(', ') || 'none'}.</p>
            <button className="btn" type="button" onClick={changePassword}>Change password</button>
          </div>
        )}
    </main>
  );
}

// ---------- lists ----------
const LIST_START = { view: 'pending', q: '', from: '', to: '', location: '', page: 1 };

/** `f` is kept by the parent, so the list, its dates and its page are still there after opening a booking. */
function List({ onOpen, meta, f, setF }) {
  const [draft, setDraft] = useState(f);
  const [data, setData] = useState(null);
  const [run, busy, message, setMessage] = useAction();
  useEffect(() => {
    run(async () => {
      const p = new URLSearchParams(Object.entries({ ...f, page: String(f.page) }).filter(([, v]) => v));
      setData(await api('GET', `/desk/bookings?${p}`));
    });
  }, [f, run]);
  const searched = !!(f.q || f.from);
  const edit = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const submit = (e) => {
    e.preventDefault();
    if (!draft.from !== !draft.to) return setMessage({ kind: 'error', text: 'Choose both the From and the To date, or neither.' });
    setF({ ...f, q: draft.q.trim(), from: draft.from, to: draft.to, location: draft.location, page: 1 });
  };
  const goTo = (page) => setF({ ...f, page });
  const pager = data && data.pages > 1 && (
    <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: '.8rem' }}>
      <button className="btn small" type="button" disabled={busy || data.page <= 1} onClick={() => goTo(data.page - 1)}>‹ Previous</button>
      <span className="muted">Page {data.page} of {data.pages} · {data.total} bookings</span>
      <button className="btn small" type="button" disabled={busy || data.page >= data.pages} onClick={() => goTo(data.page + 1)}>Next ›</button>
    </div>
  );

  return (
    <>
      <Tabs tabs={VIEWS.map(([id, label]) => [id, label, data?.counts?.[id]])} value={searched ? '' : f.view}
        onChange={(v) => { setDraft({ ...LIST_START, location: f.location }); setF({ ...LIST_START, view: v, location: f.location }); }} />
      <div className="solid">
        <form className="toolbar" onSubmit={submit}>
          <div className="field grow"><label htmlFor="q">Search</label>
            <input id="q" value={draft.q} onChange={edit('q')} placeholder="Request number, name, mobile or unit" autoComplete="off" /></div>
          <div className="field"><label htmlFor="from">From</label><input id="from" type="date" value={draft.from} onChange={edit('from')} /></div>
          <div className="field"><label htmlFor="to">To</label><input id="to" type="date" value={draft.to} min={draft.from || undefined} onChange={edit('to')} /></div>
          {meta.locations.length > 1 && (
            <div className="field"><label htmlFor="loc">Location</label>
              <select id="loc" value={draft.location} onChange={edit('location')}>
                <option value="">All</option>{meta.locations.map((l) => <option key={l}>{l}</option>)}
              </select></div>
          )}
          <button className="btn primary" type="submit" disabled={busy}>Search</button>
          {searched && <button className="btn" type="button" onClick={() => { setDraft({ ...LIST_START, location: f.location }); setF({ ...LIST_START, location: f.location }); }}>Clear</button>}
        </form>
        {f.from && <p className="muted" style={{ marginTop: '.6rem' }}>All bookings with a night between {shortDate(f.from)} and {shortDate(f.to)}, any status, by check-in date.</p>}
      </div>
      <div className="solid">
        <Message message={message} />
        {data && (
          <Table heads={['Request', 'Guest', 'Location', 'Stay', 'Rooms', 'Status']} empty={!data.bookings.length}>
            {data.bookings.map((k) => (
              <tr key={k.ref} className="click" onClick={() => onOpen(k.ref)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(k.ref)}>
                <td><b>{k.ref}</b>{k.source === 'desk' && <div className="muted">by desk</div>}</td>
                <td>{k.rank} {k.name}<div className="muted">{k.unit || k.phone}</div></td>
                <td>{k.location}</td>
                <td className="num">{shortDate(k.checkin)} – {shortDate(k.checkout)}<div className="muted">{nightsBetween(k.checkin, k.checkout)} nights · {k.persons} pers</div></td>
                <td>{k.rooms?.length ? k.rooms.join(', ') : `${k.roomsWanted} wanted`}</td>
                <td><StatusTag status={k.status} /></td>
              </tr>
            ))}
          </Table>
        )}
        {pager}
      </div>
    </>
  );
}

// ---------- room board ----------
const STATE_TEXT = { free: 'Free', booked: 'Booked', occupied: 'Occupied', out: 'Out of service' };

function Board({ meta, onOpen }) {
  const [date, setDate] = useState(istToday());
  const [data, setData] = useState(null);
  const [run, busy, message] = useAction();
  useEffect(() => { run(async () => setData(await api('GET', `/desk/board?date=${date}`))); }, [date, run]);
  const groups = useMemo(() => meta.locations.map((l) => [l, (data?.rooms || []).filter((r) => r.location === l)]).filter(([, rs]) => rs.length), [data, meta]);
  const count = (s) => data?.rooms.filter((r) => r.state === s).length || 0;
  return (
    <div className="solid">
      <div className="toolbar" style={{ marginBottom: '1rem' }}>
        <button type="button" className="round" aria-label="Previous day" onClick={() => setDate(plusDays(date, -1))}>‹</button>
        <div className="field"><label htmlFor="bdate" className="sr">Date</label><input id="bdate" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
        <button type="button" className="round" aria-label="Next day" onClick={() => setDate(plusDays(date, 1))}>›</button>
        <button type="button" className="btn small" onClick={() => setDate(istToday())}>Today</button>
      </div>
      <h2>Night of {prettyDate(date)}</h2>
      <div className="legend-states">
        {Object.entries(STATE_TEXT).map(([s, t]) => <span key={s}><i className={`k-${s}`} />{t} {count(s)}</span>)}
      </div>
      <Message message={message} />
      {busy && !data && <p className="muted">Loading…</p>}
      {groups.map(([loc, rooms]) => (
        <section key={loc}>
          <div className="loc-head"><h3>{loc}</h3><span className="muted">{rooms.filter((r) => r.state === 'free').length} of {rooms.length} free</span></div>
          <div className="board">
            {rooms.map((r) => {
              const body = (
                <>
                  <small>{r.code}{r.vip && <span className="vip">VIP</span>}</small>
                  <b>{r.name}</b>
                  <small>{r.booking ? `${r.booking.name} · to ${shortDate(r.booking.checkout)}` : r.state === 'out' ? r.note || 'Out of service' : 'Free'}</small>
                </>
              );
              return r.booking
                ? <button key={r.id} type="button" className={`room ${r.state}`} onClick={() => onOpen(r.booking.ref)} title={`${STATE_TEXT[r.state]}: ${r.booking.ref}`}>{body}</button>
                : <div key={r.id} className={`room ${r.state}`} title={STATE_TEXT[r.state]}>{body}</div>;
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---------- room picker (shared by approval and desk booking) ----------
function RoomPicker({ rooms, value, onChange, prefer, max = Infinity }) {
  const [showAll, setShowAll] = useState(false);
  const locs = [...new Set(rooms.map((r) => r.location))].sort((a, b) => (a === prefer ? -1 : b === prefer ? 1 : 0));
  const shown = showAll || !locs.includes(prefer) ? locs : locs.filter((l) => l === prefer);
  // Never more rooms than the guest asked for.
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : value.length < max ? [...value, id] : value);
  if (!rooms.length) return <Notice kind="error">No room is free for these dates{prefer ? '' : ' at your locations'}.</Notice>;
  return (
    <>
      {shown.map((loc) => {
        const list = rooms.filter((r) => r.location === loc);
        return (
          <section key={loc}>
            <div className="loc-head"><h3>{loc}</h3><span className="muted">{list.length} free</span></div>
            <div className="board">
              {list.map((r) => (
                <button key={r.id} type="button" className="room" aria-pressed={value.includes(r.id)} disabled={!value.includes(r.id) && value.length >= max} onClick={() => toggle(r.id)}>
                  <small>{r.code}{r.vip && <span className="vip">VIP</span>}</small><b>{r.name}</b>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {prefer && locs.length > 1 && (
        <p style={{ marginTop: '.8rem' }}><button type="button" className="btn small" onClick={() => setShowAll(!showAll)}>{showAll ? `Only ${prefer}` : 'Show free rooms at other locations'}</button></p>
      )}
      {prefer && !locs.includes(prefer) && <Notice>No room is free at {prefer} for these dates.</Notice>}
    </>
  );
}

// ---------- one booking ----------
function Detail({ ref_, canAllot, onClose }) {
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState([]);
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [checkout, setCheckout] = useState('');
  const [popup, setPopup] = useState(null); // 'confirm' | 'regret'
  const [run, busy, message, setMessage] = useAction();

  const load = useCallback(() => run(async () => {
    const d = await api('GET', `/desk/bookings/${ref_}`);
    setData(d);
    setPicked(d.booking.rooms);
    setRemarks(d.booking.remarks || '');
    setCheckout(d.booking.checkout);
  }), [ref_, run]);
  useEffect(() => { load(); }, [load]);

  const act = (path, body, done, then) => run(async () => {
    await api('POST', `/desk/bookings/${ref_}/${path}`, body);
    await load();
    setMessage({ kind: 'ok', text: done });
    setReason('');
    if (then === 'list') onClose();
    else if (then) setPopup(then);
  });
  const save = (body, done) => run(async () => {
    await api('PATCH', `/desk/bookings/${ref_}`, body);
    await load();
    setMessage({ kind: 'ok', text: done });
  });

  if (!data) return <div className="solid"><Message message={message} /><button className="btn" type="button" onClick={onClose}>Back</button></div>;
  const k = data.booking;
  const live = ['pending', 'approved', 'checked_in'].includes(k.status) && k.checkout > data.today;
  const changed = picked.length && (picked.length !== k.rooms.length || picked.some((id, i) => id !== k.rooms[i]));
  return (
    <>
      <div className="solid">
        <div className="actions" style={{ justifyContent: 'space-between', marginBottom: '.6rem' }}>
          <button className="btn small" type="button" onClick={onClose}>‹ Back</button>
          <StatusTag status={k.status} />
        </div>
        <p className="eyebrow">Request number</p>
        <p className="ref">{k.ref}</p>
        <dl className="detail">
          <dt>Guest</dt><dd>{k.rank} {k.name}{k.serviceNo && ` (${k.serviceNo})`}</dd>
          <dt>Unit</dt><dd>{k.unit || '–'}</dd>
          {k.reference && <><dt>Reference</dt><dd>{k.reference}</dd></>}
          {k.guests?.length > 0 && <><dt>Guests</dt><dd><ol className="guest-list">{k.guests.map((g, i) => <li key={i}>{g.rank} {g.name} · {g.idType} <span className="mono">{g.idNumber}</span></li>)}</ol></dd></>}
          <dt>Mobile</dt><dd><a href={`tel:${k.phone}`}>{k.phone}</a>{k.email && <> · <a href={`mailto:${k.email}`}>{k.email}</a></>}</dd>
          <dt>Location asked</dt><dd>{k.location}</dd>
          <dt>Stay</dt><dd>{prettyDate(k.checkin)} to {prettyDate(k.checkout)} · {nightsBetween(k.checkin, k.checkout)} nights</dd>
          <dt>Rooms</dt><dd>{k.roomLabels?.length ? k.roomLabels.join(', ') : `${k.roomsWanted} wanted, none allotted`}</dd>
          <dt>Persons</dt><dd>{k.persons}</dd>
          <dt>Purpose</dt><dd>{k.purpose || '–'}</dd>
          {k.guestNote && <><dt>Guest note</dt><dd>{k.guestNote}</dd></>}
          <dt>Made</dt><dd>{stamp(k.createdAt)} {k.source === 'desk' ? `at the desk by ${k.createdBy}` : 'online'}</dd>
          {k.decidedBy && <><dt>Decided by</dt><dd>{k.decidedBy}, {stamp(k.decidedAt)}</dd></>}
          {k.checkedInBy && <><dt>Checked in</dt><dd>{stamp(k.checkedInAt)} by {k.checkedInBy}</dd></>}
          {k.checkedOutBy && <><dt>Checked out</dt><dd>{stamp(k.checkedOutAt)} by {k.checkedOutBy}</dd></>}
          {k.rejectReason && <><dt>Reject reason</dt><dd>{k.rejectReason}</dd></>}
          {k.cancelReason && <><dt>Cancel reason</dt><dd>{k.cancelReason} {k.cancelledBy && `(${k.cancelledBy})`}</dd></>}
          {k.message && <><dt>Message sent</dt><dd>{k.message}</dd></>}
        </dl>
        <Message message={message} />
        <div className="actions">
          {k.status === 'approved' && <button className="btn primary" type="button" disabled={busy || k.checkin > data.today} title={k.checkin > data.today ? `Check-in is on ${prettyDate(k.checkin)}` : ''}
            onClick={() => act('checkin', {}, 'Checked in.')}>Check in</button>}
          {k.status === 'checked_in' && <button className="btn primary" type="button" disabled={busy}
            onClick={() => window.confirm(k.checkout > data.today ? 'The guest is leaving early. Free the rooms from today?' : 'Check out this guest?') && act('checkout', {}, 'Checked out.')}>Check out</button>}
          {data.drafts && ['approved', 'checked_in'].includes(k.status) && <button className="btn" type="button" onClick={() => setPopup('confirm')}>Confirmation message</button>}
          {data.drafts && k.status === 'rejected' && <button className="btn" type="button" onClick={() => setPopup('regret')}>Regret message</button>}
        </div>
      </div>

      {live && !canAllot && k.status === 'pending' && (
        <div className="solid"><p className="muted">Waiting for the Allotment Officer to allot rooms.</p></div>
      )}

      {live && canAllot && (
        <div className="solid">
          <h2>{k.status === 'pending' ? 'Allot rooms and approve' : 'Change rooms'}</h2>
          <p className="muted">Wanted: {k.roomsWanted} room{k.roomsWanted === 1 ? '' : 's'}{k.location !== 'Any' && <> at {k.location}</>}. Chosen: {picked.length} of {k.roomsWanted}. Choose exactly {k.roomsWanted}; if not enough are free, reject with No rooms available. Rooms shown are free for every night of the stay.</p>
          <RoomPicker rooms={data.free}
            value={picked} onChange={setPicked} prefer={k.location === 'Any' ? null : k.location} max={k.roomsWanted} />
          <div className="actions" style={{ marginTop: '1rem' }}>
            <button className="btn primary" type="button" disabled={busy || picked.length !== k.roomsWanted || (k.status !== 'pending' && !changed)}
              onClick={() => act('approve', { rooms: picked }, k.status === 'pending' ? 'Approved. The rooms are held for this stay.' : 'Rooms changed.', k.status === 'pending' ? (data.drafts ? 'confirm-back' : 'list') : null)}>
              {k.status === 'pending' ? `Approve with ${picked.length} room${picked.length === 1 ? '' : 's'}` : 'Save room change'}
            </button>
          </div>
        </div>
      )}

      {live && (
        <div className="solid">
          <h2>{canAllot ? 'Dates and remarks' : 'Remarks'}</h2>
          <div className="row two">
            {canAllot && <div className="field"><label htmlFor="co">Check-out date</label>
              <input id="co" type="date" value={checkout} min={plusDays(k.checkin, 1)} onChange={(e) => setCheckout(e.target.value)} /></div>}
            <div className="field"><label htmlFor="rm">Staff remarks (not shown to the guest)</label>
              <input id="rm" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={500} /></div>
          </div>
          <button className="btn" type="button" disabled={busy || (checkout === k.checkout && remarks === (k.remarks || ''))}
            onClick={() => save(canAllot ? { checkout, remarks } : { remarks }, 'Saved.')}>Save</button>
        </div>
      )}

      {canAllot && ['pending', 'approved'].includes(k.status) && (
        <div className="solid">
          <h2>{k.status === 'pending' ? 'Reject or cancel' : 'Cancel booking'}</h2>
          <div className="field"><label htmlFor="why">Reason (the guest sees this)</label>
            <input id="why" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></div>
          <div className="actions">
            {k.status === 'pending' && <button className="btn" type="button" disabled={busy} onClick={() => window.confirm('Reject this request because no rooms are available?') && act('reject', { reason: 'No rooms are available for these dates.' }, 'Rejected: no rooms available.', 'regret')}>Reject: no rooms available</button>}
            {k.status === 'pending' && <button className="btn" type="button" disabled={busy || !reason.trim()} onClick={() => act('reject', { reason }, 'Rejected.')}>Reject with this reason</button>}
            <button className="btn" type="button" disabled={busy || !reason.trim()} onClick={() => window.confirm('Cancel this booking and free its rooms?') && act('cancel', { reason }, 'Cancelled.')}>Cancel booking</button>
          </div>
        </div>
      )}

      {/* After approving, the allotter goes back to the booking list once the confirmation pop-up is closed. */}
      {popup && data.drafts && <MessageBox kind={popup.replace('-back', '')} booking={k} drafts={data.drafts} onClose={(saved) => { setPopup(null); if (popup.endsWith('-back')) onClose(); else if (saved) load(); }} />}
    </>
  );
}

/** Turns a filled-in message back into standard wording: this booking's details become {tokens} again. */
function toTemplate(text, k, values) {
  let t = text;
  const swap = (value, token, once) => {
    if (!value) return;
    const rx = new RegExp(`(?<![\\w{])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w}])`, once ? '' : 'g');
    t = t.replace(rx, `{${token}}`);
  };
  // Longest values first, so a date is not broken up by the number of nights.
  for (const token of ['room_list', 'checkin', 'checkout', 'ref', 'name', 'location', 'rank']) swap(values[token], token, false);
  swap(values.rooms, 'rooms', true);
  swap(values.nights, 'nights', true);
  return t;
}

const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Pop-up with an editable message for the guest: copy it, send it by WhatsApp or SMS, and keep the wording if wanted. */
function MessageBox({ kind, booking: k, drafts, onClose }) {
  const [text, setText] = useState(k.message && kind === (k.status === 'rejected' ? 'regret' : 'confirm') ? k.message : drafts[kind]);
  const [keep, setKeep] = useState(false);
  const [template, setTemplate] = useState('');
  const [copied, setCopied] = useState('');
  const [mgrText, setMgrText] = useState(drafts.manager || "");
  const [step, setStep] = useState(0); // how many of the WhatsApp chats below have been opened
  const [run, busy, message] = useAction();
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  const values = {
    rank: k.rank || '', name: k.name, rooms: String(k.roomLabels?.length || k.roomsWanted), checkin: day(k.checkin), checkout: day(k.checkout),
    nights: String(nightsBetween(k.checkin, k.checkout)), location: k.location, ref: k.ref, room_list: (k.roomLabels || []).join(', '),
  };
  const tick = (on) => {
    setKeep(on);
    if (on) setTemplate(toTemplate(text, k, values));
  };
  const copy = async (what, label) => {
    try {
      await navigator.clipboard.writeText(what);
      setCopied(label);
    } catch {
      box.current?.select();
      setCopied('Press Ctrl+C to copy');
    }
  };
  const phone = k.phone.replace(/\D/g, '').slice(-10);
  const wa = (num, msg) => `https://wa.me/91${num}?text=${encodeURIComponent(msg)}`;
  // The guest first, then each manager with a number. A browser opens one chat per click, so this goes one at a time.
  const sends = [
    { label: `guest (${k.phone})`, url: wa(phone, text) },
    ...(kind === 'confirm' ? (drafts.managers || []).filter((m) => m.phone).map((m) => ({ label: `${m.username} (${m.phone})`, url: wa(m.phone, mgrText) })) : []),
  ];
  const noNumber = kind === 'confirm' ? (drafts.managers || []).filter((m) => !m.phone) : [];
  const record = () => api('POST', `/desk/bookings/${k.ref}/message`, { kind, text, ...(keep && { template }) });
  const sendNext = () => {
    const s = sends[step];
    window.open(s.url, '_blank', 'noopener');
    if (step === 0) run(record);
    setStep(step + 1);
  };
  const save = () => run(async () => {
    await record();
    onClose(true);
  });

  return (
    <div className="modal-back" role="presentation" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="mb-title">
        <h2 id="mb-title">{kind === 'confirm' ? 'Confirmation message' : 'Regret message (no rooms available)'}</h2>
        <p className="muted">Edit the message if needed, then copy it or send it to the guest. Saving it also shows it to the guest under "Check my request".</p>
        <div className="phone-line">
          <span>Mobile</span><b>{k.phone}</b>
          <button className="btn small" type="button" onClick={() => copy(k.phone, 'Mobile number copied')}>Copy number</button>
          <a className="btn small" href={`tel:${phone}`}>Call</a>
        </div>
        <div className="field"><label htmlFor="mb-text">Message</label>
          <textarea id="mb-text" ref={box} value={text} onChange={(e) => { setText(e.target.value); if (keep) setTemplate(toTemplate(e.target.value, k, values)); }} maxLength={1000} /></div>
        <div className="actions">
          <button className="btn" type="button" onClick={() => copy(text, 'Message copied')}>Copy message</button>
          <a className="btn" href={wa(phone, text)} target="_blank" rel="noopener noreferrer">WhatsApp guest only</a>
          <a className="btn" href={`sms:+91${phone}?body=${encodeURIComponent(text)}`}>SMS</a>
          {copied && <span className="muted" role="status">{copied}</span>}
        </div>
        {kind === 'confirm' && (
          <div className="field" style={{ marginTop: '1rem' }}>
            <label htmlFor="mb-mgr">Message to the location manager{(drafts.managers || []).length > 1 ? 's' : ''}: {(drafts.managers || []).map((m) => m.username).join(', ') || 'none for this location'}</label>
            <textarea id="mb-mgr" value={mgrText} onChange={(e) => setMgrText(e.target.value)} maxLength={1000} />
            {noNumber.length > 0 && <p className="muted">No WhatsApp number for {noNumber.map((m) => m.username).join(', ')}. An admin can add it in Admin &gt; Users.</p>}
          </div>
        )}
        <div className="send-all">
          {step < sends.length ? (
            <button className="btn primary" type="button" onClick={sendNext}>
              {step === 0 ? (sends.length > 1 ? `Send on WhatsApp to guest and manager (${sends.length} chats)` : 'Send on WhatsApp to guest') : `Next: WhatsApp ${sends[step].label}`}
            </button>
          ) : <span className="tag ok">All {sends.length} WhatsApp chat{sends.length === 1 ? '' : 's'} opened</span>}
          {step > 0 && step < sends.length && <span className="muted">Sent to {sends.slice(0, step).map((s) => s.label.split(' ')[0]).join(', ')}. Press Send in WhatsApp, then come back for the next.</span>}
        </div>
        <label className="check field" htmlFor="mb-keep" style={{ marginTop: '1rem' }}>
          <input type="checkbox" id="mb-keep" checked={keep} onChange={(e) => tick(e.target.checked)} />
          <span>Use this wording as the standard {kind === 'confirm' ? 'confirmation' : 'regret'} message from now on</span>
        </label>
        {keep && (
          <div className="field"><label htmlFor="mb-tpl">Standard wording (the parts in {'{ }'} are filled in for each guest)</label>
            <textarea id="mb-tpl" value={template} onChange={(e) => setTemplate(e.target.value)} maxLength={1000} />
            <p className="muted">Available: {drafts.tokens.map((t) => `{${t}}`).join(' ')}</p></div>
        )}
        <Message message={message} />
        <div className="actions">
          <button className="btn primary" type="button" disabled={busy || !text.trim() || (keep && !template.trim())} onClick={save}>Save and close</button>
          <button className="btn" type="button" onClick={() => onClose(false)}>Close without saving</button>
        </div>
      </div>
    </div>
  );
}

// ---------- booking made at the desk ----------
const blank = { rank: '', name: '', serviceNo: '', unit: '', phone: '', email: '', reference: '', purpose: '', persons: '1', remarks: '' };
const RANK_LIST = ["Gen","Lt Gen","Maj Gen","Brig","Col","Lt Col","Maj","Capt","Lt","Adm","V Adm","R Adm","Cmde","Capt (IN)","Cdr","Lt Cdr","Lt (IN)","S Lt","Air Chf Mshl","Air Mshl","AVM","Air Cmde","Gp Capt","Wg Cdr","Sqn Ldr","Flt Lt","Fg Offr","Mr","Mrs"];

function NewBooking({ meta, onDone }) {
  const today = istToday();
  const [checkin, setCheckin] = useState(today);
  const [checkout, setCheckout] = useState(plusDays(today, 1));
  const [free, setFree] = useState(null);
  const [picked, setPicked] = useState([]);
  const [form, setForm] = useState(blank);
  const [run, busy, message, setMessage] = useAction();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    setFree(null);
    setPicked([]);
    if (checkout <= checkin) return;
    api('GET', `/desk/free?checkin=${checkin}&checkout=${checkout}`).then((d) => setFree(d.rooms), (e) => setMessage({ kind: 'error', text: e.message }));
  }, [checkin, checkout, setMessage]);

  const submit = (ev) => {
    ev.preventDefault();
    if (!picked.length) return setMessage({ kind: 'error', text: 'Choose at least one room.' });
    if (picked.length > 10 && !window.confirm(`Block ${picked.length} rooms for this booking?`)) return;
    if (!validPhone(form.phone)) return setMessage({ kind: 'error', text: 'Please enter a valid 10-digit mobile number.' });
    const location = free.find((r) => r.id === picked[0]).location;
    run(async () => {
      const { ref } = await api('POST', '/desk/bookings', { ...form, persons: Number(form.persons) || 1, checkin, checkout, location, rooms: picked, roomsWanted: picked.length });
      onDone(ref);
    });
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="solid">
        <h2>Booking by phone or walk-in</h2>
        <p className="muted">A booking made here is approved at once with the rooms you choose. VIP rooms can be allotted only here or on approval.</p>
        <div className="row two">
          <div className="field"><label htmlFor="ci">Check-in</label><input id="ci" type="date" value={checkin} min={plusDays(today, -1)} onChange={(e) => e.target.value && setCheckin(e.target.value)} /></div>
          <div className="field"><label htmlFor="co2">Check-out</label><input id="co2" type="date" value={checkout} min={plusDays(checkin, 1)} onChange={(e) => e.target.value && setCheckout(e.target.value)} /></div>
        </div>
        {checkout <= checkin ? <Notice kind="error">Check-out must be after check-in.</Notice> : !free ? <p className="muted">Checking free rooms…</p> : <RoomPicker rooms={free} value={picked} onChange={setPicked} prefer={meta.locations.length === 1 ? meta.locations[0] : null} />}
      </div>
      <div className="solid">
        <h2>Guest</h2>
        <div className="row two">
          <div className="field"><label htmlFor="n-rank">Rank / appointment</label><input id="n-rank" list="rank-list" value={form.rank} onChange={set('rank')} maxLength={40} /><datalist id="rank-list">{RANK_LIST.map((r) => <option key={r} value={r} />)}</datalist></div>
          <div className="field"><label htmlFor="n-name">Full name</label><input id="n-name" value={form.name} onChange={set('name')} maxLength={80} /></div>
        </div>
        <div className="row two">
          <div className="field"><label htmlFor="n-phone">Mobile</label><input id="n-phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={14} /></div>
          <div className="field"><label htmlFor="n-unit">Unit / organisation</label><input id="n-unit" value={form.unit} onChange={set('unit')} maxLength={80} /></div>
        </div>
        <div className="row three">
          <div className="field"><label htmlFor="n-sno">Service number</label><input id="n-sno" value={form.serviceNo} onChange={set('serviceNo')} maxLength={30} /></div>
          <div className="field"><label htmlFor="n-email">Email</label><input id="n-email" type="email" value={form.email} onChange={set('email')} maxLength={120} /></div>
          <div className="field"><label htmlFor="n-pers">Persons</label><input id="n-pers" inputMode="numeric" value={form.persons} onChange={set('persons')} maxLength={4} /></div>
        </div>
        <div className="field"><label htmlFor="n-ref">Reference</label><input id="n-ref" value={form.reference} onChange={set('reference')} maxLength={120} /></div>
        <div className="field"><label htmlFor="n-rem">Staff remarks</label><input id="n-rem" value={form.remarks} onChange={set('remarks')} maxLength={500} /></div>
        <Message message={message} />
        <button className="btn primary" type="submit" disabled={busy || !picked.length}>Book {picked.length || ''} room{picked.length === 1 ? '' : 's'}</button>
      </div>
    </form>
  );
}
