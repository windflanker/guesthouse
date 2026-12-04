import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { STATUS_TEXT, api, dayName, dayNum, mondayOf, plusDays, prettyDate, shortDate } from '../api.js';

export function Notice({ kind = '', children }) {
  if (!children) return null;
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

/** Runs an async action, tracking "busy" and the message to show. Returns [run, busy, message, setMessage]. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { kind, text }
  const run = useCallback(async (fn) => {
    setBusy(true);
    setMessage(null);
    try {
      return await fn();
    } catch (e) {
      setMessage({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }, []);
  return [run, busy, message, setMessage];
}
export const Message = ({ message }) => (message ? <Notice kind={message.kind}>{message.text}</Notice> : null);

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs no-print" role="tablist">
      {tabs.map(([id, label, count]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>
          {label}{count ? <span className="count">{count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function ThemeButton() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('tg-theme', dark ? 'dark' : 'light'); } catch {}
  }, [dark]);
  return <button type="button" className="btn small" onClick={() => setDark(!dark)}>{dark ? 'Light' : 'Dark'}</button>;
}

/** Floating glass header. */
export function Bar({ children }) {
  return (
    <header className="bar glass">
      <span className="name grow">Officers' Guest House</span>
      <ThemeButton />
      {children}
    </header>
  );
}

export const ROLE_TEXT = { admin: 'Admin', allotment: 'Allotment Officer', manager: 'Location manager', guest: 'Guest' };

export const StatusTag = ({ status }) => <span className={`status ${status}`}>{STATUS_TEXT[status] || status}</span>;

/**
 * Monday-to-Sunday strip, a week at a time. `enabled(date)` says which days can be picked;
 * `note(date)` gives the small text under a day.
 */
export function WeekStrip({ first, last, value, onPick, enabled = () => true, note = () => '', label = 'Date' }) {
  const [week, setWeek] = useState(() => mondayOf(value || first));
  useEffect(() => { if (value && (value < week || value > plusDays(week, 6))) setWeek(mondayOf(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const cells = useMemo(() => Array.from({ length: 7 }, (_, i) => plusDays(week, i)), [week]);
  return (
    <>
      <div className="week-nav">
        <button type="button" className="round" aria-label="Previous week" disabled={week <= mondayOf(first)} onClick={() => setWeek(plusDays(week, -7))}>‹</button>
        <span aria-live="polite">{shortDate(cells[0])} – {shortDate(cells[6])}</span>
        <button type="button" className="round" aria-label="Next week" disabled={plusDays(week, 7) > last} onClick={() => setWeek(plusDays(week, 7))}>›</button>
      </div>
      <div className="days" role="group" aria-label={label}>
        {cells.map((iso) => {
          const ok = iso >= first && iso <= last && enabled(iso);
          return (
            <button key={iso} type="button" className="day" disabled={!ok} aria-pressed={iso === value} aria-label={prettyDate(iso)} onClick={() => onPick(iso)}>
              <span className="dow">{dayName(iso).toUpperCase()}</span><span className="dnum">{dayNum(iso)}</span><span className="note">{note(iso)}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function Stepper({ value, min, max, onChange, label }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="round" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <b aria-live="polite">{value}</b>
      <button type="button" className="round" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

export const Table = ({ heads, children, empty }) => (
  <div className="scroll">
    <table>
      <thead><tr>{heads.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>{empty ? <tr><td colSpan={heads.length} className="muted">Nothing to show.</td></tr> : children}</tbody>
    </table>
  </div>
);

/** Password box with a Show / Hide button, so the person can check what they typed. */
export function PasswordInput(props) {
  const [shown, setShown] = useState(false);
  return (
    <div className="pw">
      <input {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
      <button type="button" className="pw-toggle" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}
        aria-controls={props.id} onClick={() => setShown(!shown)}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {shown && <path d="M4 4l16 16" />}
        </svg>
        <span>{shown ? 'Hide' : 'Show'}</span>
      </button>
    </div>
  );
}

/**
 * A drop-down drawn in the same frosted glass as the tiles. The browser's own list cannot be made see-through.
 * options: [{ value, label }] or groups [{ group, options: [{ value, label }] }].
 * onChange gets { target: { value } }, like a <select>, so the same handlers work.
 */
export function GlassSelect({ id, value, onChange, options, placeholder = 'Choose…', disabled = false, describedBy }) {
  const flat = options.flatMap((o) => (o.group ? o.options : [o]));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef(null);
  const list = useRef(null);
  const button = useRef(null);
  const current = flat.find((o) => o.value === value);
  // The list is drawn at page level (a glass tile cannot blur what lies behind a list inside it), placed under the button.
  const [place, setPlace] = useState(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    const put = () => {
      const r = button.current.getBoundingClientRect();
      const below = window.innerHeight - r.bottom;
      const up = below < 220 && r.top > below;
      setPlace({ left: r.left, width: r.width, ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), maxHeight: Math.max(160, Math.min(300, (up ? r.top : below) - 16)) });
    };
    put();
    window.addEventListener('resize', put);
    window.addEventListener('scroll', put, true);
    return () => { window.removeEventListener('resize', put); window.removeEventListener('scroll', put, true); };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!wrap.current?.contains(e.target) && !list.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('touchstart', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [open]);
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  const show = () => { setActive(Math.max(0, flat.findIndex((o) => o.value === value))); setOpen(true); };
  const pick = (o) => { onChange({ target: { value: o.value } }); setOpen(false); button.current?.focus(); };
  const key = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(flat.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(flat.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (flat[active]) pick(flat[active]); }
    else if (e.key.length === 1) {
      // Typing a letter jumps to the next option that starts with it.
      const ch = e.key.toLowerCase();
      const order = [...flat.keys()].map((k) => (k + active + 1) % flat.length);
      const hit = order.find((k) => String(flat[k].label).toLowerCase().startsWith(ch));
      if (hit !== undefined) setActive(hit);
    }
  };

  let n = -1;
  const item = (o) => {
    n += 1;
    const i = n;
    return (
      <li key={`o${i}`} id={`${id}-o${i}`} data-i={i} role="option" aria-selected={o.value === value}
        className={`gsel-opt${i === active ? ' active' : ''}${o.value === value ? ' chosen' : ''}`}
        onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(o)}>{o.label}</li>
    );
  };
  return (
    <div className={`gsel${open ? ' open' : ''}`} ref={wrap}>
      <button type="button" id={id} ref={button} className="gsel-btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={`${id}-list`} aria-describedby={describedBy} aria-activedescendant={open && active >= 0 ? `${id}-o${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={key}>
        <span className={current ? '' : 'gsel-ph'}>{current ? current.label : placeholder}</span>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && place && createPortal(
        <ul className="gsel-list" id={`${id}-list`} role="listbox" ref={list} style={place}>
          {options.map((o, gi) => (o.group ? [
            <li key={`g${gi}`} role="presentation" className="gsel-group">{o.group}</li>,
            ...o.options.map(item),
          ] : item(o)))}
        </ul>,
        document.body,
      )}
    </div>
  );
}

/**
 * The picture code (captcha). Returns [answer, reload, field]: send answer ({ captchaId, captchaText }) with the
 * form, call reload() after every attempt (each code works once), and draw field where the box should go.
 */
export function useCaptcha() {
  const [c, setC] = useState({ id: '', src: '', text: '', error: '' });
  const reload = useCallback(async () => {
    try {
      const r = await api('POST', '/auth/captcha');
      setC({ id: r.id, src: 'data:image/svg+xml;base64,' + btoa(r.svg), text: '', error: '' });
    } catch (e) {
      setC((x) => ({ ...x, error: e.message }));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const field = (
    <div className="field">
      <label htmlFor="captcha-code">Type the code shown below <span className="req" aria-hidden="true">*</span></label>
      <div className="captcha">
        {c.src && <img src={c.src} alt="Security code" width="220" height="70" />}
        <button className="btn small" type="button" onClick={reload}>New code</button>
      </div>
      {c.error && <Notice kind="error">{c.error}</Notice>}
      <input id="captcha-code" value={c.text} onChange={(e) => setC((x) => ({ ...x, text: e.target.value }))} autoComplete="off"
        autoCapitalize="characters" spellCheck={false} maxLength={8} required />
    </div>
  );
  return [{ captchaId: c.id, captchaText: c.text }, reload, field];
}
