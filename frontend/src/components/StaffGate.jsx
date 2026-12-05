import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setToken } from '../api.js';
import { Bar, Message, PasswordInput, useAction, useCaptcha } from './ui.jsx';

/**
 * Shows the sign-in form until a valid session exists, then renders the page.
 * The server enforces every permission; this only decides what to draw.
 */
export default function StaffGate({ portal, children }) {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [changing, setChanging] = useState(false);

  const refresh = useCallback(async () => {
    const me = await api('GET', '/auth/me').catch(() => ({}));
    setUser(me.username && (portal === 'manager' || me.role === 'admin') ? me : null);
  }, [portal]);
  useEffect(() => { refresh(); }, [refresh]);

  const navigate = useNavigate();
  const signOut = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    setToken('');
    setUser(null);
    navigate('/', { replace: true }); // back to the guest request page
  };

  const ready = user && !user.mustChange && !user.needsTotp && !changing;
  return (
    <>
      <Bar>{user && <button type="button" className="btn small" onClick={signOut}>Sign out</button>}</Bar>
      {user === undefined ? null
        : !user ? <main className="wrap narrow"><Login portal={portal} onDone={setUser} /></main>
        : user.mustChange || changing ? <main className="wrap narrow"><ChangePassword forced={user.mustChange} onCancel={() => setChanging(false)} onDone={() => { setChanging(false); refresh(); }} /></main>
        : !ready ? <main className="wrap narrow"><TotpSetup onDone={refresh} /></main>
        : children(user, () => setChanging(true))}
    </>
  );
}

function Login({ portal, onDone }) {
  const [form, setForm] = useState({ username: '', password: '' });
  const [answer, loadCaptcha, captchaField] = useCaptcha();
  const [run, busy, message, setMessage] = useAction();
  const [ticket, setTicket] = useState(''); // set after the password, while the authenticator code is asked
  const [code, setCode] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (ev) => {
    ev.preventDefault();
    run(async () => {
      try {
        const u = await api('POST', '/auth/login', { username: form.username, password: form.password, ...answer, portal });
        if (u.step === 'code') {
          setTicket(u.ticket);
          setCode('');
          setMessage(null);
          return;
        }
        setToken(u.token);
        onDone({ username: u.username, role: u.role, mustChange: u.mustChange, needsTotp: u.needsTotp });
      } catch (e) {
        setForm((f) => ({ ...f, password: '' }));
        await loadCaptcha(); // every code works once only
        throw e;
      }
    });
  };
  const sendCode = (ev) => {
    ev.preventDefault();
    run(async () => {
      try {
        const u = await api('POST', '/auth/login/code', { ticket, code });
        setToken(u.token);
        onDone({ username: u.username, role: u.role, mustChange: u.mustChange, needsTotp: u.needsTotp });
      } catch (e) {
        setCode('');
        if (/password again/.test(e.message)) { // the pass expired or too many wrong codes: start over
          setTicket('');
          setForm((f) => ({ ...f, password: '' }));
          await loadCaptcha();
        }
        throw e;
      }
    });
  };

  if (ticket) {
    return (
      <form className="glass" onSubmit={sendCode}>
        <h2>Authenticator code</h2>
        <p className="muted">Open the authenticator app on your phone and type the 6-digit code shown for <b>Officers' Guest House</b>.</p>
        <Message message={message} />
        <div className="field"><label htmlFor="otp">6-digit code</label>
          <input id="otp" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
            autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus className="num" /></div>
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy || code.length !== 6}>Sign in</button>
          <button className="btn" type="button" onClick={() => { setTicket(''); setForm((f) => ({ ...f, password: '' })); loadCaptcha(); }}>Back</button>
        </div>
      </form>
    );
  }

  return (
    <form className="glass" onSubmit={submit}>
      <h2>{portal === 'admin' ? 'Admin sign in' : 'Staff sign in'}</h2>
      <Message message={message} />
      <div className="field"><label htmlFor="username">Username</label>
        <input id="username" value={form.username} onChange={set('username')} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus /></div>
      <div className="field"><label htmlFor="password">Password</label>
        <PasswordInput id="password" value={form.password} onChange={set('password')} autoComplete="current-password" required /></div>
      {captchaField}
      <button className="btn primary block" type="submit" disabled={busy}>Sign in</button>
    </form>
  );
}

/** Admins must add this site to an authenticator app before they can continue. */
function TotpSetup({ onDone }) {
  const [setup, setSetup] = useState(null); // { secret, svg }
  const [code, setCode] = useState('');
  const [run, busy, message] = useAction();
  useEffect(() => { run(async () => setSetup(await api('POST', '/auth/totp/start'))); }, [run]);
  const confirm = (ev) => {
    ev.preventDefault();
    run(async () => {
      await api('POST', '/auth/totp/confirm', { code });
      onDone();
    });
  };
  return (
    <form className="glass" onSubmit={confirm}>
      <h2>Set up the authenticator app</h2>
      <p className="muted">Admin and Allotment Officer accounts need a second step at sign-in: a 6-digit code from an app on your phone. This is done once.</p>
      <ol className="steps">
        <li>Install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> on your phone (free).</li>
        <li>In the app, tap <b>+</b> and <b>Scan a QR code</b>, then scan this picture.</li>
        <li>Type the 6-digit code the app now shows for <b>Officers' Guest House</b>.</li>
      </ol>
      {setup && (
        <>
          <img className="qr" src={'data:image/svg+xml;base64,' + btoa(setup.svg)} alt="QR code to add Officers' Guest House to the authenticator app" width="200" height="200" />
          <p className="muted">Cannot scan? Choose <b>Enter a setup key</b> in the app and type: <code className="totp-key">{setup.secret.match(/.{1,4}/g).join(' ')}</code></p>
        </>
      )}
      <Message message={message} />
      <div className="field"><label htmlFor="otp-setup">6-digit code</label>
        <input id="otp-setup" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
          autoComplete="one-time-code" maxLength={6} required className="num" /></div>
      <button className="btn primary" type="submit" disabled={busy || !setup || code.length !== 6}>Confirm</button>
    </form>
  );
}

function ChangePassword({ forced, onDone, onCancel }) {
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const [run, busy, message, setMessage] = useAction();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = (ev) => {
    ev.preventDefault();
    if (form.next !== form.again) return setMessage({ kind: 'error', text: 'The two new passwords do not match.' });
    run(async () => {
      await api('POST', '/auth/password', { current: form.current, next: form.next });
      onDone();
    });
  };
  return (
    <form className="glass" onSubmit={submit}>
      <h2>Change password</h2>
      {forced && <p className="muted">You must set a new password before continuing.</p>}
      <Message message={message} />
      <div className="field"><label htmlFor="pw-current">Current password</label>
        <PasswordInput id="pw-current" value={form.current} onChange={set('current')} autoComplete="current-password" required autoFocus /></div>
      <div className="field"><label htmlFor="pw-next">New password (10+ characters, letters and numbers, no common words)</label>
        <PasswordInput id="pw-next" value={form.next} onChange={set('next')} autoComplete="new-password" minLength={10} required /></div>
      <div className="field"><label htmlFor="pw-again">New password again</label>
        <PasswordInput id="pw-again" value={form.again} onChange={set('again')} autoComplete="new-password" required /></div>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={busy}>Change password</button>
        {!forced && <button className="btn" type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
