const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
const CLOUD = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
// Demo mode is explicitly enabled; otherwise use the real API.
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
export const PHOTO_UPLOAD_ENABLED = USE_MOCK || Boolean(CLOUD && PRESET);

export const getToken = () => localStorage.getItem('token');
export const setToken = (t) => (t ? localStorage.setItem('token', t) : localStorage.removeItem('token'));

async function request(path, { method = 'GET', body, params } = {}) {
  const qs = params
    ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString()
    : '';
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (getToken()) headers.Authorization = `Bearer ${getToken()}`;
  const res = await fetch(BASE + path + qs, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getToken()) { setToken(null); window.location.hash = '#/login'; }
    const err = new Error(data.error || 'Request failed');
    err.details = data.details;
    throw err;
  }
  return data;
}

const realApi = {
  register: (b) => request('/auth/register', { method: 'POST', body: b }),
  login: (b) => request('/auth/login', { method: 'POST', body: b }),
  verifyCode: (b) => request('/auth/verify-code', { method: 'POST', body: b }),
  resendCode: (b) => request('/auth/resend-code', { method: 'POST', body: b }),
  me: () => request('/users/me'),
  reports: (params) => request('/reports', { params }),
  report: (id) => request(`/reports/${id}`),
  createReport: (b) => request('/reports', { method: 'POST', body: b }),
  updateReport: (id, b) => request(`/reports/${id}`, { method: 'PUT', body: b }),
  deleteReport: (id) => request(`/reports/${id}`, { method: 'DELETE' }),
  changeStatus: (id, b) => request(`/reports/${id}/status`, { method: 'PATCH', body: b }),
  history: (id) => request(`/reports/${id}/status-updates`),
  laboratories: () => request('/laboratories'),
  createLab: (b) => request('/laboratories', { method: 'POST', body: b }),
  updateLab: (code, b) => request(`/laboratories/${code}`, { method: 'PUT', body: b }),
  deleteLab: (code) => request(`/laboratories/${code}`, { method: 'DELETE' }),
  wattages: (code) => request(`/laboratories/${code}/wattages`),
  setWattages: (code, b) => request(`/laboratories/${code}/wattages`, { method: 'PUT', body: b }),
  summary: () => request('/reports/summary'),
};

export async function uploadPhoto(file) {
  if (!CLOUD || !PRESET) {
    if (!USE_MOCK) throw new Error('Photo upload is not configured.');
    return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  }
  const form = new FormData();
  form.append('file', file);
  form.append('upload_preset', PRESET);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`, { method: 'POST', body: form });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message || 'Photo upload failed.');
  if (typeof data?.secure_url !== 'string' || !data.secure_url.startsWith('https://')) {
    throw new Error('Cloudinary did not return a secure photo URL.');
  }
  return data.secure_url;
}

// Only Xavier University accounts may use XU EcoLab. Must match
// server/src/utils/validators.js (the server checks this too).
export const XU_DOMAINS = ['my.xu.edu.ph', 'xu.edu.ph'];
export const XU_EMAIL_HINT = 'Use your Xavier University email address: @my.xu.edu.ph for students, or @xu.edu.ph for faculty, staff and laboratory technicians.';
export const isXuEmail = (email) => {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(e) && XU_DOMAINS.includes(e.split('@').pop());
};

export const WASTE_TYPES = {
  pc_monitor: 'Computer and Monitor',
  air_conditioner: 'Air Conditioning Unit',
  lights_fans: 'Lighting and Fans',
  other_electronics: 'Other Electronic Equipment',
  other: 'Other',
};
// Lower-case plural nouns for use inside sentences.
export const EQUIPMENT_NOUN = {
  pc_monitor: 'computers and monitors',
  air_conditioner: 'air conditioning units',
  lights_fans: 'lights and fans',
  other_electronics: 'other electronic equipment',
  other: 'equipment of this type',
};
export const STATUSES = ['pending', 'verified', 'resolved', 'rejected'];
export const STATUS_TEXT = {
  pending: 'Awaiting review by a laboratory technician',
  verified: 'Confirmed by a laboratory technician',
  resolved: 'Equipment switched off; matter closed',
  rejected: 'Not confirmed as energy waste',
};

// Typical rated power of one device. Used only when a laboratory has no
// nameplate value recorded by an administrator. Must match server/src/utils/energy.js.
export const DEFAULT_WATTS = { pc_monitor: 150, air_conditioner: 900, lights_fans: 40, other_electronics: 100, other: 100 };

// Estimated kWh = watts per device x number of devices x hours / 1000.
// The photograph is never used in this calculation.
export const estimateKwh = (watts, count, hours) =>
  (watts && count && hours ? Math.round(((watts * count * hours) / 1000) * 100) / 100 : 0);

// ---------- Demo mock API (no backend needed) ----------
const KEY = 'ecolab_mock_v3';
const now = () => new Date().toISOString();
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
function db() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) return d; } catch { /* ignore */ }
  const r = (id, labCode, wasteType, deviceCount, hoursLeftOn, status, description, age) => ({
    id, userId: 2, laboratoryCode: labCode, wasteType, description, photoUrl: null, deviceCount, hoursLeftOn,
    observedAt: hoursAgo(age + 1), status, createdAt: hoursAgo(age), updatedAt: hoursAgo(age),
  });
  const d = {
    seq: 20,
    users: [
      { id: 1, name: 'Laboratory Technician', email: 'admin@xu.edu.ph', password: 'admin12345', role: 'admin', createdAt: now() },
      { id: 2, name: 'Demo Student', email: 'student@my.xu.edu.ph', password: 'student12345', role: 'user', createdAt: now() },
    ],
    labs: ['A', 'B', 'C', 'D', 'E', 'F'].map((c, i) => ({ laboratoryCode: c, name: `Computer Laboratory ${c}`, building: 'Computer Studies Building', floor: (i % 3) + 1 })),
    wattages: { A: { air_conditioner: 1950 } },
    reports: [
      r(1, 'A', 'pc_monitor', 6, 1.5, 'resolved', 'Six workstations were not shut down at the end of the laboratory session.', 70),
      r(2, 'B', 'lights_fans', 8, 2, 'resolved', 'All ceiling lights and two electric fans were left on in the vacant laboratory.', 44),
      r(3, 'C', 'pc_monitor', 10, 3, 'verified', 'Ten workstations and their monitors were left powered on after the 4:30 PM class.', 20),
      r(4, 'A', 'air_conditioner', 2, 3, 'pending', 'Two air conditioning units remained in operation after the final class of the day, with no occupants in the laboratory.', 2),
    ],
    history: [
      { id: 1, reportId: 1, oldStatus: 'pending', newStatus: 'verified', note: 'Confirmed on site.', createdAt: hoursAgo(69) },
      { id: 2, reportId: 1, oldStatus: 'verified', newStatus: 'resolved', note: 'Workstations shut down by the technician.', createdAt: hoursAgo(68) },
      { id: 3, reportId: 2, oldStatus: 'pending', newStatus: 'verified', note: 'Confirmed on site.', createdAt: hoursAgo(43) },
      { id: 4, reportId: 2, oldStatus: 'verified', newStatus: 'resolved', note: 'Lights and fans switched off by the technician.', createdAt: hoursAgo(42) },
      { id: 5, reportId: 3, oldStatus: 'pending', newStatus: 'verified', note: 'Confirmed during the evening inspection.', createdAt: hoursAgo(19) },
    ],
  };
  localStorage.setItem(KEY, JSON.stringify(d));
  return d;
}
const save = (d) => localStorage.setItem(KEY, JSON.stringify(d));
const fail = (m) => { throw new Error(m); };
const strip = ({ password, ...u }) => u; // eslint-disable-line no-unused-vars
function current(d) {
  const u = d.users.find((x) => `mock-${x.id}` === getToken());
  return u || fail('Authentication is required.');
}
const admin = (d) => (current(d).role === 'admin' || fail('Administrator access is required.'));
const wattsOf = (d, code, type) => {
  const own = (d.wattages[code] || {})[type];
  return own ? { watts: own, source: 'laboratory' } : { watts: DEFAULT_WATTS[type], source: 'default' };
};
const pub = (d, r) => {
  const { watts, source } = wattsOf(d, r.laboratoryCode, r.wasteType);
  return { ...r, energyEstimate: { wattsPerDevice: watts, wattsSource: source, estimatedKwh: estimateKwh(watts, r.deviceCount, r.hoursLeftOn) } };
};
const wattList = (d, code) => ({
  laboratoryCode: code,
  wattsPerDevice: Object.keys(DEFAULT_WATTS).map((t) => ({ wasteType: t, ...wattsOf(d, code, t) })),
});
function checkEnergy(b) {
  if (!Number.isInteger(b.deviceCount) || b.deviceCount < 1 || b.deviceCount > 100) fail('The number of devices must be a whole number from 1 to 100.');
  if (!(b.hoursLeftOn > 0 && b.hoursLeftOn <= 72)) fail('The duration must be more than 0 and at most 72 hours.');
  if (!b.observedAt || Date.parse(b.observedAt) > Date.now() + 300000) fail('The date and time observed may not be in the future.');
}
// Demo-mode sign-in codes (kept in memory only). There is no email in demo
// mode, so the code is returned as demoCode and shown on screen.
const challenges = {};
const mask = (e) => { const [l, dom] = e.split('@'); return `${l.slice(0, 2)}***@${dom}`; };
function newChallenge(u, id = Math.random().toString(36).slice(2), resends = 0) {
  const code = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
  challenges[id] = { userId: u.id, code, expiresAt: Date.now() + 600000, attempts: 0, resends, sentAt: Date.now() };
  return {
    verificationRequired: true, challengeId: id, email: mask(u.email), expiresAt: new Date(challenges[id].expiresAt).toISOString(),
    expiresInSeconds: 600, resendAvailableInSeconds: 60, resendsRemaining: 3 - resends, demoCode: code,
    message: `A 6-digit verification code has been sent to ${mask(u.email)}.`,
  };
}
const NOT_XU = 'Only Xavier University email addresses ending in @my.xu.edu.ph or @xu.edu.ph may be used.';

const NEXT = { pending: ['verified', 'rejected'], verified: ['resolved'] };

const mockApi = {
  register: async ({ name, email, password }) => {
    if (!isXuEmail(email)) fail(NOT_XU);
    email = email.trim().toLowerCase();
    const d = db();
    if (d.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) fail('This email address is already registered.');
    const u = { id: ++d.seq, name, email, password, role: 'user', createdAt: now() };
    d.users.push(u); save(d); return strip(u);
  },
  login: async ({ email, password }) => {
    const u = db().users.find((x) => x.email.toLowerCase() === email.toLowerCase() && x.password === password);
    if (!isXuEmail(email)) fail(NOT_XU);
    if (!u) fail('The email address or password is incorrect.');
    return newChallenge(u);
  },
  verifyCode: async ({ challengeId, code }) => {
    const c = challenges[challengeId];
    if (!c) fail('This verification request has expired or is no longer valid. Please sign in again.');
    if (c.expiresAt < Date.now()) fail('This verification code has expired. Please request a new code.');
    if (c.code !== code) {
      c.attempts += 1;
      const left = 5 - c.attempts;
      if (left <= 0) { delete challenges[challengeId]; fail('Too many incorrect codes were entered. Please sign in again to receive a new code.'); }
      fail(`The verification code is incorrect. ${left} ${left === 1 ? 'attempt' : 'attempts'} remaining.`);
    }
    delete challenges[challengeId];
    const u = db().users.find((x) => x.id === c.userId);
    return { token: `mock-${u.id}`, user: strip(u) };
  },
  resendCode: async ({ challengeId }) => {
    const c = challenges[challengeId];
    if (!c) fail('This verification request has expired or is no longer valid. Please sign in again.');
    if (c.resends >= 3) fail('The maximum number of codes for this sign-in has been sent. Please sign in again.');
    const wait = Math.ceil((c.sentAt + 60000 - Date.now()) / 1000);
    if (wait > 0) fail(`Please wait ${wait} seconds before requesting a new code.`);
    const u = db().users.find((x) => x.id === c.userId);
    return { ...newChallenge(u, challengeId, c.resends + 1), message: `A new verification code has been sent to ${mask(u.email)}.` };
  },
  me: async () => strip(current(db())),
  reports: async ({ status, wasteType, laboratoryCode, mine, page = 1, limit = 10 } = {}) => {
    const d = db(); const me = current(d);
    let r = d.reports.filter((x) => (!status || x.status === status) && (!wasteType || x.wasteType === wasteType)
      && (!laboratoryCode || x.laboratoryCode === laboratoryCode) && (mine !== 'true' || x.userId === me.id));
    r = r.sort((a, b) => b.id - a.id);
    return { data: r.slice((page - 1) * limit, page * limit).map((x) => pub(d, x)), page, limit, total: r.length };
  },
  report: async (id) => { const d = db(); current(d); return pub(d, d.reports.find((x) => x.id === +id) || fail('The report was not found.')); },
  createReport: async (b) => {
    const d = db(); const me = current(d);
    if (!d.labs.some((l) => l.laboratoryCode === b.laboratoryCode)) fail('The selected laboratory was not found.');
    checkEnergy(b);
    const r = { id: ++d.seq, userId: me.id, photoUrl: null, ...b, status: 'pending', createdAt: now(), updatedAt: now() };
    d.reports.push(r); save(d); return pub(d, r);
  },
  updateReport: async (id, b) => {
    const d = db(); const me = current(d); const r = d.reports.find((x) => x.id === +id) || fail('The report was not found.');
    if (r.userId !== me.id || r.status !== 'pending') fail('Only your own reports that are awaiting review can be edited.');
    checkEnergy(b);
    Object.assign(r, b, { updatedAt: now() }); save(d); return pub(d, r);
  },
  deleteReport: async (id) => {
    const d = db(); const me = current(d); const r = d.reports.find((x) => x.id === +id) || fail('The report was not found.');
    if (me.role !== 'admin' && (r.userId !== me.id || r.status !== 'pending')) fail('You are not permitted to delete this report.');
    d.reports = d.reports.filter((x) => x.id !== +id); d.history = d.history.filter((h) => h.reportId !== +id); save(d); return null;
  },
  changeStatus: async (id, { status, note }) => {
    const d = db(); admin(d);
    const r = d.reports.find((x) => x.id === +id) || fail('The report was not found.');
    if (!note || note.trim().length < 3) fail('A note of at least 3 characters is required.');
    if (!(NEXT[r.status] || []).includes(status)) fail(`A report cannot move from ${r.status} to ${status}.`);
    d.history.push({ id: ++d.seq, reportId: r.id, oldStatus: r.status, newStatus: status, note, createdAt: now() });
    r.status = status; r.updatedAt = now(); save(d); return pub(d, r);
  },
  history: async (id) => db().history.filter((h) => h.reportId === +id),
  laboratories: async () => db().labs,
  createLab: async (b) => {
    const d = db(); admin(d);
    if (d.labs.some((l) => l.laboratoryCode === b.laboratoryCode)) fail('A laboratory with this code already exists.');
    d.labs.push(b); save(d); return b;
  },
  updateLab: async (code, b) => {
    const d = db(); admin(d);
    const l = d.labs.find((x) => x.laboratoryCode === code) || fail('The laboratory was not found.'); Object.assign(l, b); save(d); return l;
  },
  deleteLab: async (code) => {
    const d = db(); admin(d);
    if (d.reports.some((r) => r.laboratoryCode === code)) fail('This laboratory still has reports and cannot be deleted.');
    d.labs = d.labs.filter((x) => x.laboratoryCode !== code); delete d.wattages[code]; save(d); return null;
  },
  wattages: async (code) => wattList(db(), code),
  setWattages: async (code, b) => {
    const d = db(); admin(d);
    const own = { ...(d.wattages[code] || {}) };
    for (const [t, w] of Object.entries(b)) { if (w === null) delete own[t]; else own[t] = w; }
    d.wattages[code] = own; save(d); return wattList(d, code);
  },
  summary: async () => {
    const d = db(); current(d);
    const empty = () => ({ reports: 0, confirmedReports: 0, pendingReports: 0, estimatedKwh: 0 });
    const totals = empty(); const byLab = new Map();
    const byType = new Map(Object.keys(DEFAULT_WATTS).map((t) => [t, { wasteType: t, ...empty() }]));
    for (const r of d.reports.filter((x) => x.status !== 'rejected')) {
      const lab = d.labs.find((l) => l.laboratoryCode === r.laboratoryCode);
      if (!byLab.has(r.laboratoryCode)) byLab.set(r.laboratoryCode, { laboratoryCode: r.laboratoryCode, name: lab ? lab.name : r.laboratoryCode, ...empty() });
      const ok = r.status === 'verified' || r.status === 'resolved';
      const kwh = ok ? pub(d, r).energyEstimate.estimatedKwh : 0;
      for (const b of [totals, byLab.get(r.laboratoryCode), byType.get(r.wasteType)]) {
        b.reports += 1; if (ok) b.confirmedReports += 1; else b.pendingReports += 1; b.estimatedKwh += kwh;
      }
    }
    const round = (b) => ({ ...b, estimatedKwh: Math.round(b.estimatedKwh * 100) / 100 });
    const sort = (a, b) => b.estimatedKwh - a.estimatedKwh || b.reports - a.reports;
    return {
      basis: 'Estimated kWh = watts per device x deviceCount x hoursLeftOn / 1000.',
      defaultWattsPerDevice: DEFAULT_WATTS,
      totals: round(totals),
      byLaboratory: [...byLab.values()].map(round).sort(sort),
      byWasteType: [...byType.values()].map(round).sort(sort),
    };
  },
};

export const api = USE_MOCK ? mockApi : realApi;
