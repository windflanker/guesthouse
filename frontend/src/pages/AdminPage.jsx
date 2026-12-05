import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, download, istToday, plusDays, shortDate, stamp } from '../api.js';
import StaffGate from '../components/StaffGate.jsx';
import { Message, ROLE_TEXT, Table, Tabs, useAction } from '../components/ui.jsx';

const TABS = [['dash', 'Dashboard'], ['rooms', 'Rooms'], ['users', 'Users'], ['settings', 'Settings'], ['emails', 'Emails'], ['audit', 'Activity log'], ['account', 'Account']];

export default function AdminPage() {
  return <StaffGate portal="admin">{(user, changePassword) => <Admin user={user} changePassword={changePassword} />}</StaffGate>;
}

function Admin({ user, changePassword }) {
  const [tab, setTab] = useState('dash');
  return (
    <main className="wrap">
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'dash' && <Dashboard />}
      {tab === 'rooms' && <Rooms />}
      {tab === 'users' && <Users />}
      {tab === 'settings' && <Settings />}
      {tab === 'emails' && <Emails />}
      {tab === 'audit' && <AuditLog />}
      {tab === 'account' && (
        <div className="solid">
          <h2>Account</h2>
          <p className="muted">Signed in as {user.username} ({ROLE_TEXT[user.role]}). The bookings desk is at <Link to="/manager">/manager</Link>.</p>
          <p>Authenticator app: <b>On</b>. Lost or changed your phone? Another admin can reset it under <b>Users</b>; you then set it up again at your next sign-in.</p>
          <button className="btn" type="button" onClick={changePassword}>Change password</button>
        </div>
      )}
    </main>
  );
}

// ---------- dashboard ----------
function Bars({ title, rows, max, value, text }) {
  return (
    <div className="solid">
      <h2>{title}</h2>
      {!rows.length ? <p className="muted">Nothing in this period.</p> : rows.map((r) => (
        <div className="bar-row" key={r.label ?? r.name}>
          <span>{r.label ?? r.name}</span>
          <div className="track"><div className="visited" style={{ width: `${Math.min(100, (value(r) / Math.max(1, max(r))) * 100)}%` }} /></div>
          <span className="val">{text(r)}</span>
        </div>
      ))}
    </div>
  );
}

const dow = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // Monday = 0
const monthStart = (d) => d.slice(0, 8) + '01';
const monthEnd = (d) => plusDays(monthStart(plusDays(monthStart(d), 32)), -1);

/** Quick periods for the dashboard, worked out from today (India time). */
function quickPeriods(today) {
  const lastMonth = plusDays(monthStart(today), -1);
  const monday = plusDays(today, -dow(today));
  return [
    ['This week', monday, plusDays(monday, 6)],
    ['This month', monthStart(today), monthEnd(today)],
    ['Last month', monthStart(lastMonth), lastMonth],
    ['Next 30 days', today, plusDays(today, 29)],
  ];
}

function Dashboard() {
  const today = istToday();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(monthEnd(today));
  const [s, setS] = useState(null);
  const [run, busy, message] = useAction();
  const load = (f = from, t = to) => run(async () => setS(await api('GET', `/admin/stats?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`)));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const quick = (f, t) => { setFrom(f); setTo(t); load(f, t); };

  const t = s?.totals;
  const kpis = t && [
    [`${t.occupancy}%`, 'Occupancy', 'Share of all room-nights in the period that were booked'],
    [t.rooms, 'Rooms in service', 'Rooms that can be allotted'],
    [t.bookings, 'Bookings', 'Approved stays with check-in in the period'],
    [t.pending, 'Pending decisions', 'Requests with check-in in the period, not yet decided'],
    [t.rejected, 'Rejected – no room', `Demand that could not be met · Cancelled: ${t.cancelled}`],
    [`${t.online} · ${t.desk}`, 'Website · Office', 'Requests made by guests online · bookings entered by the office'],
  ];
  const maxPurpose = Math.max(1, ...(s?.byPurpose || []).map((r) => r.n));
  return (
    <>
      <form className="solid" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <div className="actions" style={{ marginBottom: '.8rem' }}>
          {quickPeriods(today).map(([label, f, tt]) => (
            <button key={label} className={`btn small${s && s.from === f && s.to === tt ? ' primary' : ''}`} type="button" disabled={busy} onClick={() => quick(f, tt)}>{label}</button>
          ))}
        </div>
        <div className="toolbar">
          <div className="field"><label htmlFor="from">From</label><input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor="to">To</label><input id="to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
          <button className="btn primary" type="submit" disabled={busy}>Show</button>
          <button className="btn" type="button" disabled={busy} onClick={() => run(() => download(`/admin/export?from=${from}&to=${to}`, `guest-rooms-${from}-to-${to}.csv`))}>Download Excel (CSV)</button>
        </div>
      </form>
      <Message message={message} />
      {s && (
        <>
          <p className="muted period-note">Showing {shortDate(s.from)} – {shortDate(s.to)} {s.to.slice(0, 4)} · {s.days} days</p>
          <div className="kpis six">{kpis.map(([v, l, hint]) => <div className="kpi solid" key={l}><b>{v}</b><span className="kpi-name">{l}</span><span>{hint}</span></div>)}</div>
          <LocationOccupancy s={s} />
          <NightChart s={s} />
          <Bars title="Purpose of stay" rows={s.byPurpose} max={() => maxPurpose} value={(r) => r.n} text={(r) => r.n} />
        </>
      )}
    </>
  );
}

/** Occupancy per location for the whole period, or per week or month. */
function LocationOccupancy({ s }) {
  const [by, setBy] = useState('all');
  const rows = by === 'all' ? null : s.periods[by];
  return (
    <div className="solid">
      <div className="panel-head">
        <h2>Occupancy by location</h2>
        <Tabs tabs={[['all', 'Whole period'], ['week', 'Weekly'], ['month', 'Monthly']]} value={by} onChange={setBy} />
      </div>
      {!rows ? s.locations.map((r) => (
        <div className="bar-row" key={r.name}>
          <span>{r.name}</span>
          <div className="track"><div className="visited" style={{ width: `${Math.min(100, r.occupancy)}%` }} /></div>
          <span className="val">{r.occupancy}%</span>
        </div>
      )) : (
        <Table heads={[by === 'week' ? 'Week' : 'Month', ...s.locations.map((l) => l.name)]} empty={!rows.length}>
          {rows.map((p) => (
            <tr key={p.from}>
              <td className="num">{p.label}</td>
              {p.locations.map((l) => (
                <td key={l.name}>
                  <div className="cell-bar"><div className="track"><div className="visited" style={{ width: `${Math.min(100, l.occupancy)}%` }} /></div><b>{l.occupancy}%</b></div>
                  <span className="muted">{l.nights} of {l.capacity} room-nights</span>
                </td>
              ))}
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}

/** Line chart: rooms booked each night, dates along the bottom, hover for the exact figure. */
function NightChart({ s }) {
  const taken = new Map(s.byDay.map((d) => [d.label, d.n]));
  const total = s.totals.rooms || 1;
  const days = [];
  for (let d = s.from; d <= s.to; d = plusDays(d, 1)) days.push(d);
  const ref = useRef(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const H = 240, top = 12, bottom = 40, left = 30, right = 12;
  const plotW = Math.max(0, w - left - right), plotH = H - top - bottom;
  const x = (i) => left + (days.length > 1 ? (i / (days.length - 1)) * plotW : plotW / 2);
  const y = (n) => top + plotH - (n / total) * plotH;
  const pts = days.map((d, i) => [x(i), y(taken.get(d) || 0)]);
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px},${py}`).join('');
  const area = `${line}L${x(days.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const yTicks = [0, Math.round(total / 4), Math.round(total / 2), Math.round((3 * total) / 4), total];
  const every = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor(plotW / 48)))); // ~48px per date label
  const peak = days.reduce((m, d) => Math.max(m, taken.get(d) || 0), 0);

  function onMove(e) {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - left) / (plotW || 1)) * (days.length - 1));
    setHover(Math.min(days.length - 1, Math.max(0, i)));
  }
  const h = hover == null ? null : { d: days[hover], n: taken.get(days[hover]) || 0, px: pts[hover][0], py: pts[hover][1] };

  return (
    <div className="solid">
      <h2>Rooms booked each night</h2>
      <p className="muted">Rooms booked out of {total}, night by night. Busiest night: {peak} of {total}. Point at the line for a date.</p>
      <div className="night-chart" ref={ref}>
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label={`Rooms booked each night from ${shortDate(s.from)} to ${shortDate(s.to)}; busiest night ${peak} of ${total}`}
            onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
            {yTicks.map((t) => (
              <g key={t}>
                <line className="grid" x1={left} x2={w - right} y1={y(t)} y2={y(t)} />
                <text className="tick" x={left - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text>
              </g>
            ))}
            {days.map((d, i) => i % every === 0 && (
              <text key={d} className="tick" x={x(i)} y={H - bottom + 16} textAnchor="middle">
                {Number(d.slice(8))}
                {(i === 0 || d.slice(5, 7) !== days[i - every].slice(5, 7)) && <tspan x={x(i)} dy="1.2em">{shortDate(d).split(' ')[1]}</tspan>}
              </text>
            ))}
            <path className="area" d={area} />
            <path className="line" d={line} />
            {plotW / days.length >= 14 && pts.map(([px, py], i) => <circle key={days[i]} className="dot" cx={px} cy={py} r="3.5" />)}
            {h && (
              <g>
                <line className="cross" x1={h.px} x2={h.px} y1={top} y2={y(0)} />
                <circle className="dot on" cx={h.px} cy={h.py} r="5" />
              </g>
            )}
          </svg>
        )}
        {h && (
          <div className="chart-tip" style={{ left: Math.min(Math.max(h.px, 70), w - 70), top: Math.max(h.py - 52, 0) }}>
            <b>{shortDate(h.d)}</b> {h.n} of {total} rooms
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- rooms ----------
function Rooms() {
  const [data, setData] = useState(null);
  const [loc, setLoc] = useState('');
  const [edit, setEdit] = useState(null); // room being edited, or {} for a new one
  const [run, busy, message, setMessage] = useAction();
  const load = useCallback(() => run(async () => {
    const d = await api('GET', '/admin/rooms');
    setData(d);
    setLoc((l) => l || d.locations[0] || '');
  }), [run]);
  useEffect(() => { load(); }, [load]);

  const save = (ev) => {
    ev.preventDefault();
    run(async () => {
      const body = { code: edit.code, name: edit.name, location: edit.location, vip: !!edit.vip, active: edit.active !== false, note: edit.note || '' };
      if (edit.id) await api('PATCH', `/admin/rooms/${edit.id}`, body);
      else await api('POST', '/admin/rooms', body);
      setEdit(null);
      await load();
      setMessage({ kind: 'ok', text: 'Saved.' });
    });
  };
  const setE = (k) => (e) => setEdit((r) => ({ ...r, [k]: e.target.type === 'checkbox' ? (k === 'active' ? !e.target.checked : e.target.checked) : e.target.value }));
  if (!data) return <div className="solid"><Message message={message} /><p className="muted">Loading…</p></div>;
  const list = data.rooms.filter((r) => r.location === loc);
  return (
    <>
      <Tabs tabs={data.locations.map((l) => [l, l, data.rooms.filter((r) => r.location === l).length])} value={loc} onChange={(l) => { setLoc(l); setEdit(null); }} />
      {edit && (
        <form className="solid" onSubmit={save}>
          <h2>{edit.id ? `Edit ${edit.code}` : 'Add a room'}</h2>
          <div className="row three">
            <div className="field"><label htmlFor="r-code">Code</label><input id="r-code" value={edit.code || ''} onChange={setE('code')} maxLength={12} placeholder="TWG-56" /></div>
            <div className="field"><label htmlFor="r-name">Name</label><input id="r-name" value={edit.name || ''} onChange={setE('name')} maxLength={60} /></div>
            <div className="field"><label htmlFor="r-loc">Location</label><input id="r-loc" list="locs" value={edit.location || ''} onChange={setE('location')} maxLength={40} />
              <datalist id="locs">{data.locations.map((l) => <option key={l} value={l} />)}</datalist></div>
          </div>
          <div className="field"><label htmlFor="r-note">Note (shown on the room board, e.g. why it is out of service)</label><input id="r-note" value={edit.note || ''} onChange={setE('note')} maxLength={200} /></div>
          <label className="check field"><input type="checkbox" checked={!!edit.vip} onChange={setE('vip')} /><span>VIP room: allotted by staff only, never offered on the public page</span></label>
          <label className="check field"><input type="checkbox" checked={edit.active === false} onChange={setE('active')} /><span>Out of service: cannot be booked</span></label>
          <Message message={message} />
          <div className="actions"><button className="btn primary" type="submit" disabled={busy}>Save</button><button className="btn" type="button" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      <div className="solid">
        <div className="actions" style={{ justifyContent: 'space-between', marginBottom: '.6rem' }}>
          <h2>{loc}: {list.length} rooms</h2>
          <button className="btn small" type="button" onClick={() => setEdit({ location: loc, active: true })}>Add a room</button>
        </div>
        {!edit && <Message message={message} />}
        <Table heads={['Code', 'Name', 'Type', 'State', '']} empty={!list.length}>
          {list.map((r) => (
            <tr key={r.id}>
              <td className="num">{r.code}</td>
              <td>{r.name}{r.note && <div className="muted">{r.note}</div>}</td>
              <td>{r.vip ? <span className="tag ok">VIP</span> : 'Standard'}</td>
              <td>{r.active ? 'In service' : <span className="tag warn">Out of service</span>}</td>
              <td><button className="btn small" type="button" onClick={() => setEdit(r)}>Edit</button></td>
            </tr>
          ))}
        </Table>
      </div>
    </>
  );
}

// ---------- users ----------
function Users() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ username: '', role: 'manager', password: '', locations: [] });
  const [made, setMade] = useState(null); // standard accounts just created, with their one-time passwords
  const [editLoc, setEditLoc] = useState(null); // { id, locations }
  const [shown, setShown] = useState(null); // { username, phone, password }: a temporary password, shown once
  const [deleting, setDeleting] = useState(null); // { id, typed }
  const [run, busy, message, setMessage] = useAction();
  const load = useCallback(() => run(async () => setData(await api('GET', '/admin/users'))), [run]);
  useEffect(() => { load(); }, [load]);
  const change = (u, body, done) => run(async () => { await api('PATCH', `/admin/users/${u.id}`, body); await load(); setMessage({ kind: 'ok', text: done }); });
  const resetPassword = (u) => {
    if (!window.confirm(`Make a new temporary password for ${u.username}? Their current password stops working at once.`)) return;
    run(async () => {
      const r = await api('PATCH', `/admin/users/${u.id}`, { password: true });
      await load();
      setShown({ username: u.username, phone: u.phone, password: r.password });
    });
  };
  const remove = (u) => run(async () => {
    await api('DELETE', `/admin/users/${u.id}`);
    setDeleting(null);
    await load();
    setMessage({ kind: 'ok', text: `${u.username} deleted.` });
  });
  const create = (ev) => {
    ev.preventDefault();
    run(async () => {
      const r = await api('POST', '/admin/users', form);
      setForm({ username: '', role: 'manager', password: '', locations: [] });
      await load();
      if (r.password) setShown({ username: r.username, phone: '', password: r.password });
      else setMessage({ kind: 'ok', text: 'User created. They must change the password at first sign-in.' });
    });
  };
  const standard = () => run(async () => {
    const { created } = await api('POST', '/admin/users/standard');
    await load();
    if (!created.length) setMessage({ kind: 'ok', text: 'All standard accounts already exist.' });
    setMade(created.length ? created : null);
  });
  const toggle = (list, l) => (list.includes(l) ? list.filter((x) => x !== l) : [...list, l]);
  const missing = data && ['allotment', ...data.locations.map((l) => 'mgr.' + l.toLowerCase().match(/[a-z0-9]+/)[0])].filter((n) => !data.users.some((u) => u.username === n));

  return (
    <>
      {made && (
        <div className="solid">
          <h2>New accounts: note these passwords now</h2>
          <p className="muted">They are shown only once. Give each person their own username and temporary password; they must choose a new password at first sign-in at <b>/manager</b>.</p>
          <Table heads={['Username', 'Role', 'Location', 'Temporary password']}>
            {made.map((m) => <tr key={m.username}><td><b>{m.username}</b></td><td>{ROLE_TEXT[m.role]}</td><td>{m.locations.join(', ') || 'All'}</td><td className="num"><code>{m.password}</code></td></tr>)}
          </Table>
          <div className="actions no-print" style={{ marginTop: '.8rem' }}>
            <button className="btn" type="button" onClick={() => window.print()}>Print</button>
            <button className="btn primary" type="button" onClick={() => setMade(null)}>I have noted them</button>
          </div>
        </div>
      )}
      <div className="solid">
        <h2>Users</h2>
        <p className="muted">
          <b>Admin</b>: everything, including the full activity log. <b>Allotment Officer</b>: approves requests and allots rooms at every location.
          <b> Location manager</b>: sees the bookings and room board of their own location, checks guests in and out, adds remarks.
          Add each manager's <b>WhatsApp</b> number so the allotment message can be sent to them from the approval pop-up.
        </p>
        {missing?.length > 0 && (
          <p><button className="btn" type="button" disabled={busy} onClick={standard}>Create standard accounts ({missing.join(', ')})</button></p>
        )}
        <Message message={message} />
        {shown && <TempPassword {...shown} onDone={() => setShown(null)} />}
        {data && (
          <div className="user-cards">
            {data.users.map((u) => (
              <div className="user-card" key={u.id}>
                <div className="user-head">
                  <div><b>{u.username}</b>{u.id === data.me && <span className="muted"> (you)</span>}<div className="muted">{ROLE_TEXT[u.role] || u.role}</div></div>
                  {u.active ? <span className="tag">{u.mustChange ? 'Must change password' : 'Active'}</span> : <span className="tag warn">Disabled</span>}
                </div>
                <dl>
                <dt>Locations</dt>
                <dd>
                  {u.role !== 'manager' ? 'All' : editLoc?.id === u.id ? (
                    <>
                      <div className="chips">{data.locations.map((l) => (
                        <label key={l} className="chip check" style={{ margin: 0 }}><input type="checkbox" checked={editLoc.locations.includes(l)} onChange={() => setEditLoc({ ...editLoc, locations: toggle(editLoc.locations, l) })} />{l}</label>
                      ))}</div>
                      <div className="actions" style={{ marginTop: '.4rem' }}>
                        <button className="btn small" type="button" disabled={!editLoc.locations.length} onClick={() => { change(u, { locations: editLoc.locations }, 'Locations saved.'); setEditLoc(null); }}>Save</button>
                        <button className="btn small" type="button" onClick={() => setEditLoc(null)}>Cancel</button>
                      </div>
                    </>
                  ) : (
                    <>{u.locations.join(', ') || <span className="tag warn">None</span>} <button className="btn small" type="button" onClick={() => setEditLoc({ id: u.id, locations: u.locations })}>Change</button></>
                  )}
                </dd>
                <dt>WhatsApp</dt>
                <dd>{u.phone || (u.role === 'manager' ? <span className="tag warn">None</span> : <span className="muted">–</span>)} <button className="btn small" type="button" onClick={() => {
                  const p = window.prompt(`WhatsApp mobile number of ${u.username} (10 digits; leave empty to remove):`, u.phone || '');
                  if (p !== null) change(u, { phone: p }, 'Number saved.');
                }}>{u.phone ? 'Change' : 'Add'}</button></dd>
                <dt>Authenticator</dt>
                <dd>{u.totpOn ? 'On' : ['admin', 'allotment'].includes(u.role) ? <span className="tag warn">At next sign-in</span> : <span className="muted">–</span>}
                  {u.totpOn && u.id !== data.me && <> <button className="btn small" type="button" onClick={() => {
                    if (window.confirm(`Reset the authenticator app of ${u.username}? They will be signed out and must set it up again at their next sign-in. Do this only when you are sure it is really them (for example a lost phone).`)) change(u, { resetTotp: true }, 'Authenticator reset. They set it up again at their next sign-in.');
                  }}>Reset</button></>}</dd>
                <dt>Last sign-in</dt>
                <dd>{u.lastLoginAt ? stamp(u.lastLoginAt) : <span className="muted">Never</span>}</dd>
                </dl>
                <div className="actions">
                  <button className="btn small" type="button" disabled={busy} onClick={() => resetPassword(u)}>Reset password</button>
                  {u.id !== data.me && <button className="btn small" type="button" disabled={busy} onClick={() => change(u, { active: !u.active }, u.active ? 'Disabled.' : 'Enabled.')}>{u.active ? 'Disable' : 'Enable'}</button>}
                  {!u.active && u.id !== data.me && deleting?.id !== u.id && <button className="btn small danger" type="button" onClick={() => setDeleting({ id: u.id, typed: '' })}>Delete</button>}
                </div>
                {deleting?.id === u.id && (
                  <div className="notice error" style={{ marginTop: '.8rem', marginBottom: 0 }}>
                    <p style={{ marginTop: 0 }}>Delete <b>{u.username}</b> for good? This cannot be undone. Old bookings keep the name as text. Type the username to confirm.</p>
                    <div className="field"><input aria-label="Type the username to confirm" value={deleting.typed} onChange={(e) => setDeleting({ ...deleting, typed: e.target.value })} autoCapitalize="none" autoComplete="off" /></div>
                    <div className="actions">
                      <button className="btn small danger" type="button" disabled={busy || deleting.typed.trim().toLowerCase() !== u.username} onClick={() => remove(u)}>Delete for good</button>
                      <button className="btn small" type="button" onClick={() => setDeleting(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <form className="solid" onSubmit={create}>
        <h2>Add a user</h2>
        <div className="row three">
          <div className="field"><label htmlFor="u-name">Username</label><input id="u-name" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" autoComplete="off" /></div>
          <div className="field"><label htmlFor="u-role">Role</label>
            <select id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="manager">Location manager</option><option value="allotment">Allotment Officer</option><option value="admin">Admin</option>
            </select></div>
          <div className="field"><label htmlFor="u-pw">Temporary password (leave empty to have one made)</label><input id="u-pw" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></div>
        </div>
        {form.role === 'manager' && data && (
          <fieldset><legend>Locations this manager handles (at least one)</legend>
            <div className="chips">{data.locations.map((l) => (
              <label key={l} className="chip check" style={{ margin: 0 }}><input type="checkbox" checked={form.locations.includes(l)} onChange={() => setForm((f) => ({ ...f, locations: toggle(f.locations, l) }))} />{l}</label>
            ))}</div>
          </fieldset>
        )}
        <button className="btn primary" type="submit" disabled={busy}>Create user</button>
      </form>
    </>
  );
}

// ---------- settings ----------
function Settings() {
  const [s, setS] = useState(null);
  const [run, busy, message, setMessage] = useAction();
  useEffect(() => { run(async () => setS(await api('GET', '/admin/settings'))); }, [run]);
  if (!s) return <div className="solid"><Message message={message} /></div>;
  const num = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const save = (ev) => {
    ev.preventDefault();
    run(async () => {
      await api('PUT', '/admin/settings', { maxNights: Number(s.maxNights), advanceDays: Number(s.advanceDays), maxRooms: Number(s.maxRooms), officePhone: s.officePhone, msgConfirm: s.msgConfirm, msgRegret: s.msgRegret });
      setMessage({ kind: 'ok', text: 'Saved.' });
    });
  };
  return (
    <form className="solid" onSubmit={save}>
      <h2>Online request rules</h2>
      <p className="muted">These apply to the public page only. Staff can book any length and any room at the desk.</p>
      <div className="row three">
        <div className="field"><label htmlFor="s-n">Longest stay (nights)</label><input id="s-n" inputMode="numeric" value={s.maxNights} onChange={num('maxNights')} /></div>
        <div className="field"><label htmlFor="s-a">How far ahead (days)</label><input id="s-a" inputMode="numeric" value={s.advanceDays} onChange={num('advanceDays')} /></div>
        <div className="field"><label htmlFor="s-r">Rooms per request</label><input id="s-r" inputMode="numeric" value={s.maxRooms} onChange={num('maxRooms')} /></div>
      </div>
      <div className="field"><label htmlFor="s-p">Office phone shown to guests (optional)</label><input id="s-p" value={s.officePhone} onChange={num('officePhone')} maxLength={40} /></div>
      <h2 style={{ marginTop: '1.4rem' }}>Messages to guests</h2>
      <p className="muted">The standard wording offered in the pop-up when a request is approved, or rejected because no rooms are available. These are filled in for each guest: {'{rank} {name} {rooms} {checkin} {checkout} {nights} {location} {ref} {room_list}'}.</p>
      <div className="field"><label htmlFor="s-mc">Confirmation</label><textarea id="s-mc" value={s.msgConfirm} onChange={num('msgConfirm')} maxLength={1000} /></div>
      <div className="field"><label htmlFor="s-mr">Regret (no rooms available)</label><textarea id="s-mr" value={s.msgRegret} onChange={num('msgRegret')} maxLength={1000} /></div>
      <Message message={message} />
      <button className="btn primary" type="submit" disabled={busy}>Save</button>
    </form>
  );
}

function Emails() {
  const [d, setD] = useState(null);
  const [run, , message] = useAction();
  useEffect(() => { run(async () => setD(await api('GET', '/admin/emails'))); }, [run]);
  return (
    <div className="solid">
      <h2>Emails</h2>
      <Message message={message} />
      {d && <p className="muted">{d.sending ? `Email is on. New requests are copied to ${d.officeMail || 'nobody (OFFICE_MAIL not set)'}.` : 'Email is off. Guests see their status on the website under "Check my request". See the README to switch email on.'}</p>}
      {d && (
        <Table heads={['When', 'Request', 'To', 'Subject', 'Status']} empty={!d.emails.length}>
          {d.emails.map((m, i) => <tr key={i}><td>{stamp(m.at)}</td><td>{m.ref}</td><td>{m.to}</td><td>{m.subject}</td><td title={m.error}>{m.status}</td></tr>)}
        </Table>
      )}
    </div>
  );
}

const KINDS = [['', 'All actions'], ['booking', 'Bookings'], ['login', 'Sign-ins and passwords'], ['user', 'Users'], ['room', 'Rooms'], ['settings', 'Settings and exports']];

function AuditLog() {
  const blank = { username: '', role: '', location: '', kind: '', q: '', from: '', to: '' };
  const [f, setF] = useState(blank);
  const [d, setD] = useState(null);
  const [run, busy, message] = useAction();
  const query = (filters, extra = {}) => new URLSearchParams(Object.fromEntries(Object.entries({ ...filters, ...extra }).filter(([, v]) => v))).toString();
  const load = (filters = f) => run(async () => setD(await api('GET', `/admin/audit?${query(filters)}`)));
  const more = () => run(async () => {
    const next = await api('GET', `/admin/audit?${query(f, { before: d.entries[d.entries.length - 1].id })}`);
    setD({ ...d, entries: [...d.entries, ...next.entries], more: next.more });
  });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <form className="solid" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <h2>Activity log</h2>
        <p className="muted">Everything every user does: sign-ins, approvals, room allotments, check-ins and check-outs, cancellations, remarks, date changes, user, room and settings changes, and requests made online.</p>
        <div className="row four">
          <div className="field"><label htmlFor="a-user">User</label>
            <select id="a-user" value={f.username} onChange={set('username')}><option value="">Everyone</option>{d?.usernames?.map((u) => <option key={u}>{u}</option>)}</select></div>
          <div className="field"><label htmlFor="a-role">Role</label>
            <select id="a-role" value={f.role} onChange={set('role')}><option value="">All roles</option>{Object.entries(ROLE_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field"><label htmlFor="a-loc">Location</label>
            <select id="a-loc" value={f.location} onChange={set('location')}><option value="">All locations</option>{d?.locations?.map((l) => <option key={l}>{l}</option>)}</select></div>
          <div className="field"><label htmlFor="a-kind">Kind</label>
            <select id="a-kind" value={f.kind} onChange={set('kind')}>{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        </div>
        <div className="row three">
          <div className="field"><label htmlFor="a-q">Request number or text</label><input id="a-q" value={f.q} onChange={set('q')} autoComplete="off" /></div>
          <div className="field"><label htmlFor="a-from">From</label><input id="a-from" type="date" value={f.from} onChange={set('from')} /></div>
          <div className="field"><label htmlFor="a-to">To</label><input id="a-to" type="date" value={f.to} onChange={set('to')} /></div>
        </div>
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy}>Show</button>
          <button className="btn" type="button" disabled={busy} onClick={() => { setF(blank); load(blank); }}>Clear</button>
          <button className="btn" type="button" disabled={busy} onClick={() => run(() => download(`/admin/audit/export?${query(f)}`, 'activity-log.csv'))}>Download Excel (CSV)</button>
        </div>
      </form>
      <div className="solid">
        <Message message={message} />
        {d && (
          <Table heads={['When', 'User', 'Location', 'Action', 'Detail', 'From']} empty={!d.entries.length}>
            {d.entries.map((a) => (
              <tr key={a.id}>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{stamp(a.at)}</td>
                <td><b>{a.username}</b><div className="muted">{ROLE_TEXT[a.role] || ''}</div></td>
                <td>{a.location || '–'}</td>
                <td>{a.action}</td>
                <td>{a.detail}</td>
                <td className="muted">{a.ip}</td>
              </tr>
            ))}
          </Table>
        )}
        {d?.more && <p style={{ marginTop: '.8rem' }}><button className="btn" type="button" disabled={busy} onClick={more}>Show older</button></p>}
      </div>
    </>
  );
}

/** A new temporary password, shown once, with ways to pass it on. */
function TempPassword({ username, phone, password, onDone }) {
  const [copied, setCopied] = useState(false);
  const text = `Officers' Guest House staff sign-in: ${window.location.origin}/login\nUsername: ${username}\nTemporary password: ${password}\nYou will be asked to choose your own password at first sign-in.`;
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } };
  return (
    <div className="notice ok" role="status">
      <p style={{ marginTop: 0 }}>Temporary password for <b>{username}</b>. It is shown only now; they must change it at first sign-in.</p>
      <p className="temp-pw">{password}</p>
      <div className="actions">
        <button className="btn small" type="button" onClick={copy}>{copied ? 'Copied' : 'Copy message'}</button>
        <a className="btn small" href={`https://wa.me/${phone ? '91' + phone : ''}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
          {phone ? `Send on WhatsApp to ${phone}` : 'Send on WhatsApp'}
        </a>
        <button className="btn small primary" type="button" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
