import { createContext, useContext, useEffect, useState, useCallback, Fragment } from 'react';
import { Routes, Route, Navigate, Link, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  api, setToken, getToken, uploadPhoto, estimateKwh,
  WASTE_TYPES, EQUIPMENT_NOUN, STATUSES, STATUS_TEXT, DEFAULT_WATTS, USE_MOCK, PHOTO_UPLOAD_ENABLED, isXuEmail, XU_EMAIL_HINT,
} from './api.js';

const Auth = createContext(null);
const useAuth = () => useContext(Auth);

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Alert({ error }) {
  if (!error) return null;
  return (
    <div className="alert" role="alert">
      {error.message}
      {error.details && <ul>{[].concat(error.details).map((d, i) => <li key={i}>{typeof d === 'string' ? d : JSON.stringify(d)}</li>)}</ul>}
    </div>
  );
}
const STATUS_LABEL = { pending: 'Pending', verified: 'Verified', resolved: 'Resolved', rejected: 'Rejected' };
const Badge = ({ status }) => <span className={`badge ${status}`}>{STATUS_LABEL[status] || status}</span>;
const fmt = (d) => new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { dateStyle: 'medium' });
const fmtTime = (d) => new Date(d).toLocaleTimeString(undefined, { timeStyle: 'short' });
const kwh = (n) => `${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} kWh`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// <input type="datetime-local"> works in local time without a timezone.
const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Animates a number from 0 to its value (skipped when reduced motion is preferred).
function useCountUp(value, duration = 900) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  useEffect(() => {
    if (reducedMotion()) { setShown(value); return undefined; }
    const t0 = performance.now();
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      setShown(value * (1 - (1 - p) ** 3));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return shown;
}

function Protected({ admin, children }) {
  const { user, ready } = useAuth();
  if (!ready) return <div className="loader" aria-label="Loading" />;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/reports" replace />;
  return children;
}

const Toast = createContext(() => {});
const useToast = () => useContext(Toast);

const Dialog = createContext(() => Promise.resolve(null));
const useDialog = () => useContext(Dialog);

function DialogProvider({ children }) {
  const [d, setD] = useState(null);
  const [val, setVal] = useState('');
  const ask = useCallback((opts) => new Promise((resolve) => { setVal(opts.defaultValue || ''); setD({ ...opts, resolve }); }), []);
  const close = (result) => { d.resolve(result); setD(null); };
  useEffect(() => {
    if (!d) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { d.resolve(null); setD(null); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d]);
  return (
    <Dialog.Provider value={ask}>
      {children}
      {d && (
        <div className="modalback" onMouseDown={(e) => { if (e.target === e.currentTarget) close(null); }}>
          <form className="modal" role="dialog" aria-modal="true" onSubmit={(e) => { e.preventDefault(); close(d.input ? val.trim() : true); }}>
            <h3>{d.title}</h3>
            {d.message && <p>{d.message}</p>}
            {d.input && <input autoFocus required value={val} onChange={(e) => setVal(e.target.value)} onFocus={(e) => e.target.select()} />}
            <div className="modalbtns">
              <button type="button" onClick={() => close(null)}>Cancel</button>
              <button className={d.danger ? 'danger solid' : 'primary'}>{d.confirmText || 'Confirm'}</button>
            </div>
          </form>
        </div>
      )}
    </Dialog.Provider>
  );
}

function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, type = 'success') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, type }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
  }, []);
  return (
    <Toast.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((i) => <div key={i.id} className={`toast ${i.type}`}>{i.text}</div>)}
      </div>
    </Toast.Provider>
  );
}

function Bell() {
  const { user } = useAuth();
  const toast = useToast();
  const key = `notes_${user.id}`;
  const snapKey = `snap_${user.id}`;
  const [notes, setNotes] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } });
  const [open, setOpen] = useState(false);
  const admin = user.role === 'admin';
  useEffect(() => {
    let stop = false;
    async function check() {
      try {
        const res = await api.reports(admin ? { limit: 100 } : { mine: 'true', limit: 100 });
        const cur = Object.fromEntries(res.data.map((r) => [r.id, r.status]));
        let prev = null;
        try { prev = JSON.parse(localStorage.getItem(snapKey)); } catch { /* ignore */ }
        localStorage.setItem(snapKey, JSON.stringify(cur));
        if (!prev || stop) return;
        const fresh = [];
        for (const r of res.data) {
          if (!(r.id in prev)) {
            if (admin) fresh.push(`A new report has been submitted for Laboratory ${r.laboratoryCode}.`);
          } else if (prev[r.id] !== r.status && !admin) {
            fresh.push(`Your report for Laboratory ${r.laboratoryCode} has been marked as ${STATUS_LABEL[r.status] || r.status}.`);
          }
        }
        if (fresh.length) {
          const made = fresh.map((text) => ({ id: Date.now() + Math.random(), text, time: new Date().toISOString(), read: false }));
          setNotes((n) => { const next = [...made, ...n].slice(0, 30); localStorage.setItem(key, JSON.stringify(next)); return next; });
          toast(fresh[0], 'info');
        }
      } catch { /* ignore network errors */ }
    }
    check();
    const t = setInterval(check, 15000);
    return () => { stop = true; clearInterval(t); };
  }, [user.id, admin]); // eslint-disable-line react-hooks/exhaustive-deps
  const unread = notes.filter((n) => !n.read).length;
  function toggle() {
    if (!open) return setOpen(true);
    const next = notes.map((n) => ({ ...n, read: true }));
    setNotes(next); localStorage.setItem(key, JSON.stringify(next)); setOpen(false);
  }
  return (
    <div className="bellwrap">
      <button className={`bell ${unread ? 'ring' : ''}`} onClick={toggle} aria-label="Notifications">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
        {unread > 0 && <span className="count">{unread}</span>}
      </button>
      {open && (
        <div className="dropdown">
          <h4>Notifications</h4>
          {notes.length === 0 ? <p className="empty">You have no notifications at this time.</p> : notes.map((n) => (
            <div key={n.id} className={`note ${n.read ? '' : 'unread'}`}>{n.text}<small>{fmt(n.time)}</small></div>
          ))}
        </div>
      )}
    </div>
  );
}

function Nav() {
  const { user, logout } = useAuth();
  const tab = ({ isActive }) => (isActive ? 'tab active' : 'tab');
  return (
    <header className="nav">
      <Link to="/" className="brand"><img src="/logo.svg" alt="" />XU EcoLab</Link>
      {user ? (
        <nav className="menu">
          <NavLink end to="/reports" className={tab}>Reports</NavLink>
          <NavLink to="/dashboard" className={tab}>Energy Dashboard</NavLink>
          <NavLink to="/reports/new" className={tab}>Submit Report</NavLink>
          {user.role === 'admin' && <NavLink to="/laboratories" className={tab}>Laboratories</NavLink>}
          <Bell />
          <span className="who">
            <span className="avatar">{user.name.charAt(0).toUpperCase()}</span>
            <span className="whotext"><b>{user.name}</b><small>{user.role === 'admin' ? 'Administrator' : 'Reporter'}</small></span>
          </span>
          <button className="logout" onClick={logout}>Sign out</button>
        </nav>
      ) : (
        <nav className="authnav"><Link className="btn" to="/login">Sign in</Link><Link className="btn primary" to="/register">Create account</Link></nav>
      )}
    </header>
  );
}

function Hero() {
  return (
    <div className="hero">
      <div className="brandrow">
        <img className="xulogo" src="/xu-logo.png" alt="Xavier University - Ateneo de Cagayan" />
        <img className="herologo" src="/logo.svg" alt="XU EcoLab logo" />
      </div>
      <h1>XU EcoLab</h1>
      <p className="tag">Energy Waste Reporting System for the Computer Studies Laboratories</p>
      <p>
        Students and staff report computers, air conditioning units and lights that were left
        running in vacant laboratories. Laboratory technicians verify each report, and the system
        estimates the energy wasted so that the University can act where it matters most.
      </p>
      <div className="facts">
        <div><strong>SDG 13</strong><span>Climate Action, Target 13.3</span></div>
        <div><strong>Estimated kWh</strong><span>Rated watts × devices × hours</span></div>
        <div><strong>Verified</strong><span>Every report reviewed by a technician</span></div>
      </div>
      <ol className="steps">
        <li>Report the laboratory, equipment type, number of devices and how long they were left on.</li>
        <li>A laboratory technician inspects the laboratory and verifies or rejects the report.</li>
        <li>The report is resolved once the equipment has been switched off.</li>
      </ol>
    </div>
  );
}

function Aside() {
  return (
    <aside className="card side">
      <h3>Process</h3>
      <p>Submit a report, await verification by a laboratory technician, and follow its progress until it is resolved.</p>
      <h3>Statuses</h3>
      {STATUSES.map((s) => <p key={s} className="statusrow"><Badge status={s} /><span>{STATUS_TEXT[s]}</span></p>)}
      <h3>Energy estimate</h3>
      <p>Each report shows an estimate: rated watts per device × number of devices × hours left on ÷ 1,000. It is an estimate, not a meter reading. Photographs serve as evidence only.</p>
    </aside>
  );
}

// Six single-digit boxes for the emailed code. Typing moves to the next box,
// Backspace moves back, and pasting a whole code fills every box.
function CodeInput({ value, onChange, disabled, invalid }) {
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');
  const boxes = [];
  const focus = (i) => boxes[Math.max(0, Math.min(5, i))]?.focus();
  // Boxes fill left to right, so a digit typed past the end goes to the first empty box.
  function put(i, text) {
    const clean = text.replace(/\D/g, '');
    if (!clean) return;
    const at = Math.min(i, value.length);
    const next = clean.length === 1
      ? value.slice(0, at) + clean + value.slice(at + 1)
      : (value.slice(0, at) + clean).slice(0, 6);
    onChange(next);
    focus(clean.length === 1 ? at + 1 : next.length);
  }
  function key(i, e) {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (digits[i]) onChange(value.slice(0, i) + value.slice(i + 1));
      else if (i > 0) { onChange(value.slice(0, i - 1) + value.slice(i)); focus(i - 1); }
    } else if (e.key === 'ArrowLeft') focus(i - 1);
    else if (e.key === 'ArrowRight') focus(i + 1);
  }
  return (
    <div className={`codeboxes${invalid ? ' invalid' : ''}`} role="group" aria-label="Verification code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { boxes[i] = el; }}
          className={d ? 'filled' : ''}
          style={{ animationDelay: `${i * 60}ms` }}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          aria-label={`Digit ${i + 1}`}
          value={d}
          disabled={disabled}
          autoFocus={i === 0}
          onChange={(e) => put(i, e.target.value)}
          onPaste={(e) => { e.preventDefault(); put(0, e.clipboardData.getData('text')); }}
          onKeyDown={(e) => key(i, e)}
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// Counts down to a timestamp once per second.
function useSecondsLeft(until) {
  const calc = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const t = setInterval(() => setLeft(calc()), 1000);
    return () => clearInterval(t);
  }, [until]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

function VerifyStep({ challenge, onChallenge, onBack }) {
  const { signIn } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const expiresIn = useSecondsLeft(challenge.receivedAt + challenge.expiresInSeconds * 1000);
  const resendIn = useSecondsLeft(challenge.receivedAt + challenge.resendAvailableInSeconds * 1000);

  async function verify(value = code) {
    if (value.length !== 6 || busy) return;
    setError(null); setBusy(true);
    try {
      const res = await api.verifyCode({ challengeId: challenge.challengeId, code: value });
      await signIn(res.token);
      nav('/reports');
    } catch (err) {
      setError(err); setCode('');
      setBusy(false);
    }
  }
  async function resend() {
    setError(null); setResending(true);
    try {
      const res = await api.resendCode({ challengeId: challenge.challengeId });
      onChallenge({ ...res, receivedAt: Date.now() });
      setCode('');
      toast(res.message, 'success');
    } catch (err) { setError(err); } finally { setResending(false); }
  }
  function change(v) {
    setCode(v);
    if (v.length === 6) verify(v);
  }

  return (
    <form className="card narrow authcard verifycard" onSubmit={(e) => { e.preventDefault(); verify(); }}>
      <div className="mailicon" aria-hidden="true">
        <svg viewBox="0 0 48 48" width="48" height="48"><rect x="6" y="11" width="36" height="26" rx="4" /><path d="M7 13l17 13 17-13" /></svg>
      </div>
      <h2>Verify Your Identity</h2>
      <p className="sub">
        For your security, a 6-digit verification code has been sent to <strong>{challenge.email}</strong>.
        Please enter it below to complete your sign-in.
      </p>
      {challenge.demoCode && (
        <p className="democode">Demonstration mode: no email is sent. Your code is <strong>{challenge.demoCode}</strong>.</p>
      )}
      <Alert error={error} />
      <CodeInput value={code} onChange={change} disabled={busy || expiresIn === 0} invalid={Boolean(error)} key={challenge.expiresAt} />
      <p className={`expiry${expiresIn <= 60 ? ' soon' : ''}`}>
        {expiresIn > 0 ? <>The code expires in <strong>{mmss(expiresIn)}</strong>.</> : 'The code has expired. Please request a new code.'}
      </p>
      <button className="primary block" disabled={busy || code.length !== 6 || expiresIn === 0}>
        {busy && <span className="spin" />}Verify and sign in
      </button>
      <div className="verifyactions">
        <button type="button" className="linkbtn" onClick={resend}
          disabled={resending || resendIn > 0 || challenge.resendsRemaining <= 0}>
          {resending && <span className="spin" />}
          {challenge.resendsRemaining <= 0 ? 'No more codes can be sent' : resendIn > 0 ? `Resend code in ${mmss(resendIn)}` : 'Resend code'}
        </button>
        <button type="button" className="linkbtn" onClick={onBack}>Use a different account</button>
      </div>
      <p className="help center">Did not receive the email? Please check your spam or junk folder.</p>
    </form>
  );
}

function AuthForm({ mode }) {
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);
  const [touched, setTouched] = useState(false);
  const reg = mode === 'register';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const emailBad = touched && f.email.trim() !== '' && !isXuEmail(f.email);
  useEffect(() => { setChallenge(null); setError(null); }, [mode]);

  async function submit(e) {
    e.preventDefault();
    setTouched(true);
    if (!isXuEmail(f.email)) { setError({ message: 'Invalid email address', details: XU_EMAIL_HINT }); return; }
    setError(null); setBusy(true);
    try {
      const email = f.email.trim().toLowerCase();
      if (reg) await api.register({ ...f, email });
      const res = await api.login({ email, password: f.password });
      setChallenge({ ...res, receivedAt: Date.now() });
    } catch (err) { setError(err); } finally { setBusy(false); }
  }

  if (challenge) {
    return (
      <div className="split">
        <Hero />
        <VerifyStep challenge={challenge} onChallenge={setChallenge}
          onBack={() => { setChallenge(null); setF({ ...f, password: '' }); }} />
      </div>
    );
  }

  return (
    <div className="split">
      <Hero />
      <form className="card narrow authcard" onSubmit={submit} noValidate>
        <h2>{reg ? 'Create an Account' : 'Sign In'}</h2>
        <p className="sub">{reg
          ? 'Registration is open to Xavier University students, faculty, staff and laboratory technicians.'
          : 'Sign in with your Xavier University email address. A verification code will be sent to your inbox.'}</p>
        <Alert error={error} />
        {reg && <label>Full name<input required autoComplete="name" value={f.name} onChange={set('name')} /></label>}
        <label>University email address
          <input type="email" required autoComplete="email" placeholder="name@my.xu.edu.ph"
            className={emailBad ? 'bad' : ''} aria-invalid={emailBad}
            value={f.email} onChange={set('email')} onBlur={() => setTouched(true)} />
          <small className={`help${emailBad ? ' warn' : ''}`}>
            {emailBad ? 'Only @my.xu.edu.ph and @xu.edu.ph addresses are accepted.' : 'Students: @my.xu.edu.ph · Faculty, staff and laboratory technicians: @xu.edu.ph'}
          </small>
        </label>
        <label>Password<input type="password" required minLength={reg ? 8 : 1} autoComplete={reg ? 'new-password' : 'current-password'} value={f.password} onChange={set('password')} />
          {reg && <small className="help">Use at least 8 characters.</small>}
        </label>
        <button className="primary block" disabled={busy}>{busy && <span className="spin" />}{reg ? 'Create account and continue' : 'Continue'}</button>
        <p className="swap">{reg ? <>Already registered? <Link to="/login">Sign in</Link></> : <>Do not have an account? <Link to="/register">Create one</Link></>}</p>
      </form>
    </div>
  );
}

function SkeletonRows({ cols, rows = 4 }) {
  return Array.from({ length: rows }, (_, i) => (
    <tr key={i} className="skeleton">{Array.from({ length: cols }, (__, j) => <td key={j}><i /></td>)}</tr>
  ));
}

function Reports() {
  const { user } = useAuth();
  const [labs, setLabs] = useState([]);
  const [filters, setFilters] = useState({ status: '', wasteType: '', laboratoryCode: '', mine: '' });
  const [page, setPage] = useState(1);
  const [res, setRes] = useState({ data: [], total: 0, limit: 10 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  useEffect(() => { api.laboratories().then(setLabs).catch(() => {}); }, []);
  useEffect(() => {
    setLoading(true);
    api.reports({ ...filters, page, limit: 10 }).then(setRes).catch(setError).finally(() => setLoading(false));
  }, [filters, page]);
  const set = (k) => (e) => { setPage(1); setFilters({ ...filters, [k]: e.target.value }); };
  const pages = Math.max(1, Math.ceil(res.total / (res.limit || 10)));
  return (
    <div className="withSide">
      <section>
        <div className="pagehead">
          <h2>Energy Waste Reports</h2>
          <p className="sub">All reports of equipment left running in the Computer Studies laboratories.</p>
        </div>
        <Alert error={error} />
        <div className="filters">
          <select value={filters.status} onChange={set('status')} aria-label="Status">
            <option value="">All statuses</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select value={filters.wasteType} onChange={set('wasteType')} aria-label="Equipment type">
            <option value="">All equipment types</option>
            {Object.entries(WASTE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={filters.laboratoryCode} onChange={set('laboratoryCode')} aria-label="Laboratory">
            <option value="">All laboratories</option>
            {labs.map((l) => <option key={l.laboratoryCode} value={l.laboratoryCode}>{l.name}</option>)}
          </select>
          <select value={filters.mine} onChange={set('mine')} aria-label="Owner">
            <option value="">All reports</option><option value="true">My reports</option>
          </select>
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Laboratory</th><th>Equipment</th><th>Description</th><th className="num">Est. energy</th><th>Status</th><th>Submitted</th><th /></tr></thead>
            <tbody>
              {loading ? <SkeletonRows cols={7} /> : res.data.length === 0 ? (
                <tr><td colSpan={7} className="emptyrow">No reports match the selected filters.</td></tr>
              ) : res.data.map((r, i) => (
                <tr key={r.id} className="rowin" style={{ '--i': i }}>
                  <td><b>{r.laboratoryCode}</b></td>
                  <td className="equip">{WASTE_TYPES[r.wasteType]}<small className="dim">{plural(r.deviceCount, 'device', 'devices')} · {r.hoursLeftOn} h</small></td>
                  <td className="desc"><span className="clamp">{r.description}</span></td>
                  <td className="num">{r.energyEstimate ? kwh(r.energyEstimate.estimatedKwh) : '—'}</td>
                  <td><Badge status={r.status} /></td>
                  <td className="nowrap">{fmtDate(r.createdAt)}<small className="dim">{fmtTime(r.createdAt)}</small></td>
                  <td><Link className="rowlink" to={`/reports/${r.id}`}>{r.userId === user.id && r.status === 'pending' ? 'Manage' : 'View'}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </section>
      <Aside />
    </div>
  );
}

function SendAnimation({ lab, onDone }) {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (reducedMotion()) { setP(1); const t = setTimeout(onDone, 600); return () => clearTimeout(t); }
    const t0 = performance.now();
    let raf; let timer;
    const tick = (now) => {
      const v = Math.min(1, (now - t0) / 2400);
      setP(v);
      if (v < 1) raf = requestAnimationFrame(tick); else timer = setTimeout(onDone, 900);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const path = 'M90 200 C 190 10, 410 10, 510 150';
  return (
    <div className="sendfx" role="status">
      <div className="sendbox">
        <svg viewBox="0 0 600 260" className="sendsvg">
          <path d={path} className="trail" />
          <g className="from"><circle cx="90" cy="200" r="26" /><text x="90" y="206" textAnchor="middle">You</text></g>
          <g className="to">
            <circle className="pulse" cx="510" cy="150" r="30" />
            <circle className="dot" cx="510" cy="150" r="30" />
            <text x="510" y="156" textAnchor="middle">{lab}</text>
          </g>
          <g className="plane">
            <path d="M0 0 L-22 -11 L-14 0 L-22 11 Z" />
            <animateMotion dur="1.7s" begin="0.2s" fill="freeze" rotate="auto" path={path} />
          </g>
        </svg>
        <h3>{p < 1 ? 'Submitting your report…' : `Report submitted for Laboratory ${lab}`}</h3>
        <div className="sendbar"><i style={{ transform: `scaleX(${p})` }} /></div>
        <small>{Math.round(p * 100)}%</small>
      </div>
    </div>
  );
}

// Shows how the estimate is worked out, so nobody thinks it comes from the photo.
function EstimateBox({ wasteType, watts, source, deviceCount, hoursLeftOn, compact }) {
  const value = estimateKwh(watts, deviceCount, hoursLeftOn);
  const shown = useCountUp(value, 600);
  return (
    <div className={`estimate ${compact ? 'compact' : ''}`}>
      <div className="estval">
        <small>Estimated energy wasted</small>
        <strong>{kwh(Math.round(shown * 100) / 100)}</strong>
      </div>
      <div className="formula">
        <span>{watts ? watts.toLocaleString() : '—'} W</span><em>×</em><span>{plural(deviceCount || 0, 'device', 'devices')}</span><em>×</em><span>{hoursLeftOn || 0} h</span><em>÷</em><span>1,000</span>
      </div>
      <p className="estnote">
        {source === 'laboratory'
          ? `Uses the rated power recorded for this laboratory's ${EQUIPMENT_NOUN[wasteType]}.`
          : `Uses a typical rated power for ${EQUIPMENT_NOUN[wasteType]}, as no nameplate value has been recorded for this laboratory.`}
        {' '}This is an estimate, not a meter reading. The photograph serves as supporting evidence only and is not used in the calculation.
      </p>
    </div>
  );
}

function ReportForm({ edit }) {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [labs, setLabs] = useState([]);
  const [f, setF] = useState({ laboratoryCode: '', wasteType: 'pc_monitor', description: '', photoUrl: '', deviceCount: '1', hoursLeftOn: '1', observedAt: toLocalInput() });
  const [watts, setWatts] = useState(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.laboratories().then(setLabs).catch(setError);
    if (edit) {
      api.report(id).then((r) => setF({
        laboratoryCode: r.laboratoryCode, wasteType: r.wasteType, description: r.description, photoUrl: r.photoUrl || '',
        deviceCount: String(r.deviceCount), hoursLeftOn: String(r.hoursLeftOn), observedAt: toLocalInput(r.observedAt),
      })).catch(setError);
    }
  }, [edit, id]);
  useEffect(() => {
    if (!f.laboratoryCode) { setWatts(null); return; }
    api.wattages(f.laboratoryCode)
      .then((w) => setWatts(Object.fromEntries(w.wattsPerDevice.map((x) => [x.wasteType, x]))))
      .catch(() => setWatts(null));
  }, [f.laboratoryCode]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const w = (watts && watts[f.wasteType]) || { watts: DEFAULT_WATTS[f.wasteType], source: 'default' };
  // Cloudinary's free plan accepts images up to 10 MB; check before uploading.
  function pickPhoto(e) {
    const picked = e.target.files[0] || null;
    setError(null);
    if (picked && !picked.type.startsWith('image/')) {
      setError(new Error('Please choose an image file (JPG, PNG or WebP).')); e.target.value = ''; setFile(null); return;
    }
    if (picked && picked.size > 10 * 1024 * 1024) {
      setError(new Error('The photograph must be 10 MB or smaller.')); e.target.value = ''; setFile(null); return;
    }
    setFile(picked);
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const body = {
        laboratoryCode: f.laboratoryCode,
        wasteType: f.wasteType,
        description: f.description,
        photoUrl: f.photoUrl,
        deviceCount: Number(f.deviceCount),
        hoursLeftOn: Number(f.hoursLeftOn),
        observedAt: new Date(f.observedAt).toISOString(),
      };
      if (file) { setBusy('photo'); body.photoUrl = await uploadPhoto(file); setBusy(true); }
      if (!body.photoUrl) delete body.photoUrl;
      const saved = edit ? await api.updateReport(id, body) : await api.createReport(body);
      if (edit) { toast('The report has been updated.'); nav(`/reports/${saved.id || id}`); }
      else setSending({ code: body.laboratoryCode, id: saved.id });
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return (
    <>
      {sending && <SendAnimation lab={sending.code} onDone={() => { toast('Your report has been submitted.'); nav(`/reports/${sending.id}`); }} />}
      <form className="card narrow reportform" onSubmit={submit}>
        <div className="full">
          <h2>{edit ? 'Edit Report' : 'Submit an Energy Waste Report'}</h2>
          <p className="sub">Describe equipment that was left running in a vacant laboratory. All fields are required unless marked optional.</p>
        </div>
        <Alert error={error} />
        <label>Laboratory
          <select required value={f.laboratoryCode} onChange={set('laboratoryCode')}>
            <option value="">Select a laboratory</option>
            {labs.map((l) => <option key={l.laboratoryCode} value={l.laboratoryCode}>{l.laboratoryCode} – {l.name}</option>)}
          </select>
        </label>
        <label>Equipment type
          <select value={f.wasteType} onChange={set('wasteType')}>
            {Object.entries(WASTE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Number of devices left on
          <input type="number" required min={1} max={100} step={1} value={f.deviceCount} onChange={set('deviceCount')} />
        </label>
        <label>Estimated hours left on
          <input type="number" required min={0.25} max={72} step={0.25} value={f.hoursLeftOn} onChange={set('hoursLeftOn')} />
          <small className="help">For example, from the end of the last class until the time observed.</small>
        </label>
        <label>Date and time observed
          <input type="datetime-local" required max={toLocalInput()} value={f.observedAt} onChange={set('observedAt')} />
        </label>
        <label>Photograph (optional)
          <input type="file" accept="image/*" disabled={!PHOTO_UPLOAD_ENABLED} onChange={pickPhoto} />
          {!PHOTO_UPLOAD_ENABLED && <small className="help">Photo upload is not configured. You can still submit a report without a photo.</small>}
          <small className="help">Serves as supporting evidence for the technician only.</small>
        </label>
        <label className="full">Description
          <textarea required minLength={5} maxLength={500} rows={3} value={f.description} onChange={set('description')}
            placeholder="For example: Ten workstations and their monitors remained powered on after the 4:30 PM class." />
        </label>
        {f.photoUrl && !file && <img className="thumb full" src={f.photoUrl} alt="Current evidence" />}
        <div className="full">
          <EstimateBox wasteType={f.wasteType} watts={w.watts} source={w.source} deviceCount={Number(f.deviceCount)} hoursLeftOn={Number(f.hoursLeftOn)} compact />
        </div>
        <button className="primary" disabled={busy}>{busy && <span className="spin" />}{busy === 'photo' ? 'Uploading photograph…' : busy ? 'Saving…' : edit ? 'Save changes' : 'Submit report'}</button>
      </form>
    </>
  );
}

function ReportDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const ask = useDialog();
  const [r, setR] = useState(null);
  const [hist, setHist] = useState([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    api.report(id).then(setR).catch(setError);
    api.history(id).then((h) => setHist(Array.isArray(h) ? h : h.data || [])).catch(() => {});
  }, [id]);
  useEffect(load, [load]);
  if (!r) return error ? <><Alert error={error} /><Link className="backlink" to="/reports">← Back to reports</Link></> : <div className="loader" aria-label="Loading" />;
  const own = r.userId === user.id;
  const actions = r.status === 'pending'
    ? [['verified', 'Verify report', 'primary'], ['rejected', 'Reject report', 'danger']]
    : r.status === 'verified' ? [['resolved', 'Mark as resolved', 'primary']] : [];
  async function remove() {
    if (!(await ask({ title: 'Delete report', message: 'This report and its status history will be permanently deleted. This action cannot be undone.', danger: true, confirmText: 'Delete' }))) return;
    try { await api.deleteReport(id); toast('The report has been deleted.'); nav('/reports'); } catch (err) { setError(err); }
  }
  async function change(status) {
    setError(null);
    if (note.trim().length < 3) { setError(new Error('Please enter a note of at least 3 characters before changing the status.')); return; }
    try { await api.changeStatus(id, { status, note }); toast(`The report has been marked as ${STATUS_LABEL[status]}.`); setNote(''); load(); } catch (err) { setError(err); }
  }
  const e = r.energyEstimate || { wattsPerDevice: DEFAULT_WATTS[r.wasteType], wattsSource: 'default' };
  return (
    <section className="card detail">
      <Link className="backlink" to="/reports">← Back to reports</Link>
      <div className="detailhead">
        <div>
          <p className="eyebrow">Report #{r.id}</p>
          <h2>Laboratory {r.laboratoryCode} <Badge status={r.status} /></h2>
          <p className="sub">{WASTE_TYPES[r.wasteType]} · observed {fmt(r.observedAt)} · submitted {fmt(r.createdAt)}</p>
        </div>
        <div className="actions">
          {own && r.status === 'pending' && <Link className="btn" to={`/reports/${id}/edit`}>Edit</Link>}
          {(user.role === 'admin' || (own && r.status === 'pending')) && <button className="danger" onClick={remove}>Delete</button>}
        </div>
      </div>
      <Alert error={error} />
      <div className="detailgrid">
        <div>
          <h3>Description</h3>
          <p>{r.description}</p>
          <dl className="facts2">
            <div><dt>Devices left on</dt><dd>{r.deviceCount}</dd></div>
            <div><dt>Hours left on</dt><dd>{r.hoursLeftOn}</dd></div>
            <div><dt>Rated power per device</dt><dd>{e.wattsPerDevice.toLocaleString()} W</dd></div>
          </dl>
          {r.photoUrl && (
            <figure className="evidence">
              <img className="photo" src={r.photoUrl} alt="Evidence submitted with the report" />
              <figcaption>Photographic evidence. It is not used to calculate energy.</figcaption>
            </figure>
          )}
        </div>
        <EstimateBox wasteType={r.wasteType} watts={e.wattsPerDevice} source={e.wattsSource} deviceCount={r.deviceCount} hoursLeftOn={r.hoursLeftOn} />
      </div>
      {r.status === 'pending' && <p className="hint">This estimate is added to the Energy Dashboard totals once a laboratory technician verifies the report.</p>}
      {user.role === 'admin' && actions.length > 0 && (
        <div className="statusForm">
          <label>Technician&apos;s note (required)<input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="For example: Inspected the laboratory and confirmed the units were running." /></label>
          <div className="statusbtns">{actions.map(([s, label, cls]) => <button key={s} type="button" className={cls} onClick={() => change(s)}>{label}</button>)}</div>
        </div>
      )}
      <h3>Status history</h3>
      {hist.length === 0 ? <p className="empty">There have been no status changes yet.</p> : (
        <ol className="timeline">{hist.map((h, i) => (
          <li key={h.id} style={{ '--i': i }}>
            <span className="when">{fmt(h.createdAt)}</span>
            <span><Badge status={h.oldStatus} /> → <Badge status={h.newStatus} /></span>
            {h.note && <span className="what">{h.note}</span>}
          </li>
        ))}</ol>
      )}
    </section>
  );
}

function Stat({ label, value, unit, hint, i }) {
  const shown = useCountUp(value);
  const decimals = Number.isInteger(value) ? 0 : 2;
  return (
    <div className="stat rowin" style={{ '--i': i }}>
      <small>{label}</small>
      <strong>{shown.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{unit && <span className="unit"> {unit}</span>}</strong>
      {hint && <span>{hint}</span>}
    </div>
  );
}

// One-series horizontal bar chart: magnitude in a single hue, values labelled, hover detail.
function Bars({ title, rows, label }) {
  const max = Math.max(...rows.map((r) => r.estimatedKwh), 0);
  return (
    <div className="card chart">
      <h3>{title}</h3>
      <p className="sub">Estimated kWh from verified and resolved reports.</p>
      {max === 0 ? <p className="empty">No verified reports yet. Estimates appear here once a technician verifies a report.</p> : (
        <ul className="bars">
          {rows.map((r, i) => (
            <li key={label(r)} tabIndex={0} style={{ '--i': i }}>
              <span className="barlabel">{label(r)}</span>
              <span className="track">{r.estimatedKwh > 0 && <i style={{ width: `${(r.estimatedKwh / max) * 100}%` }} />}</span>
              <span className="barval">{kwh(r.estimatedKwh)}</span>
              <span className="tip" role="tooltip">
                <b>{label(r)}</b>{kwh(r.estimatedKwh)} estimated<br />{plural(r.confirmedReports, 'verified report', 'verified reports')} · {r.pendingReports} awaiting review
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Dashboard() {
  const [s, setS] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { api.summary().then(setS).catch(setError); }, []);
  if (!s) return error ? <Alert error={error} /> : <div className="loader" aria-label="Loading" />;
  const top = s.byLaboratory.find((l) => l.estimatedKwh > 0);
  return (
    <section className="dashboard">
      <div className="pagehead">
        <h2>Energy Dashboard</h2>
        <p className="sub">Estimated energy wasted by equipment left running in the Computer Studies laboratories. Rejected reports are excluded.</p>
      </div>
      <div className="stats">
        <Stat i={0} label="Estimated energy wasted" value={s.totals.estimatedKwh} unit="kWh" hint="From verified and resolved reports" />
        <Stat i={1} label="Verified reports" value={s.totals.confirmedReports} hint="Confirmed by a technician" />
        <Stat i={2} label="Awaiting review" value={s.totals.pendingReports} hint="Not yet included in the estimate" />
        <div className="stat rowin" style={{ '--i': 3 }}>
          <small>Highest estimated waste</small>
          <strong className="text">{top ? `Laboratory ${top.laboratoryCode}` : '—'}</strong>
          <span>{top ? kwh(top.estimatedKwh) : 'No verified reports yet'}</span>
        </div>
      </div>
      <div className="charts">
        <Bars title="By laboratory" rows={s.byLaboratory} label={(r) => `Laboratory ${r.laboratoryCode}`} />
        <Bars title="By equipment type" rows={s.byWasteType} label={(r) => WASTE_TYPES[r.wasteType]} />
      </div>
      <div className="card method">
        <h3>How the estimate is calculated</h3>
        <div className="formula big"><span>Rated watts per device</span><em>×</em><span>Number of devices</span><em>×</em><span>Hours left on</span><em>÷</em><span>1,000</span><em>=</em><span className="ans">Estimated kWh</span></div>
        <p>
          The number of devices and the hours are entered by the reporter and checked by a laboratory technician.
          The rated watts come from the equipment nameplate, recorded by an administrator for each laboratory;
          when none is recorded, the typical values below are used. These figures are estimates for comparison
          and prioritisation, not meter readings. Photographs are supporting evidence only and are never used in the calculation.
        </p>
        <table className="mini">
          <thead><tr><th>Equipment type</th><th className="num">Typical rated power per device</th></tr></thead>
          <tbody>{Object.entries(s.defaultWattsPerDevice).map(([t, w]) => <tr key={t}><td>{WASTE_TYPES[t]}</td><td className="num">{w} W</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function WattageEditor({ code, onClose }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [vals, setVals] = useState({});
  const [error, setError] = useState(null);
  useEffect(() => {
    api.wattages(code).then((w) => {
      setRows(w.wattsPerDevice);
      setVals(Object.fromEntries(w.wattsPerDevice.map((x) => [x.wasteType, x.source === 'laboratory' ? String(x.watts) : ''])));
    }).catch(setError);
  }, [code]);
  async function save(e) {
    e.preventDefault(); setError(null);
    const body = Object.fromEntries(Object.entries(vals).map(([t, v]) => [t, v === '' ? null : Number(v)]));
    try { await api.setWattages(code, body); toast(`The rated power for Laboratory ${code} has been saved.`); onClose(); } catch (err) { setError(err); }
  }
  return (
    <form className="wattform" onSubmit={save}>
      <p className="sub">Enter the rated power, in watts, shown on the nameplate of one device of each type. Leave a field blank to use the typical value.</p>
      <Alert error={error} />
      {rows && (
        <div className="wattgrid">
          {rows.map((x) => (
            <label key={x.wasteType}>{WASTE_TYPES[x.wasteType]}
              <input type="number" min={1} max={10000} step={1} placeholder={`Typical: ${DEFAULT_WATTS[x.wasteType]} W`} value={vals[x.wasteType]} onChange={(e) => setVals({ ...vals, [x.wasteType]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
      <div className="statusbtns"><button type="button" onClick={onClose}>Cancel</button><button className="primary">Save rated power</button></div>
    </form>
  );
}

function Laboratories() {
  const toast = useToast();
  const ask = useDialog();
  const [labs, setLabs] = useState([]);
  const [open, setOpen] = useState(null);
  const [f, setF] = useState({ laboratoryCode: '', name: '', building: '', floor: '' });
  const [error, setError] = useState(null);
  const load = () => api.laboratories().then(setLabs).catch(setError);
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function add(e) {
    e.preventDefault(); setError(null);
    try { await api.createLab({ ...f, floor: Number(f.floor) }); setF({ laboratoryCode: '', name: '', building: '', floor: '' }); toast('The laboratory has been added.'); load(); } catch (err) { setError(err); }
  }
  async function rename(l) {
    const name = await ask({ title: 'Rename laboratory', message: `Enter a new name for Laboratory ${l.laboratoryCode}.`, input: true, defaultValue: l.name, confirmText: 'Save' });
    if (!name) return;
    try { await api.updateLab(l.laboratoryCode, { name, building: l.building, floor: l.floor }); toast('The laboratory has been updated.'); load(); } catch (err) { setError(err); }
  }
  async function remove(l) {
    if (!(await ask({ title: 'Delete laboratory', message: `Laboratory ${l.laboratoryCode} will be permanently deleted. This action cannot be undone.`, danger: true, confirmText: 'Delete' }))) return;
    try { await api.deleteLab(l.laboratoryCode); toast('The laboratory has been deleted.'); load(); } catch (err) { setError(err); }
  }
  return (
    <section className="labpage">
      <div className="pagehead">
        <h2>Laboratory Management</h2>
        <p className="sub">Maintain the list of laboratories and record the rated power of their equipment for more accurate energy estimates.</p>
      </div>
      <Alert error={error} />
      <div className="tablewrap">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Building</th><th>Floor</th><th /></tr></thead>
          <tbody>{labs.map((l, i) => (
            <Fragment key={l.laboratoryCode}>
              <tr className="rowin" style={{ '--i': i }}>
                <td><b>{l.laboratoryCode}</b></td><td>{l.name}</td><td>{l.building}</td><td>{l.floor}</td>
                <td className="rowbtns">
                  <button onClick={() => setOpen(open === l.laboratoryCode ? null : l.laboratoryCode)}>{open === l.laboratoryCode ? 'Close' : 'Rated power'}</button>
                  <button onClick={() => rename(l)}>Rename</button>
                  <button className="danger" onClick={() => remove(l)}>Delete</button>
                </td>
              </tr>
              {open === l.laboratoryCode && <tr className="expand"><td colSpan={5}><WattageEditor code={l.laboratoryCode} onClose={() => setOpen(null)} /></td></tr>}
            </Fragment>
          ))}</tbody>
        </table>
      </div>
      <form className="card inline" onSubmit={add}>
        <h3>Add a laboratory</h3>
        <input required placeholder="Code (e.g. A)" value={f.laboratoryCode} onChange={set('laboratoryCode')} />
        <input required placeholder="Name" value={f.name} onChange={set('name')} />
        <input required placeholder="Building" value={f.building} onChange={set('building')} />
        <input required type="number" placeholder="Floor" value={f.floor} onChange={set('floor')} />
        <button className="primary">Add laboratory</button>
      </form>
    </section>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const location = useLocation();
  const signIn = async (token) => { setToken(token); setUser(await api.me()); };
  const logout = () => { setToken(null); setUser(null); window.location.hash = '#/login'; };
  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api.me().then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  return (
    <Auth.Provider value={{ user, ready, signIn, logout }}>
      <ToastProvider>
        <DialogProvider>
          <Nav />
          {USE_MOCK && <div className="demo">Demonstration mode: no server is connected. Administrator: admin@xu.edu.ph / admin12345 · Reporter: student@my.xu.edu.ph / student12345</div>}
          <main>
            {/* The key restarts the page-enter animation on every route change. */}
            <div className="page" key={location.pathname}>
              <Routes location={location}>
                <Route path="/" element={<Navigate to="/reports" replace />} />
                <Route path="/login" element={<AuthForm mode="login" />} />
                <Route path="/register" element={<AuthForm mode="register" />} />
                <Route path="/reports" element={<Protected><Reports /></Protected>} />
                <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
                <Route path="/reports/new" element={<Protected><ReportForm /></Protected>} />
                <Route path="/reports/:id" element={<Protected><ReportDetail /></Protected>} />
                <Route path="/reports/:id/edit" element={<Protected><ReportForm edit /></Protected>} />
                <Route path="/laboratories" element={<Protected admin><Laboratories /></Protected>} />
                <Route path="*" element={<p className="empty">The requested page could not be found.</p>} />
              </Routes>
            </div>
          </main>
          <footer className="foot">XU EcoLab · Xavier University – Ateneo de Cagayan · Supporting SDG 13: Climate Action</footer>
        </DialogProvider>
      </ToastProvider>
    </Auth.Provider>
  );
}
