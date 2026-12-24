'use strict';

// OPMA.in Staff Hub — Standalone GitHub Pages Client-Side Backend + Optional Private GitHub Sync
// NOTE: Runs 100% in the browser on GitHub Pages (zero secrets embedded in public code).
window.API = (() => {
  const STORE_KEY = 'opma_hub_state_v3';
  const SESSION_KEY = 'opma_hub_session_user_id';
  const GH_CFG_KEY = 'opma_hub_gh_sync_cfg';
  const HASH_SALT = 'opma2027:';

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Passwords are stored hashed (never plain text in public source)
  const DEFAULT_EMPLOYEES = [
    { id: 1, name: 'Vijay', email: 'vijay@opma.in', pwHash: 'eff3986e8dadcef3676130648abc67e09f7255e685abae610faca4c6786fcb0a', role: 'admin', department: 'HR & Admin', job_title: 'HR & Admin', avatar_color: '#4f46e5', is_active: true },
    { id: 2, name: 'Mayank', email: 'mayank@opma.in', pwHash: 'c0c8bfe095b9b6d043c2a2a52c813de84659932d1e63a85d4f24d9cff6919f9a', role: 'staff', department: 'Operations', job_title: 'Executive', avatar_color: '#0ea5e9', is_active: true },
    { id: 3, name: 'Anish', email: 'anish@opma.in', pwHash: '789964492325b0470b140d38c7db99da81d5969fc6c314959e8f4e9b9dfd9d10', role: 'staff', department: 'Calling & Field', job_title: 'Calling, Email, Follow-up, Marketing & Field Work', avatar_color: '#0d9488', is_active: true },
    { id: 4, name: 'Vivek', email: 'vivek@opma.in', pwHash: '8932c7b4edbaa87af9e238685b39179d9a386e8cf4ba1b2256f6a41de1da691e', role: 'staff', department: 'Calling & Field', job_title: 'Calling, Email, Follow-up, Marketing & Field Work', avatar_color: '#2563eb', is_active: true },
    { id: 5, name: 'Dhiren', email: 'dhiren@opma.in', pwHash: 'f488a9778b6c70291a002b7e71acdbcba130aa124c271bda228535ad334f1806', role: 'staff', department: 'Accounts & Back Process', job_title: 'Accountant & Back Process', avatar_color: '#d97706', is_active: true },
    { id: 6, name: 'Riya', email: 'riya@opma.in', pwHash: '27a0b603fe5fca0ca45eaa151012eb0e1567963c6a9fa00d13dd6aac063750c', role: 'staff', department: 'Design', job_title: 'Designer', avatar_color: '#db2777', is_active: true },
    { id: 7, name: 'Janvi', email: 'janvi@opma.in', pwHash: '37057a32e537ef3978086ddb4c64cbc9a8efda70819923d0146d7abfb59dd56b', role: 'staff', department: 'Digital Marketing', job_title: 'Digital Marketing, Telecaller & Receptionist', avatar_color: '#7c3aed', is_active: true },
  ];

  const DEFAULT_SETTINGS = {
    company_name: 'OPMA.in Staff Hub',
    automation_enabled: 'true',
    auto_reminders_enabled: 'true',
    reminder_minutes_before: '30',
    auto_overdue_enabled: 'true',
    auto_recurring_enabled: 'true',
    daily_spawn_time: '08:30',
    auto_daily_report_enabled: 'true',
    daily_report_time: '18:00',
    daily_break_limit_minutes: '60',
    alert_long_break_minutes: '30',
    ai_provider: 'local',
    ai_api_key: '',
    ai_model: '',
    ai_base_url: '',
    webhook_url: '',
    webhook_enabled: 'false',
    webhook_events: 'assigned,overdue,completed,daily_report',
    firebase_enabled: 'false',
    firebase_mode: 'rtdb',
    firebase_project_id: '',
    firebase_database_url: '',
    firebase_root_path: 'opma_staff_hub',
    github_enabled: 'false',
    github_owner: 'opmaeducareer',
    github_repo: 'opma-staff-data',
    github_branch: 'main',
    github_folder: 'opma-data',
    github_token: '',
  };

  function nowIso() { return new Date().toISOString(); }
  function todayStr(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function dateOf(iso) { return iso ? todayStr(new Date(iso)) : ''; }

  function loadGhCfg() {
    try { return JSON.parse(localStorage.getItem(GH_CFG_KEY) || '{}'); } catch { return {}; }
  }
  function saveGhCfg(cfg) {
    localStorage.setItem(GH_CFG_KEY, JSON.stringify(cfg));
  }

  function freshState() {
    const ts = nowIso();
    return {
      nextIds: { user: 8, task: 1, subtask: 1, log: 1, notif: 1, activity: 1, attachment: 1, auto: 2 },
      users: DEFAULT_EMPLOYEES.map((u) => ({ ...u, created_at: ts })),
      tasks: [],
      subtasks: [],
      attachments: [],
      task_logs: [],
      time_entries: [],
      activity_sessions: [],
      notifications: [],
      daily_reports: [],
      settings: { ...DEFAULT_SETTINGS },
      automation_runs: [
        { id: 1, job_name: 'github_pages_init', status: 'ok', summary: 'OPMA.in Staff Hub running live on GitHub Pages.', details: {}, created_at: ts },
      ],
    };
  }

  function loadDB() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    const s = freshState();
    saveDB(s, false);
    return s;
  }

  const DEFAULT_FB_URL = 'https://opma-staff-hub-default-rtdb.asia-southeast1.firebasedatabase.app';
  const FB_ROOT = 'opma_staff_hub_live';
  const FB_SYNC_STATUS = { ok: false, lastSyncAt: null, error: null };
  let lastSeenMetaTs = 0;
  let liveSyncTimer = null;
  let liveSyncCb = null;
  let liveSyncBusy = false;

  function getFbUrl() {
    const cfg = loadGhCfg();
    const raw = (cfg.firebase_database_url || DEFAULT_FB_URL || '').trim().replace(/\/+$/, '');
    return /^https?:\/\//i.test(raw) ? raw : '';
  }

  function genId() {
    return Number(`${String(Date.now()).slice(-7)}${String(Math.floor(Math.random() * 900) + 100)}`);
  }

  function objToArr(obj) {
    if (!obj || typeof obj !== 'object') return [];
    if (Array.isArray(obj)) return obj.filter(Boolean);
    return Object.values(obj).filter(Boolean);
  }

  function arrToObj(arr, prefix = 'id_', keyFn = (x) => x.id) {
    const out = {};
    for (const item of arr || []) {
      if (!item) continue;
      const k = keyFn(item);
      if (k !== undefined && k !== null) out[`${prefix}${k}`] = item;
    }
    return out;
  }

  async function fbReq(relPath, method = 'GET', body = null, timeoutMs = 6000) {
    const base = getFbUrl();
    if (!base) return { ok: false, status: 0, data: null, error: 'No Firebase URL' };
    try {
      const resp = await fetch(`${base}/${FB_ROOT}${relPath}.json`, {
        method,
        headers: body !== null ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
      });
      const text = await resp.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      if (!resp.ok) {
        const msg = (data && data.error) || `HTTP ${resp.status}`;
        FB_SYNC_STATUS.ok = false;
        FB_SYNC_STATUS.error = msg;
        return { ok: false, status: resp.status, data, error: msg };
      }
      FB_SYNC_STATUS.ok = true;
      FB_SYNC_STATUS.error = null;
      FB_SYNC_STATUS.lastSyncAt = new Date().toISOString();
      return { ok: true, status: resp.status, data, error: null };
    } catch (err) {
      FB_SYNC_STATUS.ok = false;
      FB_SYNC_STATUS.error = err.message || 'Network error';
      return { ok: false, status: 0, data: null, error: FB_SYNC_STATUS.error };
    }
  }

  async function fbWritePatch(patchMap) {
    if (!getFbUrl()) return;
    const nowTs = Date.now();
    lastSeenMetaTs = nowTs;
    const payload = { ...patchMap, meta: { updated_at: nowTs, updated_by: Number(localStorage.getItem(SESSION_KEY) || 0) } };
    const res = await fbReq('', 'PATCH', payload, 8000);
    if (!res.ok) console.warn('[OPMA Firebase sync write failed]', res.error);
  }

  function stripAttachmentBlobs(dbObj) {
    if (!dbObj || !Array.isArray(dbObj.attachments)) return dbObj;
    return {
      ...dbObj,
      attachments: dbObj.attachments.map((a) => {
        if (!a) return a;
        const { data_url, ...meta } = a;
        return meta;
      }),
    };
  }

  function safeSetLocal(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (e) {
      console.warn('[OPMA localStorage quota warning]', e?.message || e);
    }
  }

  const blobMemoryCache = new Map();

  async function fetchAttachmentBlob(attId) {
    const key = Number(attId);
    if (blobMemoryCache.has(key)) return blobMemoryCache.get(key);
    const res = await fbReq(`/attachment_blobs/id_${key}`, 'GET', null, 20000);
    const dataUrl = res.ok && res.data && res.data.data_url ? res.data.data_url : (typeof res.data === 'string' ? res.data : '');
    if (dataUrl) blobMemoryCache.set(key, dataUrl);
    return dataUrl;
  }

  async function hydrateAttachmentBlobs(atts) {
    const list = atts || [];
    await Promise.all(list.map(async (a) => {
      if (!a || a.data_url) return;
      const url = await fetchAttachmentBlob(a.id);
      if (url) a.data_url = url;
    }));
    return list;
  }

  function fbSaveCollectionDiff(prevDb, nextDb, extra = {}) {
    if (!getFbUrl()) return;
    const patch = {};
    const cols = [
      ['users', 'id_', (x) => x.id],
      ['tasks', 'id_', (x) => x.id],
      ['subtasks', 'id_', (x) => x.id],
      ['activity_sessions', 'id_', (x) => x.id],
      ['task_logs', 'id_', (x) => x.id],
      ['notifications', 'id_', (x) => x.id],
      ['attachments', 'id_', (x) => x.id],
      ['daily_reports', 'd_', (x) => x.report_date],
    ];
    for (const [col, prefix, keyFn] of cols) {
      const prevSrc = col === 'attachments' ? stripAttachmentBlobs(prevDb).attachments : prevDb[col];
      const nextSrc = col === 'attachments' ? stripAttachmentBlobs(nextDb).attachments : nextDb[col];
      const prevMap = arrToObj(prevSrc, prefix, keyFn);
      const nextMap = arrToObj(nextSrc, prefix, keyFn);
      for (const [k, v] of Object.entries(nextMap)) {
        if (JSON.stringify(prevMap[k]) !== JSON.stringify(v)) {
          patch[`${col}/${k}`] = v;
        }
      }
      for (const k of Object.keys(prevMap)) {
        if (!(k in nextMap)) {
          patch[`${col}/${k}`] = null;
          if (col === 'attachments') patch[`attachment_blobs/${k}`] = null;
        }
      }
    }
    Object.assign(patch, extra);
    if (Object.keys(patch).length > 0) {
      fbWritePatch(patch).catch(() => {});
    }
  }

  async function pullFromFirebase(force = false) {
    if (!getFbUrl() || liveSyncBusy) return { changed: false, newNotifs: [] };
    liveSyncBusy = true;
    try {
      const metaRes = await fbReq('/meta', 'GET', null, 4500);
      if (!metaRes.ok) return { changed: false, newNotifs: [] };
      const remoteMetaTs = Number(metaRes.data?.updated_at || 0);
      if (!force && remoteMetaTs && remoteMetaTs === lastSeenMetaTs) {
        return { changed: false, newNotifs: [] };
      }

      // Fetch ONLY lightweight collections in parallel — NEVER download heavy attachment_blobs on sync!
      const [uRes, tRes, sRes, aRes, lRes, nRes, attRes, rRes] = await Promise.all([
        fbReq('/users', 'GET', null, 7000),
        fbReq('/tasks', 'GET', null, 7000),
        fbReq('/subtasks', 'GET', null, 7000),
        fbReq('/activity_sessions', 'GET', null, 7000),
        fbReq('/task_logs', 'GET', null, 7000),
        fbReq('/notifications', 'GET', null, 7000),
        fbReq('/attachments', 'GET', null, 7000),
        fbReq('/daily_reports', 'GET', null, 7000),
      ]);
      if (!uRes.ok || !tRes.ok) return { changed: false, newNotifs: [] };
      const remote = {
        users: uRes.data,
        tasks: tRes.data,
        subtasks: sRes.data,
        activity_sessions: aRes.data,
        task_logs: lRes.data,
        notifications: nRes.data,
        attachments: attRes.data,
        daily_reports: rRes.data,
        meta: metaRes.data,
      };
      const localDb = loadDB();

      // Seed Firebase if completely empty (first device to connect!)
      if (!remote.users && !remote.tasks && !remote.meta) {
        const cleanLocal = stripAttachmentBlobs(localDb);
        const seedPatch = {
          users: arrToObj(cleanLocal.users, 'id_', (x) => x.id),
          tasks: arrToObj(cleanLocal.tasks, 'id_', (x) => x.id),
          subtasks: arrToObj(cleanLocal.subtasks, 'id_', (x) => x.id),
          activity_sessions: arrToObj(cleanLocal.activity_sessions, 'id_', (x) => x.id),
          task_logs: arrToObj(cleanLocal.task_logs, 'id_', (x) => x.id),
          notifications: arrToObj(cleanLocal.notifications, 'id_', (x) => x.id),
          attachments: arrToObj(cleanLocal.attachments, 'id_', (x) => x.id),
          daily_reports: arrToObj(cleanLocal.daily_reports, 'd_', (x) => x.report_date),
        };
        await fbWritePatch(seedPatch);
        return { changed: false, newNotifs: [] };
      }

      const myUid = Number(localStorage.getItem(SESSION_KEY) || 0);
      const knownNotifIds = new Set((localDb.notifications || []).map((n) => n.id));
      const cleanAtts = objToArr(remote.attachments).map((a) => {
        if (!a) return a;
        const { data_url, ...meta } = a;
        return meta;
      });
      const merged = {
        ...localDb,
        users: objToArr(remote.users).length ? objToArr(remote.users).sort((a, b) => a.id - b.id) : localDb.users,
        tasks: objToArr(remote.tasks).sort((a, b) => b.id - a.id),
        subtasks: objToArr(remote.subtasks),
        activity_sessions: objToArr(remote.activity_sessions).sort((a, b) => Date.parse(b.started_at || 0) - Date.parse(a.started_at || 0)),
        task_logs: objToArr(remote.task_logs).sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0)),
        notifications: objToArr(remote.notifications).sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)),
        attachments: cleanAtts.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)),
        daily_reports: objToArr(remote.daily_reports).sort((a, b) => String(b.report_date || '').localeCompare(String(a.report_date || ''))),
      };

      // Keep default employee roster intact even if remote users had partial records
      if (merged.users.length === 0) {
        merged.users = DEFAULT_EMPLOYEES.map((u) => ({ ...u, created_at: nowIso() }));
      }

      const newNotifs = myUid
        ? merged.notifications.filter((n) => n.user_id === myUid && !n.is_read && !knownNotifIds.has(n.id))
        : [];

      const changed = JSON.stringify(localDb.tasks) !== JSON.stringify(merged.tasks) ||
        JSON.stringify(localDb.notifications) !== JSON.stringify(merged.notifications) ||
        JSON.stringify(localDb.activity_sessions) !== JSON.stringify(merged.activity_sessions) ||
        JSON.stringify(localDb.users) !== JSON.stringify(merged.users) ||
        JSON.stringify(stripAttachmentBlobs(localDb).attachments) !== JSON.stringify(merged.attachments) ||
        JSON.stringify(localDb.task_logs) !== JSON.stringify(merged.task_logs);

      safeSetLocal(STORE_KEY, JSON.stringify(merged));
      lastSeenMetaTs = remoteMetaTs || Date.now();
      return { changed, newNotifs };
    } finally {
      liveSyncBusy = false;
    }
  }

  function startLiveSync(onChange) {
    liveSyncCb = onChange;
    if (liveSyncTimer) clearInterval(liveSyncTimer);
    pullFromFirebase(true).then((r) => {
      if (liveSyncCb && (r.changed || (r.newNotifs && r.newNotifs.length))) liveSyncCb(r);
    }).catch(() => {});
    liveSyncTimer = setInterval(async () => {
      const r = await pullFromFirebase(false);
      if (liveSyncCb && (r.changed || (r.newNotifs && r.newNotifs.length))) liveSyncCb(r);
    }, 4000);
  }

  function stopLiveSync() {
    if (liveSyncTimer) { clearInterval(liveSyncTimer); liveSyncTimer = null; }
  }

  let syncTimeout = null;
  function saveDB(db, triggerSync = true, prevSnapshot = null) {
    let prev = prevSnapshot;
    if (triggerSync && getFbUrl() && !prev) {
      try {
        const rawPrev = localStorage.getItem(STORE_KEY);
        prev = rawPrev ? JSON.parse(rawPrev) : freshState();
      } catch {
        prev = freshState();
      }
    }
    safeSetLocal(STORE_KEY, JSON.stringify(stripAttachmentBlobs(db)));
    if (triggerSync && getFbUrl()) {
      fbSaveCollectionDiff(prev, db);
    }
    if (triggerSync) {
      const cfg = loadGhCfg();
      if (cfg.enabled && cfg.token && cfg.owner && cfg.repo) {
        clearTimeout(syncTimeout);
        syncTimeout = setTimeout(() => { pushToGitHub(db, cfg).catch(() => {}); }, 2500);
      }
    }
  }

  function sanitizeUser(u) {
    if (!u) return null;
    const { pw, pwHash, ...rest } = u;
    return { ...rest, is_active: Boolean(u.is_active) };
  }

  function currentUser(db) {
    const uid = Number(localStorage.getItem(SESSION_KEY) || 0);
    if (!uid) return null;
    const u = db.users.find((x) => x.id === uid && x.is_active);
    return u || null;
  }

  function effectiveTaskSeconds(t) {
    let sec = Number(t.actual_seconds || 0);
    if (t.active_started_at) sec += Math.max(0, Math.floor((Date.now() - Number(t.active_started_at)) / 1000));
    return sec;
  }

  function effectiveSessionSeconds(s) {
    if (!s.ended_at) return Math.max(0, Math.floor((Date.now() - Date.parse(s.started_at)) / 1000));
    return Number(s.duration_seconds || 0);
  }

  function enrichTask(db, t, includeDetails = false) {
    const u = db.users.find((x) => x.id === t.assignee_id);
    const c = db.users.find((x) => x.id === t.created_by);
    const subs = db.subtasks.filter((s) => s.task_id === t.id).sort((a, b) => a.sort_order - b.sort_order);
    const atts = (db.attachments || []).filter((a) => a.task_id === t.id);
    const out = {
      ...t,
      assignee_name: u ? u.name : 'Unassigned',
      assignee_email: u ? u.email : '',
      assignee_department: u ? u.department : '',
      assignee_color: u ? u.avatar_color : '#64748b',
      creator_name: c ? c.name : '',
      effective_seconds: effectiveTaskSeconds(t),
      timer_running: Boolean(t.active_started_at),
      is_overdue: Boolean(t.due_at && Date.parse(t.due_at) < Date.now() && t.status !== 'completed'),
      subtask_total: subs.length,
      subtask_done: subs.filter((s) => s.is_done).length,
      attachment_count: atts.length,
    };
    if (includeDetails) {
      out.subtasks = subs;
      out.attachments = atts;
      out.logs = db.task_logs.filter((l) => l.task_id === t.id).slice().reverse().map((l) => {
        const lu = db.users.find((x) => x.id === l.user_id);
        return { ...l, user_name: lu ? lu.name : 'Auto-Pilot', user_color: lu ? lu.avatar_color : '#4f46e5' };
      });
      out.time_entries = db.time_entries.filter((te) => te.task_id === t.id);
    }
    return out;
  }

  function addNotif(db, userId, taskId, type, title, message) {
    db.notifications.unshift({
      id: genId(),
      user_id: Number(userId),
      task_id: taskId ? Number(taskId) : null,
      type,
      title,
      message,
      is_read: false,
      created_at: nowIso(),
    });
    if (db.notifications.length > 100) db.notifications.length = 100;
  }

  function notifyAdmins(db, taskId, type, title, message) {
    db.users.filter((u) => u.is_active && u.role === 'admin').forEach((adm) => {
      addNotif(db, adm.id, taskId, type, title, message);
    });
  }

  function addAutoLog(db, job_name, status, summary) {
    db.automation_runs.unshift({
      id: genId(),
      job_name,
      status,
      summary,
      details: {},
      created_at: nowIso(),
    });
    if (db.automation_runs.length > 60) db.automation_runs.length = 60;
  }

  function parseNaturalTask(db, text) {
    const lower = text.toLowerCase();
    let category = 'Other Work';
    if (/\b(call|calling|phone|dial|follow-up|followup|lead|leads|telecall)\b/.test(lower)) category = 'Calling';
    else if (/\b(email|mail|reply|inbox|quotation|quote|proposal)\b/.test(lower)) category = 'Email';

    let priority = 'medium';
    if (/\b(urgent|asap|immediately|critical)\b/.test(lower)) priority = 'urgent';
    else if (/\b(high|important|priority)\b/.test(lower)) priority = 'high';
    else if (/\b(low|whenever|minor)\b/.test(lower)) priority = 'low';

    let recurring_rule = 'none';
    if (/\b(weekday|weekdays|mon-fri)\b/.test(lower)) recurring_rule = 'weekdays';
    else if (/\b(daily|every day)\b/.test(lower)) recurring_rule = 'daily';
    else if (/\b(weekly|every week)\b/.test(lower)) recurring_rule = 'weekly';

    let assigned_minutes = 60;
    const hr = lower.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/);
    const mn = lower.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/);
    const days = lower.match(/\b(\d+(?:\.\d+)?)\s*days?\b/);
    if (/\b(half[\s-]?day|0\.5\s*days?)\b/.test(lower)) assigned_minutes = 240;
    else if (/\b(full[\s-]?day|whole\s*day|entire\s*day)\b/.test(lower)) assigned_minutes = 480;
    else if (days && !/\bin\s+$/.test(lower.slice(Math.max(0, (days.index || 0) - 6), days.index || 0))) {
      assigned_minutes = Math.min(2880, Math.max(60, Math.round(parseFloat(days[1]) * 480)));
    } else if (hr) assigned_minutes = Math.round(parseFloat(hr[1]) * 60);
    else if (mn) assigned_minutes = parseInt(mn[1], 10);

    const due = new Date();
    if (/\btomorrow\b/.test(lower)) due.setDate(due.getDate() + 1);
    const tm = lower.match(/\b(?:by|at|before)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
    if (tm) {
      let h = parseInt(tm[1], 10);
      const m = tm[2] ? parseInt(tm[2], 10) : 0;
      if (tm[3] === 'pm' && h < 12) h += 12;
      if (tm[3] === 'am' && h === 12) h = 0;
      due.setHours(h, m, 0, 0);
    } else {
      due.setHours(due.getHours() + 3, 0, 0, 0);
    }

    const staff = db.users.filter((u) => u.is_active && u.role === 'staff');
    let assignee = staff.find((u) => new RegExp(`\\b${u.name.toLowerCase()}\\b`).test(lower));
    let reason = assignee ? `Matched employee "${assignee.name}"` : 'Auto-selected least-loaded staff';
    if (!assignee && staff.length) {
      assignee = [...staff].sort((a, b) => {
        const ca = db.tasks.filter((t) => t.assignee_id === a.id && t.status !== 'completed').length;
        const cb = db.tasks.filter((t) => t.assignee_id === b.id && t.status !== 'completed').length;
        return ca - cb;
      })[0];
    }

    const title = text
      .replace(/\b(?:assign(?:ed)?\s+to|for)\s+@?[a-z]+\b/gi, '')
      .replace(/\b(?:by|at|before|due)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, '')
      .replace(/\b\d+(?:\.\d+)?\s*(?:h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/gi, '')
      .replace(/\b(today|tomorrow|daily|every day|weekdays|weekly|urgent|asap|high priority|low priority|medium priority)\b/gi, '')
      .replace(/[,;:]+/g, ' ').replace(/\s{2,}/g, ' ').trim() || text;

    const presets = {
      Calling: ['Open lead list & prepare notes', 'Complete outbound / follow-up calls', 'Log call count & next follow-up'],
      Email: ['Review recipients & inbox', 'Send personalized emails / quotes', 'Log sent email count'],
      'Other Work': ['Review task instructions', 'Complete main action items', 'Update status & notify admin'],
    };

    return {
      title: title.charAt(0).toUpperCase() + title.slice(1),
      description: `Auto-structured from instruction: "${text}"`,
      category,
      priority,
      recurring_rule,
      assigned_minutes,
      due_at: due.toISOString(),
      assignee_id: assignee ? assignee.id : null,
      assignee_name: assignee ? assignee.name : null,
      assignment_reason: reason,
      subtasks: presets[category] || presets['Other Work'],
      ai_source: 'local',
    };
  }

  function getActivitySummary(db, dateStr = todayStr(), onlyUserId = null) {
    const users = onlyUserId ? db.users.filter((u) => u.id === onlyUserId) : db.users.filter((u) => u.is_active);
    const sessions = db.activity_sessions.filter((s) => dateOf(s.started_at) === dateStr);
    const limitMin = Math.max(5, parseInt(db.settings.daily_break_limit_minutes || '60', 10));

    const perUser = users.map((u) => {
      const mine = sessions.filter((s) => s.user_id === u.id);
      const totals = { calling: 0, email: 0, other: 0, break: 0 };
      let callCount = 0; let emailCount = 0;
      for (const r of mine) {
        totals[r.activity_type] = (totals[r.activity_type] || 0) + effectiveSessionSeconds(r);
        callCount += Number(r.call_count || 0);
        emailCount += Number(r.email_count || 0);
      }
      const open = db.activity_sessions.find((s) => s.user_id === u.id && !s.ended_at);
      return {
        user_id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        department: u.department,
        job_title: u.job_title,
        avatar_color: u.avatar_color,
        current_activity: open ? open.activity_type : 'idle',
        current_note: open ? open.note : '',
        current_started_at: open ? open.started_at : null,
        current_started_at_ms: open ? Date.parse(open.started_at) : null,
        current_seconds: open ? effectiveSessionSeconds(open) : 0,
        calling_seconds: totals.calling,
        email_seconds: totals.email,
        other_seconds: totals.other,
        break_seconds: totals.break,
        productive_seconds: totals.calling + totals.email + totals.other,
        total_seconds: totals.calling + totals.email + totals.other + totals.break,
        call_count: callCount,
        email_count: emailCount,
        over_break_limit: Math.round(totals.break / 60) > limitMin,
      };
    });

    const team_totals = perUser.reduce((acc, u) => {
      acc.calling_seconds += u.calling_seconds;
      acc.email_seconds += u.email_seconds;
      acc.other_seconds += u.other_seconds;
      acc.break_seconds += u.break_seconds;
      acc.call_count += u.call_count;
      acc.email_count += u.email_count;
      return acc;
    }, { calling_seconds: 0, email_seconds: 0, other_seconds: 0, break_seconds: 0, call_count: 0, email_count: 0 });

    return { date: dateStr, daily_break_limit_minutes: limitMin, team_totals, users: perUser, sessions };
  }

  function buildReport(db, reportDate) {
    const tasks = db.tasks.map((t) => enrichTask(db, t, false)).filter((t) =>
      dateOf(t.created_at) === reportDate || dateOf(t.due_at) === reportDate || dateOf(t.completed_at) === reportDate || t.status !== 'completed'
    );
    const act = getActivitySummary(db, reportDate);
    const actMap = new Map(act.users.map((u) => [u.user_id, u]));
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const stats = {
      total: tasks.length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      started: tasks.filter((t) => t.status === 'started').length,
      in_process: tasks.filter((t) => t.status === 'in_process').length,
      paused: tasks.filter((t) => t.status === 'paused').length,
      completed,
      overdue: tasks.filter((t) => t.is_overdue).length,
      assigned_minutes: tasks.reduce((s, t) => s + Number(t.assigned_minutes || 0), 0),
      actual_minutes: Math.round(tasks.reduce((s, t) => s + t.effective_seconds, 0) / 60),
      completion_rate: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
    };

    const staff_breakdown = db.users.filter((u) => {
      if (!u.is_active) return false;
      if (u.role === 'staff') return true;
      if (tasks.some((t) => t.assignee_id === u.id)) return true;
      const a = actMap.get(u.id);
      return Boolean(a && (a.total_seconds > 0 || a.call_count > 0 || a.email_count > 0));
    }).map((u) => {
      const mine = tasks.filter((t) => t.assignee_id === u.id);
      const done = mine.filter((t) => t.status === 'completed').length;
      const a = actMap.get(u.id);
      return {
        user_id: u.id,
        name: u.name,
        email: u.email,
        department: u.department,
        avatar_color: u.avatar_color,
        assigned: mine.length,
        completed: done,
        in_process: mine.filter((t) => t.status === 'in_process' || t.status === 'started').length,
        overdue: mine.filter((t) => t.is_overdue).length,
        assigned_minutes: mine.reduce((s, t) => s + Number(t.assigned_minutes || 0), 0),
        actual_minutes: Math.round(mine.reduce((s, t) => s + t.effective_seconds, 0) / 60),
        completion_rate: mine.length ? Math.round((done / mine.length) * 100) : 0,
        calling_seconds: a ? a.calling_seconds : 0,
        email_seconds: a ? a.email_seconds : 0,
        other_seconds: a ? a.other_seconds : 0,
        break_seconds: a ? a.break_seconds : 0,
        calling_minutes: a ? Math.round(a.calling_seconds / 60) : 0,
        email_minutes: a ? Math.round(a.email_seconds / 60) : 0,
        other_minutes: a ? Math.round(a.other_seconds / 60) : 0,
        break_minutes: a ? Math.round(a.break_seconds / 60) : 0,
        call_count: a ? a.call_count : 0,
        email_count: a ? a.email_count : 0,
        over_break_limit: a ? a.over_break_limit : false,
      };
    });

    const actNoteCount = act.sessions.filter((s) => String(s.note || '').trim()).length;
    const summary_text = tasks.length
      ? `Daily Summary for ${reportDate}: ${stats.completed}/${stats.total} tasks completed (${stats.completion_rate}%), ${stats.overdue} overdue. Team logged ${act.team_totals.call_count} call(s), ${act.team_totals.email_count} email(s), and ${act.sessions.length} activity session(s) (${actNoteCount} with notes).`
      : `Daily Summary for ${reportDate}: Team logged ${Math.round(act.team_totals.calling_seconds / 60)}m calling (${act.team_totals.call_count} calls), ${Math.round(act.team_totals.email_seconds / 60)}m email (${act.team_totals.email_count} emails), ${Math.round(act.team_totals.other_seconds / 60)}m other, ${Math.round(act.team_totals.break_seconds / 60)}m break · ${act.sessions.length} session(s) (${actNoteCount} with notes).`;

    const rep = {
      report_date: reportDate,
      summary_text,
      ai_highlights: {
        highlights: [summary_text],
        risks: stats.overdue ? [`${stats.overdue} overdue task(s) need follow-up.`] : [],
        recommendations: ['Keep Calling, Email, Other Work & Break timers updated live for accurate daily reports.'],
        ai_source: 'local',
      },
      stats,
      staff_breakdown,
      tasks: tasks.map((t) => ({
        ...t,
        actual_minutes: Math.round(t.effective_seconds / 60),
      })),
      generated_by: 'auto',
      created_at: nowIso(),
    };
    const idx = db.daily_reports.findIndex((r) => r.report_date === reportDate);
    if (idx >= 0) db.daily_reports[idx] = rep;
    else db.daily_reports.unshift(rep);
    return rep;
  }

  async function ghApi(urlPath, token, method = 'GET', body = null) {
    const resp = await fetch(`https://api.github.com${urlPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await resp.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!resp.ok) throw new Error(data?.message || `GitHub error (${resp.status})`);
    return data;
  }

  async function pushToGitHub(db, cfg) {
    const folder = (cfg.folder || 'opma-data').replace(/^\/+|\/+$/g, '');
    const path = `${folder}/hub_state.json`;
    const base = `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}`;
    let sha;
    try {
      const existing = await ghApi(`${base}?ref=${encodeURIComponent(cfg.branch || 'main')}`, cfg.token);
      sha = existing.sha;
    } catch { /* new file */ }
    const safeState = {
      ...db,
      users: db.users.map(sanitizeUser),
      settings: { ...db.settings, github_token: '', ai_api_key: '' },
    };
    const content = btoa(unescape(encodeURIComponent(JSON.stringify(safeState, null, 2))));
    await ghApi(base, cfg.token, 'PUT', {
      message: `Sync OPMA.in Staff Hub (${todayStr()})`,
      content,
      branch: cfg.branch || 'main',
      ...(sha ? { sha } : {}),
    });
    saveGhCfg({ ...cfg, last_sync_at: nowIso(), last_sync_status: 'ok', last_sync_error: null });
  }

  async function request(rawPath, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const url = new URL(rawPath, 'https://local.opma');
    const p = url.pathname;
    const body = options.body || {};
    const db = loadDB();

    if (method === 'GET' && p === '/api/public/info') {
      return { company_name: db.settings.company_name };
    }

    if (method === 'POST' && p === '/api/auth/login') {
      await pullFromFirebase(true);
      const latestDb = loadDB();
      const email = String(body.email || '').trim().toLowerCase();
      const pw = String(body.password || '');
      const u = latestDb.users.find((x) => x.email.toLowerCase() === email && x.is_active);
      const hashed = await sha256Hex(HASH_SALT + pw);
      if (!u || (u.pwHash ? u.pwHash !== hashed : u.pw !== pw)) throw new Error('Invalid email or password');
      localStorage.setItem(SESSION_KEY, String(u.id));
      return { user: sanitizeUser(u) };
    }

    if (method === 'POST' && p === '/api/auth/change-password') {
      const u = currentUser(db);
      if (!u) throw new Error('Authentication required');
      const curHash = await sha256Hex(HASH_SALT + String(body.current_password || ''));
      if (u.pwHash ? u.pwHash !== curHash : u.pw !== body.current_password) throw new Error('Current password is incorrect');
      if (String(body.new_password || '').length < 6) throw new Error('New password must be at least 6 characters');
      u.pwHash = await sha256Hex(HASH_SALT + String(body.new_password));
      delete u.pw;
      saveDB(db);
      return { ok: true };
    }

    if (method === 'POST' && p === '/api/auth/logout') {
      localStorage.removeItem(SESSION_KEY);
      return { ok: true };
    }

    const user = currentUser(db);
    if (!user) {
      const err = new Error('Authentication required');
      err.status = 401;
      throw err;
    }
    const isAdmin = user.role === 'admin';

    if (method === 'GET' && p === '/api/auth/me') {
      await pullFromFirebase(true);
      const freshDb = loadDB();
      const freshUser = currentUser(freshDb) || user;
      const active = freshDb.activity_sessions.find((s) => s.user_id === freshUser.id && !s.ended_at) || null;
      const sum = getActivitySummary(freshDb, todayStr(), freshUser.id);
      return {
        user: sanitizeUser(freshUser),
        company_name: freshDb.settings.company_name,
        unread_notifications: freshDb.notifications.filter((n) => n.user_id === freshUser.id && !n.is_read).length,
        active_activity: active,
        today_user: sum.users[0] || null,
        firebase_sync: { ...FB_SYNC_STATUS, url: getFbUrl() },
        automation: { enabled: freshDb.settings.automation_enabled === 'true', last_run_at: nowIso() },
      };
    }

    if (method === 'POST' && p === '/api/activity/switch') {
      const type = String(body.activity_type || '').toLowerCase();
      const taskId = body.task_id ? Number(body.task_id) : null;
      const stopNote = String(body.stop_note || body.note || '').trim();
      const ts = nowIso();
      const open = db.activity_sessions.find((s) => s.user_id === user.id && !s.ended_at);
      const isStopping = type === 'stop' || type === 'idle';
      const isSwitching = Boolean(
        open && (
          isStopping ||
          open.activity_type !== type ||
          Number(open.task_id || 0) !== Number(taskId || 0)
        )
      );
      if (isSwitching && !stopNote) {
        throw new Error('Please add a note before stopping or changing your current task/activity.');
      }
      if (open) {
        open.ended_at = ts;
        open.duration_seconds = Math.max(0, Math.floor((Date.parse(ts) - Date.parse(open.started_at)) / 1000));
        if (isSwitching && stopNote) {
          const tag = `[Stopped] ${stopNote}`;
          open.note = open.note ? `${open.note} | ${tag}` : tag;
        }
        if (isSwitching && open.task_id && Number(open.task_id) !== Number(taskId || 0)) {
          const oldTask = db.tasks.find((t) => t.id === Number(open.task_id));
          if (oldTask && oldTask.active_started_at) {
            oldTask.actual_seconds += Math.max(0, Math.floor((Date.now() - oldTask.active_started_at) / 1000));
            oldTask.active_started_at = null;
            oldTask.status = 'paused';
            oldTask.updated_at = ts;
            oldTask.completion_notes = oldTask.completion_notes ? `${oldTask.completion_notes}\n[Stopped] ${stopNote}` : `[Stopped] ${stopNote}`;
            db.task_logs.push({ id: genId(), task_id: oldTask.id, user_id: user.id, action: 'status_changed', old_value: 'in_process', new_value: 'paused', note: stopNote, created_at: ts });
          }
        }
      }
      let active = null;
      if (!isStopping) {
        const linked = taskId ? db.tasks.find((t) => t.id === taskId) : null;
        if (linked && type !== 'break' && (linked.status === 'pending' || linked.status === 'paused')) {
          linked.status = 'started';
          linked.started_at = linked.started_at || ts;
          linked.active_started_at = linked.active_started_at || Date.now();
          linked.updated_at = ts;
        }
        active = {
          id: genId(),
          user_id: user.id,
          activity_type: type,
          task_id: linked ? linked.id : null,
          task_title: linked ? linked.title : null,
          note: String(body.note || (linked ? linked.title : '')).trim(),
          call_count: 0,
          email_count: 0,
          started_at: ts,
          ended_at: null,
          duration_seconds: 0,
        };
        db.activity_sessions.unshift(active);
      }
      saveDB(db);
      return { active, stopped: open || null };
    }

    if (method === 'POST' && p === '/api/activity/close-work') {
      const note = String(body.note || '').trim();
      if (!note) throw new Error('Please add a work summary note before closing.');
      const ts = nowIso();
      let open = db.activity_sessions.find((s) => s.user_id === user.id && !s.ended_at);
      if (open) {
        open.ended_at = ts;
        open.duration_seconds = Math.max(0, Math.floor((Date.parse(ts) - Date.parse(open.started_at)) / 1000));
        const tag = `[Stopped] ${note}`;
        open.note = open.note ? `${open.note} | ${tag}` : tag;
      } else {
        open = {
          id: genId(),
          user_id: user.id,
          activity_type: 'other',
          task_id: null,
          task_title: null,
          note: `[Close Work] ${note}`,
          call_count: 0,
          email_count: 0,
          started_at: ts,
          ended_at: ts,
          duration_seconds: 0,
        };
        db.activity_sessions.unshift(open);
      }
      db.tasks.forEach((t) => {
        if (t.assignee_id === user.id && t.active_started_at) {
          t.actual_seconds += Math.max(0, Math.floor((Date.now() - t.active_started_at) / 1000));
          t.active_started_at = null;
          t.status = 'paused';
          t.updated_at = ts;
          t.completion_notes = t.completion_notes ? `${t.completion_notes}\n[Stopped] ${note}` : `[Stopped] ${note}`;
          db.task_logs.push({ id: genId(), task_id: t.id, user_id: user.id, action: 'status_changed', new_value: 'paused', note, created_at: ts });
        }
      });
      saveDB(db);
      const sum = getActivitySummary(db, todayStr(), user.id);
      return { ok: true, stopped: open || null, today_user: sum.users[0] || {} };
    }

    if (method === 'POST' && p === '/api/activity/counter') {
      const kind = body.kind === 'email' ? 'email' : 'calling';
      const amount = Math.max(1, Math.min(500, Math.round(Number(body.delta) || 1)));
      const open = db.activity_sessions.find((s) => s.user_id === user.id && !s.ended_at && s.activity_type === kind);
      let session;
      if (open) {
        if (kind === 'email') open.email_count = Number(open.email_count || 0) + amount;
        else open.call_count = Number(open.call_count || 0) + amount;
        session = open;
      } else {
        const ts = nowIso();
        session = {
          id: genId(),
          user_id: user.id,
          activity_type: kind,
          note: String(body.note || `Logged ${amount} ${kind === 'email' ? 'email(s)' : 'call(s)'}`),
          call_count: kind === 'calling' ? amount : 0,
          email_count: kind === 'email' ? amount : 0,
          started_at: ts,
          ended_at: ts,
          duration_seconds: 0,
        };
        db.activity_sessions.unshift(session);
      }
      saveDB(db);
      const sum = getActivitySummary(db, todayStr(), user.id);
      return { ok: true, session, today_user: sum.users[0] || null };
    }

    if (method === 'GET' && p === '/api/dashboard') {
      const mine = db.tasks.filter((t) => isAdmin || t.assignee_id === user.id).map((t) => enrichTask(db, t, false));
      const completed = mine.filter((t) => t.status === 'completed').length;
      const stats = {
        total: mine.length,
        pending: mine.filter((t) => t.status === 'pending').length,
        started: mine.filter((t) => t.status === 'started').length,
        in_process: mine.filter((t) => t.status === 'in_process').length,
        paused: mine.filter((t) => t.status === 'paused').length,
        completed,
        overdue: mine.filter((t) => t.is_overdue).length,
        assigned_minutes: mine.reduce((s, t) => s + Number(t.assigned_minutes || 0), 0),
        actual_seconds: mine.reduce((s, t) => s + t.effective_seconds, 0),
        completion_rate: mine.length ? Math.round((completed / mine.length) * 100) : 0,
      };
      const staff_workload = isAdmin ? db.users.filter((u) => u.is_active && u.role === 'staff').map((u) => {
        const ut = mine.filter((t) => t.assignee_id === u.id && t.status !== 'completed');
        return {
          ...sanitizeUser(u),
          active_tasks: ut.length,
          active_minutes: ut.reduce((s, t) => s + Number(t.assigned_minutes || 0), 0),
          overdue_tasks: ut.filter((t) => t.is_overdue).length,
        };
      }) : [];

      return {
        stats,
        active_timers: mine.filter((t) => t.timer_running),
        priority_tasks: mine.filter((t) => t.status !== 'completed').slice(0, 8),
        staff_workload,
        recent_logs: db.task_logs.slice(-12).reverse().map((l) => {
          const t = db.tasks.find((x) => x.id === l.task_id);
          const lu = db.users.find((x) => x.id === l.user_id);
          return { ...l, task_title: t ? t.title : '', user_name: lu ? lu.name : 'Auto-Pilot' };
        }),
        activity_summary: getActivitySummary(db, todayStr(), isAdmin ? null : user.id),
        my_activity: db.activity_sessions.find((s) => s.user_id === user.id && !s.ended_at) || null,
        automation: { enabled: db.settings.automation_enabled === 'true', last_run_at: nowIso() },
        ai_provider: 'local',
        daily_report_time: db.settings.daily_report_time,
        today: todayStr(),
      };
    }

    if (method === 'GET' && p === '/api/users') {
      const list = (isAdmin ? db.users : [user]).map((u) => {
        const activeTasks = db.tasks.filter((t) => t.assignee_id === u.id && t.status !== 'completed');
        return {
          ...sanitizeUser(u),
          active_tasks: activeTasks.length,
          active_minutes: activeTasks.reduce((s, t) => s + Number(t.assigned_minutes || 0), 0),
          overdue_tasks: activeTasks.filter((t) => t.due_at && Date.parse(t.due_at) < Date.now()).length,
          completed_today: db.tasks.filter((t) => t.assignee_id === u.id && t.status === 'completed' && dateOf(t.completed_at) === todayStr()).length,
          total_tracked_seconds: db.tasks.filter((t) => t.assignee_id === u.id).reduce((s, t) => s + effectiveTaskSeconds(t), 0),
        };
      });
      return { users: list };
    }

    if (method === 'POST' && p === '/api/users' && isAdmin) {
      const colors = ['#4f46e5', '#0d9488', '#2563eb', '#db2777', '#d97706', '#7c3aed'];
      const emp = {
        id: genId(),
        name: String(body.name || '').trim(),
        email: String(body.email || '').trim().toLowerCase(),
        pwHash: await sha256Hex(HASH_SALT + String(body.password || `${String(body.name || 'user').trim().split(/\s+/)[0].toLowerCase()}@2027`)),
        role: body.role === 'admin' ? 'admin' : 'staff',
        department: String(body.department || 'Operations'),
        job_title: String(body.job_title || 'Team Member'),
        avatar_color: colors[Math.floor(Math.random() * colors.length)],
        is_active: true,
        created_at: nowIso(),
      };
      if (!emp.name || !emp.email) throw new Error('Name and email are required');
      if (db.users.some((u) => u.email.toLowerCase() === emp.email)) throw new Error('Email already exists');
      db.users.push(emp);
      saveDB(db);
      return { user: sanitizeUser(emp) };
    }

    const um = p.match(/^\/api\/users\/(\d+)$/);
    if (um && isAdmin) {
      const uid = Number(um[1]);
      const idx = db.users.findIndex((u) => u.id === uid);
      if (idx < 0) throw new Error('User not found');
      if (method === 'PATCH') {
        const u = db.users[idx];
        if (body.name !== undefined) u.name = body.name;
        if (body.department !== undefined) u.department = body.department;
        if (body.job_title !== undefined) u.job_title = body.job_title;
        if (body.role) u.role = body.role;
        if (body.is_active !== undefined) u.is_active = Boolean(body.is_active);
        if (body.password) {
          u.pwHash = await sha256Hex(HASH_SALT + String(body.password));
          delete u.pw;
        }
        saveDB(db);
        return { user: sanitizeUser(u) };
      }
      if (method === 'DELETE') {
        if (url.searchParams.get('permanent') === '1') {
          db.tasks.forEach((t) => { if (t.assignee_id === uid) t.assignee_id = null; });
          db.users.splice(idx, 1);
        } else {
          db.users[idx].is_active = false;
        }
        saveDB(db);
        return { ok: true };
      }
    }

    if (method === 'GET' && p === '/api/tasks') {
      let list = db.tasks.filter((t) => isAdmin || t.assignee_id === user.id).map((t) => enrichTask(db, t, false));
      const st = url.searchParams.get('status');
      const pr = url.searchParams.get('priority');
      const aid = url.searchParams.get('assignee_id');
      const sc = url.searchParams.get('scope');
      const q = (url.searchParams.get('search') || '').toLowerCase();
      if (st) list = list.filter((t) => t.status === st);
      if (pr) list = list.filter((t) => t.priority === pr);
      if (aid) list = list.filter((t) => String(t.assignee_id) === aid);
      if (sc === 'overdue') list = list.filter((t) => t.is_overdue);
      if (sc === 'active') list = list.filter((t) => t.timer_running);
      if (q) list = list.filter((t) => `${t.title} ${t.description} ${t.assignee_name}`.toLowerCase().includes(q));
      return { tasks: list };
    }

    if ((method === 'POST' && p === '/api/tasks') || (method === 'POST' && p === '/api/ai/quick-create')) {
      if (!isAdmin) throw new Error('Admin access required');
      const parsed = p.includes('ai/quick-create') ? parseNaturalTask(db, body.text) : body;
      const ts = nowIso();
      const task = {
        id: genId(),
        title: String(parsed.title || '').trim(),
        description: String(parsed.description || ''),
        assignee_id: parsed.assignee_id ? Number(parsed.assignee_id) : null,
        created_by: user.id,
        status: 'pending',
        priority: parsed.priority || 'medium',
        category: parsed.category || 'Other Work',
        assigned_minutes: Number(parsed.assigned_minutes || 60),
        actual_seconds: 0,
        active_started_at: null,
        due_at: parsed.due_at || null,
        started_at: null,
        completed_at: null,
        recurring_rule: parsed.recurring_rule || 'none',
        ai_generated: Boolean(p.includes('ai/quick-create') || parsed.ai_generated),
        completion_notes: '',
        created_at: ts,
        updated_at: ts,
      };
      db.tasks.unshift(task);
      (parsed.subtasks || []).forEach((title, i) => {
        db.subtasks.push({ id: genId(), task_id: task.id, title, is_done: false, sort_order: i });
      });
      db.task_logs.push({ id: genId(), task_id: task.id, user_id: user.id, action: 'created', note: 'Task assigned', created_at: ts });
      if (task.assignee_id) addNotif(db, task.assignee_id, task.id, 'assigned', `New Task: ${task.title}`, `${task.priority.toUpperCase()} • ${task.assigned_minutes}m`);
      saveDB(db);
      return { task: enrichTask(db, task, true), parsed };
    }

    if (method === 'POST' && p === '/api/ai/parse-task') {
      return { parsed: parseNaturalTask(db, body.text || '') };
    }

    if (method === 'POST' && p === '/api/ai/suggest-assignee') {
      const staff = db.users.filter((u) => u.is_active && u.role === 'staff').sort((a, b) =>
        db.tasks.filter((t) => t.assignee_id === a.id && t.status !== 'completed').length -
        db.tasks.filter((t) => t.assignee_id === b.id && t.status !== 'completed').length
      );
      return { suggested: staff[0] ? { ...sanitizeUser(staff[0]), active_tasks: db.tasks.filter((t) => t.assignee_id === staff[0].id && t.status !== 'completed').length } : null };
    }

    const tsm = p.match(/^\/api\/tasks\/(\d+)\/status$/);
    if (method === 'POST' && tsm) {
      const t = db.tasks.find((x) => x.id === Number(tsm[1]));
      if (!t) throw new Error('Task not found');
      const oldStatus = t.status;
      const ns = body.status;
      const note = String(body.note || '').trim();
      const isStartingAnother = (ns === 'started' || ns === 'in_process');
      const otherRunning = isStartingAnother
        ? db.tasks.filter((x) => x.assignee_id === user.id && x.active_started_at && x.id !== t.id)
        : [];
      const requiresNote = (
        ns === 'paused' ||
        ns === 'completed' ||
        ns === 'pending' ||
        (oldStatus !== 'pending' && oldStatus !== ns) ||
        otherRunning.length > 0
      );
      if (requiresNote && !note) {
        throw new Error('Please add a note before stopping or switching tasks.');
      }
      const nowMs = Date.now();
      const ts = nowIso();
      for (const prev of otherRunning) {
        prev.actual_seconds += Math.max(0, Math.floor((nowMs - prev.active_started_at) / 1000));
        prev.active_started_at = null;
        prev.status = 'paused';
        prev.updated_at = ts;
        prev.completion_notes = prev.completion_notes ? `${prev.completion_notes}\n[Stopped] ${note}` : `[Stopped] ${note}`;
        db.task_logs.push({ id: genId(), task_id: prev.id, user_id: user.id, action: 'status_changed', old_value: 'in_process', new_value: 'paused', note, created_at: ts });
      }
      if (ns === 'started' || ns === 'in_process') {
        if (!t.started_at) t.started_at = ts;
        if (!t.active_started_at) t.active_started_at = nowMs;
        if (oldStatus !== 'pending' && oldStatus !== ns && note) {
          const label = ns === 'in_process' ? 'In Process' : 'Started';
          t.completion_notes = t.completion_notes ? `${t.completion_notes}\n[Changed → ${label}] ${note}` : `[Changed → ${label}] ${note}`;
        }
      } else {
        if (t.active_started_at) {
          t.actual_seconds += Math.max(0, Math.floor((nowMs - t.active_started_at) / 1000));
          t.active_started_at = null;
        }
        if (ns === 'completed') {
          t.completed_at = ts;
          if (note) t.completion_notes = note;
        } else if (ns === 'paused' && note) {
          t.completion_notes = t.completion_notes ? `${t.completion_notes}\n[Stopped] ${note}` : `[Stopped] ${note}`;
        } else if (ns === 'pending' && note) {
          t.completed_at = null;
          t.completion_notes = t.completion_notes ? `${t.completion_notes}\n[Reset to Pending] ${note}` : `[Reset to Pending] ${note}`;
        }
      }
      t.status = ns;
      t.updated_at = ts;
      db.task_logs.push({ id: genId(), task_id: t.id, user_id: user.id, action: 'status_changed', old_value: oldStatus, new_value: ns, note: note || `Marked ${ns.replace('_', ' ')}`, created_at: ts });
      if (oldStatus !== ns) {
        if (!isAdmin) {
          notifyAdmins(db, t.id, 'status', `${ns.toUpperCase()}: ${t.title}`, `${user.name} marked this task as ${ns.replace('_', ' ')}${note ? ` — ${note.slice(0, 100)}` : ''}`);
        } else if (t.assignee_id && t.assignee_id !== user.id) {
          addNotif(db, t.assignee_id, t.id, 'status', `Status Updated: ${t.title}`, `${user.name} changed status to ${ns.replace('_', ' ')}.`);
        }
      }
      saveDB(db);
      return { task: enrichTask(db, t, true), paused_previous: otherRunning.map((x) => x.id) };
    }

    const tm = p.match(/^\/api\/tasks\/(\d+)$/);
    if (tm) {
      const tid = Number(tm[1]);
      const idx = db.tasks.findIndex((x) => x.id === tid);
      if (idx < 0) throw new Error('Task not found');
      if (method === 'GET') {
        const enriched = enrichTask(db, db.tasks[idx], true);
        if (enriched.attachments && enriched.attachments.length) {
          await hydrateAttachmentBlobs(enriched.attachments);
        }
        return { task: enriched };
      }
      if (method === 'PATCH' && isAdmin) {
        const cur = db.tasks[idx];
        const { change_note, note, ...fields } = body;
        const changeNote = String(change_note || note || '').trim();
        const changed = ['title', 'description', 'assignee_id', 'priority', 'category', 'assigned_minutes', 'due_at', 'recurring_rule']
          .some((k) => fields[k] !== undefined && String(fields[k] ?? '') !== String(cur[k] ?? ''));
        if (changed && !changeNote) {
          throw new Error('Please add a note explaining why you are changing this task.');
        }
        Object.assign(cur, fields, { updated_at: nowIso() });
        if (changeNote) {
          cur.completion_notes = cur.completion_notes ? `${cur.completion_notes}\n[Changed] ${changeNote}` : `[Changed] ${changeNote}`;
          db.task_logs.push({ id: genId(), task_id: cur.id, user_id: user.id, action: 'updated', note: changeNote, created_at: nowIso() });
        }
        saveDB(db);
        return { task: enrichTask(db, cur, true) };
      }
      if (method === 'DELETE' && isAdmin) {
        db.tasks.splice(idx, 1);
        saveDB(db);
        return { ok: true };
      }
    }

    const subAdd = p.match(/^\/api\/tasks\/(\d+)\/subtasks$/);
    if (method === 'POST' && subAdd) {
      const sub = { id: genId(), task_id: Number(subAdd[1]), title: String(body.title || ''), is_done: false, sort_order: db.subtasks.length };
      db.subtasks.push(sub);
      saveDB(db);
      return { subtask: sub };
    }

    const subMod = p.match(/^\/api\/subtasks\/(\d+)$/);
    if (subMod) {
      const idx = db.subtasks.findIndex((s) => s.id === Number(subMod[1]));
      if (idx < 0) throw new Error('Subtask not found');
      if (method === 'PATCH') db.subtasks[idx].is_done = Boolean(body.is_done);
      if (method === 'DELETE') db.subtasks.splice(idx, 1);
      saveDB(db);
      return { ok: true };
    }

    const cm = p.match(/^\/api\/tasks\/(\d+)\/comments$/);
    if (method === 'POST' && cm) {
      const taskId = Number(cm[1]);
      const note = String(body.note || '').trim();
      const silent = Boolean(body.silent && isAdmin);
      db.task_logs.push({ id: genId(), task_id: taskId, user_id: user.id, action: silent ? 'admin_note' : 'comment', note, created_at: nowIso() });
      const tk = db.tasks.find((t) => t.id === taskId);
      if (tk && !silent && note) {
        if (isAdmin && tk.assignee_id && tk.assignee_id !== user.id) {
          addNotif(db, tk.assignee_id, taskId, 'status', `Comment on: ${tk.title}`, `${user.name}: ${note.slice(0, 120)}`);
        } else if (!isAdmin) {
          notifyAdmins(db, taskId, 'status', `Update from ${user.name}: ${tk.title}`, note.slice(0, 140));
        }
      }
      saveDB(db);
      return { ok: true };
    }

    if (method === 'POST' && p === '/api/activity/attachments') {
      if (!db.attachments) db.attachments = [];
      if (!db.nextIds.attachment) db.nextIds.attachment = 1;
      const sz = Number(body.size_bytes || 0);
      if (sz > 3 * 1024 * 1024) throw new Error('On GitHub Pages browser mode, max file size is ~3 MB per file (use localhost/Render server for up to 25 MB files).');
      const attId = genId();
      const dataUrl = String(body.data_base64 || '');
      const att = {
        id: attId,
        task_id: null,
        activity_session_id: body.activity_session_id ? Number(body.activity_session_id) : null,
        uploaded_by: user.id,
        uploader_name: user.name,
        original_name: String(body.name || 'file'),
        mime_type: String(body.mime_type || 'application/octet-stream'),
        size_bytes: sz,
        kind: 'activity',
        created_at: nowIso(),
      };
      if (dataUrl) {
        blobMemoryCache.set(attId, dataUrl);
        if (getFbUrl()) await fbReq(`/attachment_blobs/id_${attId}`, 'PUT', { data_url: dataUrl }, 25000);
      }
      db.attachments.unshift(att);
      saveDB(db);
      return { attachment: { ...att, data_url: dataUrl } };
    }

    const attAdd = p.match(/^\/api\/tasks\/(\d+)\/attachments$/);
    if (method === 'POST' && attAdd) {
      if (!db.attachments) db.attachments = [];
      if (!db.nextIds.attachment) db.nextIds.attachment = 1;
      const sz = Number(body.size_bytes || 0);
      if (sz > 3 * 1024 * 1024) throw new Error('On GitHub Pages browser mode, max file size is ~3 MB per file (use localhost/Render server for up to 25 MB files).');
      const attId = genId();
      const dataUrl = String(body.data_base64 || '');
      const att = {
        id: attId,
        task_id: Number(attAdd[1]),
        uploaded_by: user.id,
        uploader_name: user.name,
        original_name: String(body.name || 'file'),
        mime_type: String(body.mime_type || 'application/octet-stream'),
        size_bytes: sz,
        created_at: nowIso(),
      };
      if (dataUrl) {
        blobMemoryCache.set(attId, dataUrl);
        if (getFbUrl()) await fbReq(`/attachment_blobs/id_${attId}`, 'PUT', { data_url: dataUrl }, 25000);
      }
      db.attachments.unshift(att);
      db.task_logs.push({ id: genId(), task_id: att.task_id, user_id: user.id, action: 'attachment', note: `Uploaded file: ${att.original_name}`, created_at: nowIso() });
      const tk = db.tasks.find((t) => t.id === att.task_id);
      if (!isAdmin) {
        notifyAdmins(db, att.task_id, 'status', `File Uploaded: ${tk ? tk.title : 'Task'}`, `${user.name} uploaded ${att.original_name}.`);
      } else if (tk && tk.assignee_id && tk.assignee_id !== user.id) {
        addNotif(db, tk.assignee_id, att.task_id, 'assigned', `Document Attached: ${tk.title}`, `${user.name} attached "${att.original_name}" to your task.`);
      }
      saveDB(db);
      return { attachment: { ...att, data_url: dataUrl } };
    }
    const attDel = p.match(/^\/api\/attachments\/(\d+)$/);
    if (method === 'DELETE' && attDel) {
      db.attachments = (db.attachments || []).filter((a) => a.id !== Number(attDel[1]));
      saveDB(db);
      return { ok: true };
    }

    if (method === 'GET' && p === '/api/notifications') {
      const mine = db.notifications.filter((n) => n.user_id === user.id);
      return { notifications: mine, unread_count: mine.filter((n) => !n.is_read).length };
    }
    const nrm = p.match(/^\/api\/notifications\/(\d+)\/read$/);
    if (method === 'POST' && nrm) {
      const n = db.notifications.find((x) => x.id === Number(nrm[1]));
      if (n) n.is_read = true;
      saveDB(db, false);
      return { ok: true };
    }
    if (method === 'POST' && p === '/api/notifications/read-all') {
      db.notifications.forEach((n) => { if (n.user_id === user.id) n.is_read = true; });
      saveDB(db, false);
      return { ok: true };
    }

    if (method === 'GET' && p === '/api/reports') {
      return { reports: db.daily_reports };
    }
    if (method === 'POST' && p === '/api/reports/generate') {
      const rep = buildReport(db, body.date || todayStr());
      saveDB(db);
      return { report: rep };
    }
    const rm = p.match(/^\/api\/reports\/(\d{4}-\d{2}-\d{2})$/);
    if (method === 'GET' && rm) {
      const rep = buildReport(db, rm[1]);
      const allAtts = (db.attachments || []).map((a) => {
        const tk = a.task_id ? db.tasks.find((t) => t.id === a.task_id) : null;
        const sess = a.activity_session_id ? db.activity_sessions.find((s) => s.id === a.activity_session_id) : null;
        return {
          ...a,
          task_title: tk ? tk.title : (sess ? `Activity: ${sess.activity_type}` : 'General Work'),
          assignee_id: tk ? tk.assignee_id : a.uploaded_by,
          kind: a.kind || (a.task_id ? 'task' : 'activity'),
        };
      });
      const daySessions = db.activity_sessions
        .filter((s) => dateOf(s.started_at) === rm[1])
        .map((s) => {
          const u = db.users.find((x) => x.id === s.user_id);
          const tk = s.task_id ? db.tasks.find((t) => t.id === s.task_id) : null;
          return {
            ...s,
            user_name: u ? u.name : 'Unknown',
            avatar_color: u ? u.avatar_color : '#64748b',
            task_title: tk ? tk.title : (s.task_title || null),
            effective_seconds: effectiveSessionSeconds(s),
            proof_files: allAtts.filter((a) => a.activity_session_id === s.id),
          };
        });
      const dayAtts = allAtts.filter((a) => {
        if (dateOf(a.created_at) === rm[1]) return true;
        if (a.task_id) {
          const tk = db.tasks.find((t) => t.id === a.task_id);
          return tk && (dateOf(tk.created_at) === rm[1] || tk.status !== 'completed');
        }
        return false;
      });
      if (dayAtts.length) {
        await hydrateAttachmentBlobs(dayAtts);
      }
      rep.attachments = dayAtts;
      rep.activity_sessions = daySessions;
      rep.tasks = rep.tasks.map((t) => ({
        ...t,
        proof_files: dayAtts.filter((a) => a.task_id === t.id),
        stop_notes: db.task_logs.filter((l) => l.task_id === t.id && (isAdmin ? ['status_changed', 'updated', 'comment', 'admin_note'] : ['status_changed', 'updated', 'comment']).includes(l.action) && String(l.note || '').trim()).slice(-10).reverse(),
      }));
      const filterUid = isAdmin ? Number(url.searchParams.get('user_id') || 0) : user.id;
      if (filterUid > 0) {
        rep.staff_breakdown = rep.staff_breakdown.filter((s) => s.user_id === filterUid);
        if (rep.staff_breakdown.length === 0) {
          const fu = db.users.find((u) => u.id === filterUid);
          const fAct = getActivitySummary(db, rm[1], filterUid).users[0];
          if (fu) {
            rep.staff_breakdown = [{
              user_id: fu.id,
              name: fu.name,
              email: fu.email,
              department: fu.department,
              avatar_color: fu.avatar_color,
              assigned: 0,
              completed: 0,
              in_process: 0,
              overdue: 0,
              assigned_minutes: 0,
              actual_minutes: 0,
              completion_rate: 0,
              calling_seconds: fAct ? fAct.calling_seconds : 0,
              email_seconds: fAct ? fAct.email_seconds : 0,
              other_seconds: fAct ? fAct.other_seconds : 0,
              break_seconds: fAct ? fAct.break_seconds : 0,
              calling_minutes: fAct ? Math.round(fAct.calling_seconds / 60) : 0,
              email_minutes: fAct ? Math.round(fAct.email_seconds / 60) : 0,
              other_minutes: fAct ? Math.round(fAct.other_seconds / 60) : 0,
              break_minutes: fAct ? Math.round(fAct.break_seconds / 60) : 0,
              call_count: fAct ? fAct.call_count : 0,
              email_count: fAct ? fAct.email_count : 0,
              over_break_limit: fAct ? fAct.over_break_limit : false,
            }];
          }
        }
        rep.tasks = rep.tasks.filter((t) => t.assignee_id === filterUid);
        rep.activity_sessions = daySessions.filter((s) => s.user_id === filterUid);
        rep.attachments = dayAtts.filter((a) => a.uploaded_by === filterUid || a.assignee_id === filterUid);
        const sb = rep.staff_breakdown[0];
        if (sb) {
          const noteCount = rep.activity_sessions.filter((s) => String(s.note || '').trim()).length;
          rep.stats = { ...rep.stats, total: sb.assigned, completed: sb.completed, in_process: sb.in_process, overdue: sb.overdue, assigned_minutes: sb.assigned_minutes, actual_minutes: sb.actual_minutes, completion_rate: sb.completion_rate };
          rep.summary_text = `${sb.name} (${rm[1]}): ${sb.completed}/${sb.assigned} tasks completed (${sb.completion_rate}%), ${sb.overdue} overdue. Activity — Calling: ${sb.calling_minutes || 0}m (${sb.call_count || 0} calls), Email: ${sb.email_minutes || 0}m (${sb.email_count || 0} emails), Other: ${sb.other_minutes || 0}m, Break: ${sb.break_minutes || 0}m · ${rep.activity_sessions.length} session(s), ${noteCount} with notes, ${rep.attachments.length} file(s).`;
          rep.ai_highlights = { ...rep.ai_highlights, highlights: [rep.summary_text] };
        }
      }
      return { report: rep };
    }

    if (method === 'GET' && p === '/api/settings' && isAdmin) {
      const cfg = loadGhCfg();
      return {
        settings: { ...db.settings, github_enabled: cfg.enabled ? 'true' : 'false', github_owner: cfg.owner || 'opmaeducareer', github_repo: cfg.repo || 'opma-staff-data', github_folder: cfg.folder || 'opma-data', github_token_configured: Boolean(cfg.token), github_token: cfg.token ? '••••••••' + cfg.token.slice(-4) : '' },
        automation: { enabled: db.settings.automation_enabled === 'true', last_run_at: nowIso() },
        firebase: { enabled: false },
        github: { enabled: Boolean(cfg.enabled), owner: cfg.owner, repo: cfg.repo, last_sync_at: cfg.last_sync_at, last_sync_status: cfg.last_sync_status, last_sync_error: cfg.last_sync_error },
      };
    }

    if (method === 'PATCH' && p === '/api/settings' && isAdmin) {
      const cfg = loadGhCfg();
      if (body.github_enabled !== undefined) cfg.enabled = body.github_enabled === 'true';
      if (body.github_owner !== undefined) cfg.owner = body.github_owner;
      if (body.github_repo !== undefined) cfg.repo = body.github_repo;
      if (body.github_folder !== undefined) cfg.folder = body.github_folder;
      if (body.github_token && !String(body.github_token).startsWith('••••')) cfg.token = body.github_token;
      saveGhCfg(cfg);
      Object.assign(db.settings, body, { github_token: '' });
      saveDB(db, false);
      return { settings: { ...db.settings }, automation: { enabled: true } };
    }

    if (method === 'POST' && p === '/api/github/test' && isAdmin) {
      const cfg = loadGhCfg();
      const me = await ghApi('/user', cfg.token);
      return { ok: true, login: me.login };
    }

    if (method === 'POST' && p === '/api/github/create-repo' && isAdmin) {
      const cfg = loadGhCfg();
      const me = await ghApi('/user', cfg.token);
      const repoName = cfg.repo || 'opma-staff-data';
      try {
        await ghApi(`/repos/${me.login}/${repoName}`, cfg.token);
        return { owner: me.login, repo: repoName, created: false };
      } catch {
        await ghApi('/user/repos', cfg.token, 'POST', { name: repoName, private: true, auto_init: true });
        return { owner: me.login, repo: repoName, created: true };
      }
    }

    if (method === 'POST' && p === '/api/github/sync' && isAdmin) {
      const cfg = loadGhCfg();
      await pushToGitHub(db, cfg);
      return { ok: true, owner: cfg.owner, repo: cfg.repo, counts: { users: db.users.length, tasks: db.tasks.length, reports: db.daily_reports.length } };
    }

    if (method === 'GET' && p === '/api/automation/logs') {
      return { logs: db.automation_runs, automation: { enabled: true } };
    }
    if (method === 'POST' && p === '/api/automation/run') {
      addAutoLog(db, 'manual_cycle', 'ok', 'Automation check completed.');
      saveDB(db, false);
      return { ok: true, spawned: 0, reminded: 0, escalated: 0 };
    }

    return { ok: true };
  }

  return {
    get: (p) => request(p, { method: 'GET' }),
    post: (p, body) => request(p, { method: 'POST', body }),
    patch: (p, body) => request(p, { method: 'PATCH', body }),
    del: (p) => request(p, { method: 'DELETE' }),
    startLiveSync,
    stopLiveSync,
    pullNow: () => pullFromFirebase(true),
    getFirebaseSyncStatus: () => ({ ...FB_SYNC_STATUS, url: getFbUrl() }),
  };
})();
