import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, longDate, nightsBetween, plusDays, prettyDate, validPhone } from '../api.js';
import { Bar, GlassSelect, Message, Notice, StatusTag, Stepper, Tabs, WeekStrip, useAction, useCaptcha } from '../components/ui.jsx';

export default function GuestPage() {
  const [tab, setTab] = useState('book');
  return (
    <>
      <Bar />
      <main className="wrap">
        <section className="hero">
          <p className="eyebrow">MARATHA Offrs' Mess · DOMI</p>
          <h1>Request a guest room</h1>
        </section>
        <Tabs tabs={[['book', 'Request a room'], ['find', 'Check my request']]} value={tab} onChange={setTab} />
        {tab === 'book' ? <Book /> : <Find />}
      </main>
      <footer className="site-foot">
        <span>Officers' Guest House</span>
        <nav className="staff-links" aria-label="Staff sign in">
          <Link to="/login" title="Admin, Allotment Officer and location managers">Staff sign in</Link>
        </nav>
      </footer>
    </>
  );
}

const blank = { serviceNo: '', unit: '', phone: '', email: '', reference: '', purpose: '', guestNote: '' };
const blankGuest = { rank: '', name: '', idType: '', idNumber: '' };
const Req = () => <span className="req" aria-hidden="true"> *</span>;

function Book() {
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [checkin, setCheckin] = useState(null);
  const [nights, setNights] = useState(2);
  const [rooms, setRooms] = useState(0); // 0 until the guest chooses
  const [guests, setGuests] = useState([]);
  const [persons, setPersons] = useState(1);
  const [form, setForm] = useState(blank);
  const [consent, setConsent] = useState(false);
  const [answer, reloadCaptcha, captchaField] = useCaptcha();
  const [done, setDone] = useState(null);
  const [run, busy, message, setMessage] = useAction();

  useEffect(() => { api('GET', '/public/info').then(setInfo, (e) => setLoadError(e.message)); }, []);
  const checkout = checkin ? plusDays(checkin, nights) : null;

  // Rooms that may be asked for on the chosen dates (never more than the per-request limit).
  // The guest does not choose the location: the Allotment Officer decides it.
  const [avail, setAvail] = useState(null); // { key, max } once checked
  const availKey = checkin ? `${checkin}|${checkout}` : '';
  useEffect(() => {
    if (!availKey) return setAvail(null);
    let live = true;
    setAvail(null);
    api('GET', `/public/availability?checkin=${checkin}&checkout=${checkout}`)
      .then((a) => live && setAvail({ key: availKey, max: a.max }), (e) => live && setAvail({ key: availKey, max: 0, error: e.message }));
    return () => { live = false; };
  }, [availKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxRooms = avail?.key === availKey ? avail.max : null; // null while checking
  // If the new dates allow fewer rooms, the choice is cleared.
  useEffect(() => {
    if (maxRooms !== null && rooms > maxRooms) {
      setRooms(0);
      setGuests([]);
    }
  }, [maxRooms]); // eslint-disable-line react-hooks/exhaustive-deps


  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setGuest = (i, k) => (e) => setGuests((list) => list.map((g, j) => (j === i ? { ...g, [k]: e.target.value } : g)));
  const chooseRooms = (e) => {
    const n = Number(e.target.value);
    setRooms(n);
    setGuests((list) => Array.from({ length: n }, (_, i) => list[i] || { ...blankGuest }));
    if (persons < n) setPersons(n);
  };

  function problem() {
    if (!checkin) return 'Please choose the check-in date.';
    if (maxRooms === 0) return 'No rooms are available for these dates. Please choose other dates.';
    if (!rooms) return 'Please choose the number of rooms.';
    for (const [i, g] of guests.entries()) {
      const who = guests.length > 1 ? ` of guest ${i + 1}` : '';
      if (!g.rank) return `Please choose the rank${who}.`;
      if (g.name.trim().length < 2) return `Please enter the full name${who}.`;
      if (!g.idType) return `Please choose the photo ID${who}.`;
      const id = g.idNumber.replace(/[\s.]/g, '');
      if (g.idType === 'Aadhaar Card' ? !/^\d{12}$/.test(id) : !/^[A-Za-z0-9/-]{4,20}$/.test(id)) return g.idType === 'Aadhaar Card' ? `The Aadhaar number${who} must have 12 digits.` : `Please enter a valid ${g.idType} number${who}.`;
    }
    if (!form.unit.trim()) return 'Please enter the unit or organisation.';
    if (!validPhone(form.phone)) return 'Please enter a valid 10-digit mobile number.';
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) return 'Please enter a valid email address, or leave it empty.';
    if (!form.reference.trim()) return 'Please enter the reference.';
    if (!form.purpose) return 'Please choose the purpose of the visit.';
    if (!consent) return 'Please tick the declaration to continue.';
    if (!answer.captchaText.trim()) return 'Please type the security code shown in the picture.';
    return null;
  }

  const submit = (ev) => {
    ev.preventDefault();
    const p = problem();
    if (p) return setMessage({ kind: 'error', text: p });
    run(async () => {
      try {
        setDone(await api('POST', '/public/requests', { ...form, guests, checkin, checkout, roomsWanted: rooms, persons, consent: true, ...answer }));
        window.scrollTo({ top: 0 });
      } catch (e) {
        reloadCaptcha(); // every code works once only
        throw e;
      }
    });
  };

  if (done) {
    return (
      <RequestCard k={done} note={`Your request is received and is waiting for approval. You will receive the confirmation on WhatsApp once it is approved. Note the request number: with it and your mobile number you can check the status any time under "Check my request".${info.emailOn && form.email ? ` A copy has been emailed to ${form.email}.` : ''}`}>
        <button className="btn" type="button" onClick={() => window.location.reload()}>Make another request</button>
      </RequestCard>
    );
  }
  if (loadError) return <Notice kind="error">{loadError}</Notice>;
  if (!info) return <p className="muted" style={{ color: '#fff' }}>Loading…</p>;

  const last = plusDays(info.today, info.advanceDays);
  return (
    <form className="layout" onSubmit={submit} noValidate>
      <div>
        <section className="glass widget" aria-label="Your stay">
          <div>
            <p className="when">{checkin ? longDate(checkin) : 'Choose your check-in date'}</p>
            <div className="big" aria-live="polite"><span className="amount">{nights}</span><span className="unit">&nbsp;night{nights === 1 ? '' : 's'}</span></div>
            <p className="muted">{checkin ? <>Check-out <b>{prettyDate(checkout)}</b> by 1000h</> : `Up to ${info.maxNights} nights, up to ${info.advanceDays} days ahead`}</p>
          </div>
          <div className="widget-side">
            <div className="chips">
              <span className="chip">{rooms ? `${rooms} room${rooms === 1 ? '' : 's'}` : 'Rooms not chosen'}</span>
              <span className="chip">{persons} person{persons === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div className="week">
            <h2><span className="step">1</span>Check-in date</h2>
            <WeekStrip first={info.today} last={last} value={checkin} onPick={setCheckin} label="Check-in date" />
            <div style={{ marginTop: '1rem' }}>
              <label>Nights</label><Stepper value={nights} min={1} max={info.maxNights} onChange={setNights} label="nights" />
            </div>
          </div>
        </section>

        <div className="glass">
          <h2><span className="step">2</span>Rooms and guests</h2>
          <p className="muted">Fields marked <span className="req">*</span> are required. Give the details of one guest for each room.</p>
          <div className="row two">
            <div className="field"><label htmlFor="rooms">Number of rooms needed<Req /></label>
              <GlassSelect id="rooms" value={rooms || ''} onChange={chooseRooms} disabled={!maxRooms} describedBy={maxRooms === 0 ? 'rooms-note' : undefined}
                placeholder={!checkin ? 'Choose the check-in date first' : maxRooms === null ? 'Checking…' : maxRooms === 0 ? 'None available' : 'Choose…'}
                options={Array.from({ length: maxRooms || 0 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} />
              {maxRooms === 0 && <p id="rooms-note" className="field-note warn">{avail?.error || 'No rooms are available for these dates. Please choose other dates.'}</p>}
            </div>
            <div className="field"><label>Persons staying</label><Stepper value={persons} min={Math.max(1, rooms)} max={10} onChange={setPersons} label="persons" /></div>
          </div>
          {guests.map((g, i) => (
            <fieldset className="guest-block" key={i}>
              <legend>{guests.length > 1 ? `Guest ${i + 1} (room ${i + 1})${i === 0 ? ', main contact' : ''}` : 'Guest'}</legend>
              <div className="row two">
                <div className="field"><label htmlFor={`rank${i}`}>Rank<Req /></label>
                  <GlassSelect id={`rank${i}`} value={g.rank} onChange={setGuest(i, 'rank')}
                    options={info.ranks.map(([service, list]) => ({ group: service, options: list.map((r) => ({ value: r, label: r })) }))} /></div>
                <div className="field"><label htmlFor={`name${i}`}>Full name<Req /></label>
                  <input id={`name${i}`} value={g.name} onChange={setGuest(i, 'name')} autoComplete={i === 0 ? 'name' : 'off'} maxLength={80} required /></div>
              </div>
              <div className="row two">
                <div className="field"><label htmlFor={`idt${i}`}>Photo ID<Req /></label>
                  <GlassSelect id={`idt${i}`} value={g.idType} onChange={setGuest(i, 'idType')} options={info.idTypes.map((t) => ({ value: t, label: t }))} /></div>
                <div className="field"><label htmlFor={`idn${i}`}>{g.idType ? `${g.idType} number` : 'ID number'}<Req /></label>
                  <input id={`idn${i}`} value={g.idNumber} onChange={setGuest(i, 'idNumber')} autoComplete="off" spellCheck={false} maxLength={24} required
                    inputMode={g.idType === 'Aadhaar Card' ? 'numeric' : 'text'} placeholder={g.idType === 'Aadhaar Card' ? '12 digits' : ''} /></div>
              </div>
            </fieldset>
          ))}
        </div>

        <div className="glass">
          <h2><span className="step">3</span>Contact and reference</h2>
          <div className="row two">
            <div className="field"><label htmlFor="unit">Unit / organisation<Req /></label>
              <input id="unit" value={form.unit} onChange={set('unit')} maxLength={80} required /></div>
            <div className="field"><label htmlFor="serviceNo">Personal / service number (optional)</label>
              <input id="serviceNo" value={form.serviceNo} onChange={set('serviceNo')} maxLength={30} autoComplete="off" /></div>
          </div>
          <div className="row two">
            <div className="field"><label htmlFor="phone">Mobile number<Req /></label>
              <input id="phone" type="tel" inputMode="numeric" value={form.phone} onChange={set('phone')} autoComplete="tel" maxLength={14} required /></div>
            <div className="field"><label htmlFor="email">Email (optional{info.emailOn ? ', for updates' : ''})</label>
              <input id="email" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={120} /></div>
          </div>
          <div className="row two">
            <div className="field"><label htmlFor="reference">Reference<Req /></label>
              <input id="reference" value={form.reference} onChange={set('reference')} maxLength={120} required placeholder="Name and appointment of the person recommending" /></div>
            <div className="field"><label htmlFor="purpose">Purpose of visit<Req /></label>
              <GlassSelect id="purpose" value={form.purpose} onChange={set('purpose')} options={info.purposes.map((p) => ({ value: p, label: p }))} /></div>
          </div>
          <div className="field"><label htmlFor="guestNote">Anything the reception should know (optional)</label>
            <textarea id="guestNote" value={form.guestNote} onChange={set('guestNote')} maxLength={300} placeholder="Arrival time, family members, special needs" /></div>
        </div>
      </div>

      <aside className="glass summary">
        <h2>Your request</h2>
        <dl>
          <div className="line"><dt>Check-in</dt><dd>{checkin ? prettyDate(checkin) : 'Not chosen'}</dd></div>
          <div className="line"><dt>Check-out</dt><dd>{checkout ? <>{prettyDate(checkout)}, 1000h</> : '–'}</dd></div>
          <div className="line"><dt>Rooms</dt><dd className="num">{rooms || 'Not chosen'}</dd></div>
          <div className="line total"><dt>Nights</dt><dd className="num">{nights}</dd></div>
        </dl>
        <p className="muted">Rooms are allotted by the guest room office. Check-out time is 1000h. You will receive the confirmation on WhatsApp once your request is approved.{info.officePhone && ` Office: ${info.officePhone}.`}</p>
        <label className="check field" htmlFor="consent">
          <input type="checkbox" id="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I confirm the details are correct and agree that they may be used by the guest room office to manage this stay.</span>
        </label>
        {captchaField}
        <Message message={message} />
        <button className="btn primary block" type="submit" disabled={busy}>Send request</button>
      </aside>
    </form>
  );
}

/** A request as the guest sees it: after sending, and again under "Check my request". */
function RequestCard({ k, note, children }) {
  return (
    <div className="glass" style={{ maxWidth: 640 }}>
      <Notice kind="ok">{note}</Notice>
      <p className="eyebrow">Request number</p>
      <p className="ref">{k.ref}</p>
      <p><StatusTag status={k.status} /></p>
      <dl className="detail">
        <dt>Guest</dt><dd>{k.rank} {k.name}</dd>
        <dt>Check-in</dt><dd>{prettyDate(k.checkin)}</dd>
        <dt>Check-out</dt><dd>{prettyDate(k.checkout)}, 1000h ({nightsBetween(k.checkin, k.checkout)} nights)</dd>
        <dt>Rooms</dt><dd>{k.roomsWanted} requested</dd>
        <dt>Persons</dt><dd>{k.persons}</dd>
        {k.rejectReason && <><dt>Reason</dt><dd>{k.rejectReason}</dd></>}
        {k.cancelReason && <><dt>Reason</dt><dd>{k.cancelReason}</dd></>}
      </dl>
      {k.message && <div className="office-msg"><p className="eyebrow">Message from the guest room office</p><p>{k.message}</p></div>}
      <div className="actions no-print">
        <button className="btn" type="button" onClick={() => window.print()}>Print</button>
        {children}
      </div>
    </div>
  );
}

function Find() {
  const [form, setForm] = useState({ ref: '', phone: '' });
  const [found, setFound] = useState(null);
  const [run, busy, message, setMessage] = useAction();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (ev) => {
    ev.preventDefault();
    run(async () => setFound(await api('POST', '/public/status', form)));
  };
  const cancel = () => {
    if (!window.confirm('Cancel this request? This cannot be undone.')) return;
    run(async () => {
      setFound(await api('POST', '/public/cancel', form));
      setMessage({ kind: 'ok', text: 'Your request is cancelled.' });
    });
  };
  return (
    <div style={{ maxWidth: 640 }}>
      <form className="glass" onSubmit={submit} noValidate>
        <h2>Check my request</h2>
        <p className="muted">Enter the request number you were given and the mobile number used for the request.</p>
        <div className="row two">
          <div className="field"><label htmlFor="f-ref">Request number</label>
            <input id="f-ref" value={form.ref} onChange={set('ref')} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={14} placeholder="GH1205-ABC234" /></div>
          <div className="field"><label htmlFor="f-phone">Mobile number</label>
            <input id="f-phone" type="tel" inputMode="numeric" value={form.phone} onChange={set('phone')} autoComplete="tel" maxLength={14} /></div>
        </div>
        <Message message={message} />
        <button className="btn primary" type="submit" disabled={busy}>Check</button>
      </form>
      {found && (
        <RequestCard k={found}>
          {['pending', 'approved'].includes(found.status) && <button className="btn" type="button" disabled={busy} onClick={cancel}>Cancel this request</button>}
        </RequestCard>
      )}
    </div>
  );
}
