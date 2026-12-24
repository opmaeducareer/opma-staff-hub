'use strict';

(() => {
  const state = {
    user: null,
    companyName: 'OPMA.in Staff Hub',
    view: 'dashboard',
    taskLayout: 'list', // 'list' | 'board'
    taskFilters: { search: '', status: '', priority: '', assignee_id: '', scope: '' },
    reportDate: todayStr(),
    reportUserId: '',
    users: [],
    tasks: [],
    notifications: [],
    unreadCount: 0,
    dashboard: null,
    myActivity: null,
    myTodayCounts: { call_count: 0, email_count: 0 },
    automation: null,
    sse: null,
    ticker: null,
    soundEnabled: localStorage.getItem('tf_sound') !== '0',
    theme: localStorage.getItem('tf_theme') || 'light',
  };

  const ACT_META = {
    calling: { label: 'Calling', icon: '📞' },
    email: { label: 'Email', icon: '✉️' },
    other: { label: 'Other Work', icon: '📋' },
    break: { label: 'Break', icon: '☕' },
    idle: { label: 'Idle', icon: '⏹' },
  };

  function actBadge(type) {
    const m = ACT_META[type] || ACT_META.idle;
    return `<span class="act-badge act-badge-${esc(type || 'idle')}">${m.icon} ${esc(m.label)}</span>`;
  }

  function updateCounterButtons(todayUser = null) {
    if (todayUser) {
      state.myTodayCounts = {
        call_count: Number(todayUser.call_count || 0),
        email_count: Number(todayUser.email_count || 0),
      };
    }
    const cBtn = document.getElementById('act-add-call');
    const eBtn = document.getElementById('act-add-email');
    if (cBtn) cBtn.textContent = state.myTodayCounts.call_count > 0 ? `📞 +1 Call (${state.myTodayCounts.call_count})` : '📞 +1 Call';
    if (eBtn) eBtn.textContent = state.myTodayCounts.email_count > 0 ? `✉️ +1 Email (${state.myTodayCounts.email_count})` : '✉️ +1 Email';
  }

  function fmtWorkDur(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s > 0 && s < 60) return `${s}s`;
    return fmtDurMin(Math.round(s / 60));
  }

  function renderActivityBar() {
    updateCounterButtons();
    const bar = document.getElementById('activity-bar');
    if (!bar) return;
    const active = state.myActivity;
    const type = active ? active.activity_type : 'idle';
    bar.querySelectorAll('.act-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-act') === type);
    });
    const timer = document.getElementById('act-live-timer');
    if (timer) {
      if (active && active.started_at) {
        const secs = Math.max(0, Math.floor((Date.now() - Date.parse(active.started_at)) / 1000));
        const mins = Math.floor(secs / 60);
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        const label = active.task_title ? `${(ACT_META[type] || ACT_META.idle).icon} ${active.task_title.slice(0, 22)}` : `${(ACT_META[type] || ACT_META.idle).icon} ${(ACT_META[type] || ACT_META.idle).label}`;
        timer.className = `timer-pill ${type === 'break' ? 'warn' : 'running'}`;
        timer.textContent = `${label} · ${h}h ${String(m).padStart(2, '0')}m`;
      } else {
        timer.className = 'timer-pill';
        timer.textContent = 'Not Started';
      }
    }
  }

  async function refreshActivityTaskDropdown() {
    const sel = document.getElementById('act-task-select');
    if (!sel || !state.user) return;
    try {
      const res = await API.get('/api/tasks');
      const openTasks = (res.tasks || []).filter((t) => t.status !== 'completed' && (state.user.role === 'admin' || t.assignee_id === state.user.id));
      const curVal = sel.value || String(state.myActivity?.task_id || '');
      sel.innerHTML = `<option value="">General work (no task)</option>` + openTasks.map((t) =>
        `<option value="${t.id}" ${String(t.id) === curVal ? 'selected' : ''}>#${t.id} ${esc(t.title.slice(0, 42))}${state.user.role === 'admin' ? ` (${esc(t.assignee_name)})` : ''}</option>`
      ).join('');
    } catch { /* ignore */ }
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();
  }

  function fmtDurMin(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h === 0) return `${rem}m`;
    if (rem === 0) return `${h}h`;
    return `${h}h ${rem}m`;
  }

  function fmtTaskTimeLabel(minutes) {
    const m = Math.max(0, Math.round(Number(minutes) || 0));
    if (m === 240) return '4h (Half Day)';
    if (m === 480) return '8h (Full Day)';
    return fmtDurMin(m);
  }

  function fmtTimer(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
  }

  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtRelative(iso) {
    if (!iso) return '';
    const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  function toDatetimeLocalValue(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const STATUS_META = {
    pending: { label: 'Pending', cls: 'status-pending' },
    started: { label: 'Started', cls: 'status-started' },
    in_process: { label: 'In Process', cls: 'status-in_process' },
    paused: { label: 'Paused', cls: 'status-paused' },
    completed: { label: 'Completed', cls: 'status-completed' },
  };

  function statusBadge(status) {
    const m = STATUS_META[status] || STATUS_META.pending;
    return `<span class="badge ${m.cls}">${esc(m.label)}</span>`;
  }

  function prioBadge(p) {
    return `<span class="badge prio-${esc(p)}">${esc(String(p || 'medium').toUpperCase())}</span>`;
  }

  function liveElapsedSeconds(t) {
    let sec = Number(t.actual_seconds || 0);
    if (t.active_started_at) {
      sec += Math.max(0, Math.floor((Date.now() - Number(t.active_started_at)) / 1000));
    }
    return sec;
  }

  function timerPillHtml(t) {
    const elapsed = liveElapsedSeconds(t);
    const assignedSec = Math.max(60, Number(t.assigned_minutes || 60) * 60);
    let cls = '';
    if (elapsed > assignedSec) cls = 'over';
    else if (elapsed >= assignedSec * 0.85) cls = 'warn';
    else if (t.timer_running) cls = 'running';
    return `<span class="timer-pill ${cls}" data-timer-task="${t.id}" data-actual="${Number(t.actual_seconds || 0)}" data-active-start="${t.active_started_at || ''}" data-assigned-min="${t.assigned_minutes || 60}">${t.timer_running ? '● ' : ''}${fmtTimer(elapsed)} / ${fmtDurMin(t.assigned_minutes)}</span>`;
  }

  function toast(message, type = 'info') {
    const wrap = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  function playChime() {
    if (!state.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.34);
    } catch { /* ignore */ }
  }

  function showDesktopNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      new Notification(title, { body });
    } catch { /* ignore */ }
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('tf_theme', state.theme);
  }

  function openModal(html, wide = false) {
    const overlay = document.getElementById('modal-overlay');
    const box = document.getElementById('modal-box');
    box.className = `modal-box${wide ? ' wide' : ''}`;
    box.innerHTML = html;
    overlay.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('modal-box').innerHTML = '';
  }

  function updateClock() {
    const el = document.getElementById('topbar-clock');
    if (el) {
      el.textContent = new Date().toLocaleString([], {
        weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
    }
  }

  function tickTimers() {
    updateClock();
    renderActivityBar();
    document.querySelectorAll('[data-act-start]').forEach((el) => {
      const startMs = Number(el.getAttribute('data-act-start'));
      if (!startMs) return;
      el.textContent = fmtTimer(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    });
    document.querySelectorAll('[data-timer-task]').forEach((el) => {
      const start = Number(el.getAttribute('data-active-start'));
      if (!start) return;
      const base = Number(el.getAttribute('data-actual') || 0);
      const assignedSec = Math.max(60, Number(el.getAttribute('data-assigned-min') || 60) * 60);
      const elapsed = base + Math.max(0, Math.floor((Date.now() - start) / 1000));
      el.textContent = `● ${fmtTimer(elapsed)} / ${fmtDurMin(assignedSec / 60)}`;
      el.classList.remove('running', 'warn', 'over');
      if (elapsed > assignedSec) el.classList.add('over');
      else if (elapsed >= assignedSec * 0.85) el.classList.add('warn');
      else el.classList.add('running');
    });
    const big = document.getElementById('focus-big-clock');
    if (big) {
      const start = Number(big.getAttribute('data-active-start'));
      if (start) {
        const base = Number(big.getAttribute('data-actual') || 0);
        big.textContent = fmtTimer(base + Math.max(0, Math.floor((Date.now() - start) / 1000)));
      }
    }
  }

  function connectSSE() {
    if (state.sse) {
      state.sse.close();
      state.sse = null;
    }
    if (window.API && typeof window.API.startLiveSync === 'function') {
      window.API.startLiveSync((evt) => {
        if (evt && Array.isArray(evt.newNotifs) && evt.newNotifs.length > 0) {
          evt.newNotifs.forEach((n) => {
            playChime();
            showDesktopNotification(n.title, n.message);
            toast(n.title, n.type === 'overdue' ? 'error' : n.type === 'reminder' ? 'warn' : 'info');
          });
          loadNotifications();
        }
        if (evt && evt.changed) {
          loadNotifications();
          const modalOpen = !document.getElementById('modal-overlay').classList.contains('hidden');
          if (!modalOpen && ['dashboard', 'tasks', 'focus', 'staff', 'reports'].includes(state.view)) {
            renderView(false);
          }
          refreshActivityTaskDropdown();
        }
      });
      return;
    }
    if (location.hostname.endsWith('github.io') || location.protocol === 'file:') return; const es = new EventSource('/api/events');
    es.addEventListener('notification', (e) => {
      try {
        const n = JSON.parse(e.data);
        state.notifications.unshift(n);
        state.unreadCount += 1;
        renderNotifUI();
        playChime();
        showDesktopNotification(n.title, n.message);
        toast(n.title, n.type === 'overdue' ? 'error' : n.type === 'reminder' ? 'warn' : 'info');
      } catch { /* ignore */ }
    });
    const refreshCurrent = () => {
      if (['dashboard', 'tasks', 'focus', 'staff'].includes(state.view)) {
        renderView(false);
      }
    };
    es.addEventListener('task_created', refreshCurrent);
    es.addEventListener('task_updated', refreshCurrent);
    es.addEventListener('task_deleted', refreshCurrent);
    es.addEventListener('activity_updated', (e) => {
      try {
        const d = JSON.parse(e.data);
        if (d.user_id === state.user?.id && d.activity_type) {
          state.myActivity = d.activity_type === 'idle' ? null : {
            ...(state.myActivity || {}),
            activity_type: d.activity_type,
            task_id: d.task_id || null,
            note: d.note || '',
            started_at: d.started_at || new Date().toISOString(),
          };
          renderActivityBar();
        }
      } catch { /* ignore */ }
      if (state.view === 'dashboard' || state.view === 'reports') renderView(false);
    });
    es.addEventListener('report_generated', () => {
      if (state.view === 'reports') renderView(false);
    });
    es.addEventListener('automation_run', () => {
      if (state.view === 'automation' || state.view === 'dashboard') renderView(false);
    });
    state.sse = es;
  }

  function renderNotifUI() {
    const badge = document.getElementById('notif-badge');
    if (state.unreadCount > 0) {
      badge.textContent = state.unreadCount > 99 ? '99+' : String(state.unreadCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    const list = document.getElementById('notif-list');
    if (!state.notifications.length) {
      list.innerHTML = `<div class="empty-state">No notifications yet.</div>`;
      return;
    }
    list.innerHTML = state.notifications.map((n) => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-nid="${n.id}" data-task-id="${n.task_id || ''}">
        <span class="notif-dot ${esc(n.type)}"></span>
        <div class="flex-1">
          <strong>${esc(n.title)}</strong>
          <p>${esc(n.message)}</p>
          <small>${fmtRelative(n.created_at)}</small>
        </div>
      </div>
    `).join('');

    list.querySelectorAll('.notif-item').forEach((item) => {
      item.addEventListener('click', async () => {
        const id = Number(item.getAttribute('data-nid'));
        const taskId = Number(item.getAttribute('data-task-id'));
        try {
          await API.post(`/api/notifications/${id}/read`);
          const found = state.notifications.find((x) => x.id === id);
          if (found && !found.is_read) {
            found.is_read = true;
            state.unreadCount = Math.max(0, state.unreadCount - 1);
            renderNotifUI();
          }
          document.getElementById('notif-dropdown').classList.add('hidden');
          if (taskId) openTaskDetail(taskId);
        } catch { /* ignore */ }
      });
    });
  }

  async function loadNotifications() {
    try {
      const res = await API.get('/api/notifications');
      state.notifications = res.notifications || [];
      state.unreadCount = res.unread_count || 0;
      renderNotifUI();
    } catch { /* ignore */ }
  }

  async function loadUsers() {
    try {
      const res = await API.get('/api/users');
      state.users = res.users || [];
    } catch {
      state.users = [];
    }
  }

  function updateSidebarUser() {
    const u = state.user;
    if (!u) return;
    document.getElementById('sidebar-company-name').textContent = state.companyName || 'TaskFlow AI';
    document.getElementById('sidebar-role-badge').textContent = u.role === 'admin' ? 'Manager Portal' : 'Staff Portal';
    const av = document.getElementById('user-avatar');
    av.textContent = initials(u.name);
    av.style.background = u.avatar_color || '#4f46e5';
    document.getElementById('user-name').textContent = u.name;
    document.getElementById('user-title').textContent = u.job_title || u.department || u.role;

    document.querySelectorAll('.admin-only').forEach((el) => {
      el.classList.toggle('hidden', u.role !== 'admin');
    });
  }

  function setView(viewName) {
    if ((viewName === 'staff' || viewName === 'automation') && state.user?.role !== 'admin') {
      viewName = 'dashboard';
    }
    state.view = viewName;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    const titles = {
      dashboard: 'Dashboard',
      tasks: 'Task Board & List',
      focus: 'My Focus & Live Timer',
      staff: 'Staff & Workload',
      reports: 'Daily Reports',
      automation: 'Automation & AI Settings',
    };
    document.getElementById('page-title').textContent = titles[viewName] || 'Dashboard';
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.remove('open');
    renderView(true);
  }

  function workflowButtons(t, compact = false) {
    const cls = compact ? 'btn-xs' : 'btn-sm';
    const cur = `data-cur-status="${esc(t.status)}"`;
    const btns = [];
    if (t.status === 'pending') {
      btns.push(`<button class="btn btn-blue ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="started">▶ Start</button>`);
      btns.push(`<button class="btn btn-soft ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="in_process">⚙ In Process</button>`);
    } else if (t.status === 'started') {
      btns.push(`<button class="btn btn-primary ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="in_process">⚙ In Process</button>`);
      btns.push(`<button class="btn ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="paused">⏸ Pause</button>`);
      btns.push(`<button class="btn btn-emerald ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="completed">✓ Complete</button>`);
    } else if (t.status === 'in_process') {
      btns.push(`<button class="btn ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="paused">⏸ Pause</button>`);
      btns.push(`<button class="btn btn-emerald ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="completed">✓ Complete</button>`);
    } else if (t.status === 'paused') {
      btns.push(`<button class="btn btn-primary ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="in_process">▶ Resume</button>`);
      btns.push(`<button class="btn btn-emerald ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="completed">✓ Complete</button>`);
    } else if (t.status === 'completed') {
      btns.push(`<button class="btn ${cls}" data-action="status" data-task-id="${t.id}" ${cur} data-status="in_process">↺ Reopen</button>`);
    }
    return btns.join('');
  }

  function statusChangeNeedsNote(currentStatus, targetStatus) {
    return (
      targetStatus === 'completed' ||
      targetStatus === 'paused' ||
      targetStatus === 'pending' ||
      (Boolean(currentStatus) && currentStatus !== 'pending' && currentStatus !== targetStatus)
    );
  }

  function getCachedOtherRunningTask(taskId) {
    const pools = [...(state.tasks || []), ...(state.dashboard?.active_timers || []), ...(state.dashboard?.priority_tasks || [])];
    return pools.find((t) =>
      t && t.id !== Number(taskId) && t.timer_running &&
      (!state.user || t.assignee_id === state.user.id)
    ) || null;
  }

  async function findOtherRunningTask(taskId) {
    const cached = getCachedOtherRunningTask(taskId);
    if (cached) return cached;
    try {
      const res = await API.get('/api/tasks?scope=active');
      return (res.tasks || []).find((t) =>
        t.id !== Number(taskId) && t.timer_running &&
        (!state.user || t.assignee_id === state.user.id)
      ) || null;
    } catch {
      return null;
    }
  }

  async function changeTaskStatus(taskId, status, currentStatus = null) {
    const isStarting = status === 'started' || status === 'in_process';
    const otherRunning = isStarting ? await findOtherRunningTask(taskId) : null;
    if (statusChangeNeedsNote(currentStatus, status) || otherRunning) {
      openStatusNoteModal(taskId, status, null, currentStatus, otherRunning);
      return;
    }
    try {
      await API.post(`/api/tasks/${taskId}/status`, { status });
      const labels = { pending: 'Pending', started: 'Started', in_process: 'In Process', paused: 'Paused' };
      toast(`Task marked as ${labels[status] || status}`, 'success');
      await renderView(false);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function uploadFilesToTask(taskId, fileList) {
    const files = Array.from(fileList || []);
    let uploaded = 0;
    for (const f of files) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
      await API.post(`/api/tasks/${taskId}/attachments`, {
        name: f.name,
        mime_type: f.type || 'application/octet-stream',
        size_bytes: f.size,
        data_base64: dataUrl,
      });
      uploaded++;
    }
    return uploaded;
  }

  async function uploadFilesToActivity(sessionId, fileList) {
    const files = Array.from(fileList || []);
    let uploaded = 0;
    for (const f of files) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
      await API.post('/api/activity/attachments', {
        activity_session_id: sessionId || null,
        name: f.name,
        mime_type: f.type || 'application/octet-stream',
        size_bytes: f.size,
        data_base64: dataUrl,
      });
      uploaded++;
    }
    return uploaded;
  }

  function openStatusNoteModal(taskId, targetStatus, onDone = null, currentStatus = null, switchingFromTask = null) {
    const isComplete = targetStatus === 'completed';
    const isPause = targetStatus === 'paused';
    const isReopen = currentStatus === 'completed' && !isComplete;
    const isResume = currentStatus === 'paused' && (targetStatus === 'in_process' || targetStatus === 'started');
    const targetLabel = (STATUS_META[targetStatus] && STATUS_META[targetStatus].label) || targetStatus;
    const proofTaskId = switchingFromTask ? switchingFromTask.id : taskId;

    let heading = `↻ Change Task to ${targetLabel} — Add Note & Proof`;
    let btnLabel = `Save Note & Move to ${targetLabel}`;
    let btnCls = 'btn-primary';
    let placeholder = `Explain what you did and why you are changing this task to ${targetLabel}.`;
    let doneToast = `Task updated to ${targetLabel}`;

    if (switchingFromTask) {
      heading = '↻ Switch Task — Add Note & Upload Document';
      btnLabel = `Save Note & Switch to ${targetLabel}`;
      placeholder = `Explain what you finished on "${switchingFromTask.title}" and why you are switching to Task #${taskId}.`;
      doneToast = `Paused #${switchingFromTask.id} & switched to #${taskId}`;
    } else if (isComplete) {
      heading = '✓ Complete Task — Add Note & Proof';
      btnLabel = '✓ Save Note & Complete Task';
      btnCls = 'btn-emerald';
      placeholder = 'Explain what you completed, call/email outcomes, client response, etc.';
      doneToast = 'Task completed';
    } else if (isPause) {
      heading = '⏸ Stop / Pause Task — Add Note & Proof';
      btnLabel = '⏸ Save Note & Stop Task';
      btnCls = 'btn-amber';
      placeholder = 'Explain what progress you made and why you are stopping/pausing this task.';
      doneToast = 'Task stopped/paused';
    } else if (isReopen) {
      heading = '↺ Reopen Task — Add Note & Proof';
      btnLabel = '↺ Save Note & Reopen Task';
      placeholder = 'Explain why this completed task is being reopened.';
      doneToast = 'Task reopened';
    } else if (isResume) {
      heading = '▶ Resume Task — Add Note & Proof';
      btnLabel = '▶ Save Note & Resume Task';
      placeholder = 'Briefly note what you will continue working on now.';
      doneToast = 'Task resumed';
    }

    openModal(`
      <div class="modal-head">
        <h2>${heading}</h2>
        <button class="icon-btn" id="m-close">&times;</button>
      </div>
      <form id="status-note-form" class="stack-md">
        ${switchingFromTask ? `<div style="padding:9px 12px;border-radius:9px;background:var(--surface-2);font-size:12.5px;"><strong>Stopping:</strong> #${switchingFromTask.id} ${esc(switchingFromTask.title)}<br/><strong>Switching to:</strong> Task #${taskId} (${esc(targetLabel)})</div>` : ''}
        <div class="field">
          <label>Work Note / Reason <span style="color:var(--rose);">* (Required)</span></label>
          <textarea id="sn-note" required placeholder="${esc(placeholder)}"></textarea>
        </div>
        <div class="field">
          <label>📎 Upload Relevant Document / Proof for Task #${proofTaskId} (Optional — PDF, Images, Screenshots, Word, Excel)</label>
          <input id="sn-files" type="file" multiple />
        </div>
        <div id="sn-error" class="form-error hidden"></div>
        <div class="modal-foot">
          <button type="button" class="btn" id="m-cancel">Cancel</button>
          <button type="submit" class="btn ${btnCls}" id="sn-submit">${btnLabel}</button>
        </div>
      </form>
    `);
    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;

    const minInp = document.getElementById('t-min');
    const minLbl = document.getElementById('t-min-label');
    if (minInp && minLbl) {
      const refreshMinLbl = () => { minLbl.textContent = fmtTaskTimeLabel(Number(minInp.value) || 0); };
      minInp.oninput = refreshMinLbl;
      document.querySelectorAll('[data-time-preset]').forEach((b) => {
        b.onclick = () => { minInp.value = b.getAttribute('data-time-preset'); refreshMinLbl(); };
      });
    }
    document.getElementById('status-note-form').onsubmit = async (e) => {
      e.preventDefault();
      const note = document.getElementById('sn-note').value.trim();
      const errBox = document.getElementById('sn-error');
      const submitBtn = document.getElementById('sn-submit');
      if (!note) {
        errBox.textContent = 'Please enter a note describing what you did or why you are changing/switching this task.';
        errBox.classList.remove('hidden');
        return;
      }
      errBox.classList.add('hidden');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';
      try {
        const files = document.getElementById('sn-files').files;
        let uploadedCount = 0;
        if (files && files.length > 0) {
          uploadedCount = await uploadFilesToTask(proofTaskId, files);
        }
        await API.post(`/api/tasks/${taskId}/status`, { status: targetStatus, note });
        closeModal();
        toast(`${doneToast}${uploadedCount ? ` + ${uploadedCount} document(s) uploaded` : ''}!`, 'success');
        if (onDone) await onDone();
        else await renderView(false);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        submitBtn.textContent = btnLabel;
      }
    };
  }

  function openActivitySwitchModal({ activityType, taskId, onCancel = null }) {
    const cur = state.myActivity;
    const curMeta = ACT_META[cur?.activity_type || 'idle'] || ACT_META.idle;
    const nextMeta = ACT_META[activityType] || ACT_META.idle;
    const proofTaskId = cur?.task_id || taskId || null;
    const switchingFrom = cur ? `${curMeta.icon} ${curMeta.label}${cur.task_title ? ` (#${cur.task_id} ${cur.task_title})` : ''}` : 'Current work';
    const switchingTo = `${nextMeta.icon} ${nextMeta.label}${taskId ? ` (Task #${taskId})` : ''}`;

    const cancelAll = () => {
      closeModal();
      if (onCancel) onCancel();
    };

    openModal(`
      <div class="modal-head">
        <h2>${cur ? `Switch Work — Add Note &amp; Proof` : `${nextMeta.icon} Start ${esc(nextMeta.label)} — Add Note`}</h2>
        <button class="icon-btn" id="m-close">&times;</button>
      </div>
      <form id="act-switch-form" class="stack-md">
        ${cur ? `<div style="padding:9px 12px;border-radius:9px;background:var(--surface-2);font-size:12.5px;"><strong>Stopping:</strong> ${esc(switchingFrom)}<br/><strong>Switching to:</strong> ${esc(switchingTo)}</div>` : ''}
        <div class="field">
          <label>${cur ? 'Note for stopping / changing work' : (activityType === 'break' ? 'Break reason / note' : 'Work note')} <span style="color:var(--rose);">* (Required)</span></label>
          <textarea id="as-note" required placeholder="${activityType === 'break' ? 'e.g., Completed 12 calls, taking 15 min tea/lunch break...' : 'Explain what you finished on the previous task/activity and what you are switching to...'}"></textarea>
        </div>
        ${cur && (cur.activity_type === 'calling' || cur.activity_type === 'email') ? `
          <div class="field">
            <label>${cur.activity_type === 'calling' ? '📞 Add Calls Made (optional)' : '✉️ Add Emails Sent (optional)'}</label>
            <input id="as-count-delta" type="number" min="0" max="500" placeholder="e.g., 5 (adds to today's count)" />
          </div>
        ` : ''}
        <div class="field">
          <label>📎 Upload Relevant Document / Proof${proofTaskId ? ` (Task #${proofTaskId})` : ''} (Optional — PDF, Images, Word, Excel)</label>
          <input id="as-files" type="file" multiple />
        </div>
        <div id="as-error" class="form-error hidden"></div>
        <div class="modal-foot">
          <button type="button" class="btn" id="m-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary" id="as-submit">${cur ? 'Save Note &amp; Switch' : `Save Note &amp; Start ${esc(nextMeta.label)}`}</button>
        </div>
      </form>
    `);
    document.getElementById('m-close').onclick = cancelAll;
    document.getElementById('m-cancel').onclick = cancelAll;
    document.getElementById('act-switch-form').onsubmit = async (e) => {
      e.preventDefault();
      const note = document.getElementById('as-note').value.trim();
      const errBox = document.getElementById('as-error');
      const btn = document.getElementById('as-submit');
      if (!note) {
        errBox.textContent = 'Please add a note before stopping or changing your task/activity.';
        errBox.classList.remove('hidden');
        return;
      }
      errBox.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        const filesEl = document.getElementById('as-files');
        const deltaEl = document.getElementById('as-count-delta');
        const deltaNum = deltaEl ? Math.max(0, Math.round(Number(deltaEl.value) || 0)) : 0;
        if (cur && deltaNum > 0 && (cur.activity_type === 'calling' || cur.activity_type === 'email')) {
          const cntRes = await API.post('/api/activity/counter', { kind: cur.activity_type, delta: deltaNum, note });
          if (cntRes.today_user) updateCounterButtons(cntRes.today_user);
        }
        let uploadedCount = 0;
        const prevSessionId = cur?.id || null;
        const res = await API.post('/api/activity/switch', {
          activity_type: activityType,
          note: cur ? '' : note,
          stop_note: note,
          task_id: activityType === 'break' ? null : taskId,
        });
        if (res.today_user) updateCounterButtons(res.today_user);
        if (filesEl && filesEl.files.length > 0) {
          if (proofTaskId) {
            uploadedCount = await uploadFilesToTask(proofTaskId, filesEl.files);
          } else {
            uploadedCount = await uploadFilesToActivity(prevSessionId || res.stopped?.id || res.active?.id || null, filesEl.files);
          }
        }
        state.myActivity = res.active || null;
        renderActivityBar();
        closeModal();
        const msg = res.active?.task_title
          ? `Switched to ${nextMeta.icon} ${nextMeta.label} on "${res.active.task_title}"`
          : `Switched to ${nextMeta.icon} ${nextMeta.label}`;
        toast(`${msg}${uploadedCount ? ` + ${uploadedCount} document(s) uploaded` : ''}!`, 'success');
        refreshActivityTaskDropdown();
        if (state.view === 'dashboard' || state.view === 'tasks' || state.view === 'reports') renderView(false);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = cur ? 'Save Note & Switch' : `Save Note & Start ${nextMeta.label}`;
      }
    };
  }

  function openCloseWorkModal() {
    const linkedTaskId = state.myActivity?.task_id || Number(document.getElementById('act-task-select')?.value || 0) || null;
    openModal(`
      <div class="modal-head">
        <h2>■ Close Work — Shift Summary &amp; Proof</h2>
        <button class="icon-btn" id="m-close">&times;</button>
      </div>
      <form id="close-work-form" class="stack-md">
        <div class="field">
          <label>Work Summary Note <span style="color:var(--rose);">* (Required — sent to Vijay's Daily Report)</span></label>
          <textarea id="cw-note" required placeholder="Describe what work you finished today (calls made, emails sent, follow-ups, pending items)..."></textarea>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label>📞 Add Calls Made (optional)</label>
            <input id="cw-calls" type="number" min="0" max="500" placeholder="0" />
          </div>
          <div class="field">
            <label>✉️ Add Emails Sent (optional)</label>
            <input id="cw-emails" type="number" min="0" max="500" placeholder="0" />
          </div>
        </div>
        <div class="field">
          <label>📎 Upload Relevant Document / Proof${linkedTaskId ? ` (Task #${linkedTaskId})` : ''} (Optional — PDF, Images, Word, Excel)</label>
          <input id="cw-files" type="file" multiple />
        </div>
        <div id="cw-error" class="form-error hidden"></div>
        <div class="modal-foot">
          <button type="button" class="btn" id="m-cancel">Cancel</button>
          <button type="submit" class="btn btn-danger" id="cw-submit">■ Save Note &amp; Close Work</button>
        </div>
      </form>
    `);
    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;

    const minInp = document.getElementById('t-min');
    const minLbl = document.getElementById('t-min-label');
    if (minInp && minLbl) {
      const refreshMinLbl = () => { minLbl.textContent = fmtTaskTimeLabel(Number(minInp.value) || 0); };
      minInp.oninput = refreshMinLbl;
      document.querySelectorAll('[data-time-preset]').forEach((b) => {
        b.onclick = () => { minInp.value = b.getAttribute('data-time-preset'); refreshMinLbl(); };
      });
    }
    document.getElementById('close-work-form').onsubmit = async (e) => {
      e.preventDefault();
      const note = document.getElementById('cw-note').value.trim();
      const errBox = document.getElementById('cw-error');
      if (!note) {
        errBox.textContent = 'Please add your work summary note before closing.';
        errBox.classList.remove('hidden');
        return;
      }
      const btn = document.getElementById('cw-submit');
      btn.disabled = true; btn.textContent = 'Closing...';
      try {
        const callsAdd = Math.max(0, Math.round(Number(document.getElementById('cw-calls')?.value || 0)));
        const emailsAdd = Math.max(0, Math.round(Number(document.getElementById('cw-emails')?.value || 0)));
        if (callsAdd > 0) {
          const r = await API.post('/api/activity/counter', { kind: 'calling', delta: callsAdd, note });
          if (r.today_user) updateCounterButtons(r.today_user);
        }
        if (emailsAdd > 0) {
          const r = await API.post('/api/activity/counter', { kind: 'email', delta: emailsAdd, note });
          if (r.today_user) updateCounterButtons(r.today_user);
        }
        const filesEl = document.getElementById('cw-files');
        const prevSessionId = state.myActivity?.id || null;
        const res = await API.post('/api/activity/close-work', { note });
        let uploadedCount = 0;
        if (filesEl && filesEl.files.length > 0) {
          if (linkedTaskId) {
            uploadedCount = await uploadFilesToTask(linkedTaskId, filesEl.files);
          } else {
            uploadedCount = await uploadFilesToActivity(res.stopped?.id || prevSessionId || null, filesEl.files);
          }
        }
        state.myActivity = null;
        const u = res.today_user || {};
        updateCounterButtons(u);
        renderActivityBar();
        const cc = Number(u.call_count || 0);
        const ec = Number(u.email_count || 0);
        openModal(`
          <div class="modal-head">
            <h2>■ Work Closed Summary</h2>
            <button class="icon-btn" id="m-close">&times;</button>
          </div>
          <div class="stack-md">
            <div style="padding:10px 12px;border-radius:9px;background:var(--emerald-soft);color:var(--emerald);font-size:13px;"><strong>Saved Note:</strong> ${esc(note)}${uploadedCount ? `<br/><strong>Uploaded:</strong> ${uploadedCount} document(s)` : ''}</div>
            <div class="kpi-grid" style="grid-template-columns:repeat(2,1fr);">
              <div class="kpi-card"><span class="kpi-label">📞 Calling</span><strong class="kpi-val">${fmtWorkDur(u.calling_seconds)}</strong><span class="kpi-sub">${cc} ${cc === 1 ? 'call' : 'calls'} logged</span></div>
              <div class="kpi-card"><span class="kpi-label">✉️ Email</span><strong class="kpi-val">${fmtWorkDur(u.email_seconds)}</strong><span class="kpi-sub">${ec} ${ec === 1 ? 'email' : 'emails'} logged</span></div>
              <div class="kpi-card"><span class="kpi-label">📋 Other Work</span><strong class="kpi-val">${fmtWorkDur(u.other_seconds)}</strong></div>
              <div class="kpi-card kpi-amber"><span class="kpi-label">☕ Break</span><strong class="kpi-val">${fmtWorkDur(u.break_seconds)}</strong></div>
            </div>
            <div class="modal-foot"><button class="btn btn-primary" id="m-done">Done</button></div>
          </div>
        `);
        document.getElementById('m-close').onclick = closeModal;
        document.getElementById('m-done').onclick = closeModal;
        refreshActivityTaskDropdown();
        renderView(false);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        btn.disabled = false; btn.textContent = '■ Save Note & Close Work';
      }
    };
  }

  function bindTaskActions(root) {
    root.querySelectorAll('[data-action="status"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        changeTaskStatus(
          Number(btn.getAttribute('data-task-id')),
          btn.getAttribute('data-status'),
          btn.getAttribute('data-cur-status') || null
        );
      });
    });
    root.querySelectorAll('[data-open-task]').forEach((el) => {
      el.addEventListener('click', () => openTaskDetail(Number(el.getAttribute('data-open-task'))));
    });
  }

  async function renderView(showLoading = false) {
    const c = document.getElementById('view-container');
    if (showLoading) {
      c.innerHTML = `<div class="card empty-state">Loading...</div>`;
    }
    try {
      if (state.view === 'dashboard') await renderDashboard(c);
      else if (state.view === 'tasks') await renderTasksView(c);
      else if (state.view === 'focus') await renderFocusView(c);
      else if (state.view === 'staff') await renderStaffView(c);
      else if (state.view === 'reports') await renderReportsView(c);
      else if (state.view === 'automation') await renderAutomationView(c);
    } catch (err) {
      c.innerHTML = `<div class="card form-error">${esc(err.message)}</div>`;
    }
  }

  // ============ DASHBOARD ============
  async function renderDashboard(container) {
    const d = await API.get('/api/dashboard');
    state.dashboard = d;
    state.automation = d.automation;
    state.myActivity = d.my_activity || null;
    const mySum = (d.activity_summary?.users || []).find((x) => x.user_id === state.user?.id);
    if (mySum) updateCounterButtons(mySum);
    renderActivityBar();
    refreshActivityTaskDropdown();

    const pill = document.getElementById('auto-status-pill');
    pill.classList.toggle('paused', !d.automation.enabled);
    pill.innerHTML = `<span class="pulse-dot"></span><span>${d.automation.enabled ? 'Auto-Pilot Active' : 'Auto-Pilot Paused'}</span>`;

    const overBadge = document.getElementById('nav-overdue-badge');
    if (d.stats.overdue > 0) {
      overBadge.textContent = d.stats.overdue;
      overBadge.classList.remove('hidden');
    } else {
      overBadge.classList.add('hidden');
    }

    const isAdmin = state.user.role === 'admin';
    const aiBarHtml = isAdmin ? `
      <div class="ai-bar">
        <div class="ai-bar-head">
          <h3>✨ AI Quick Task Assignment</h3>
          <span>Provider: ${esc(d.ai_provider.toUpperCase())} • Auto-schedules &amp; notifies staff instantly</span>
        </div>
        <form id="ai-quick-form" class="ai-bar-form">
          <input id="ai-quick-input" placeholder="e.g., Prepare client quote and call ABC Corp by 4pm tomorrow, 45 mins, high priority" required />
          <button type="submit" class="btn btn-ai" id="ai-quick-btn">AI Assign</button>
          <button type="button" class="btn btn-soft" id="ai-preview-btn" style="background:rgba(255,255,255,0.2);color:#fff;">Preview</button>
        </form>
        <div class="ai-examples">
          <span>Try:</span>
          <button type="button" class="ai-chip" data-ex="Call 15 warm leads and send follow-up emails today by 3pm, 45 mins, assign to Anish">Anish: Calling</button>
          <button type="button" class="ai-chip" data-ex="Complete field visit follow-up and marketing email outreach by 5pm, 1 hour, assign to Vivek">Vivek: Field/Email</button>
          <button type="button" class="ai-chip" data-ex="Reconcile monthly accounts invoices and back process sheet by 4pm, 1 hour, assign to Dhiren">Dhiren: Accounts</button>
          <button type="button" class="ai-chip" data-ex="Design social media banner creative for OPMA.in by tomorrow 2pm, 90 mins, assign to Riya">Riya: Design</button>
          <button type="button" class="ai-chip" data-ex="Call digital marketing leads and manage reception desk daily by 11am, 45 mins, assign to Janvi">Janvi: DM/Telecall</button>
        </div>
      </div>
    ` : '';

    const actSum = d.activity_summary || { team_totals: {}, users: [] };
    const at = actSum.team_totals || {};
    const liveBoardHtml = `
      <div class="card">
        <div class="card-head">
          <h3>${isAdmin ? 'OPMA.in Live Team Activity' : 'My Today Activity Summary'}</h3>
          <div class="row-wrap" style="gap:6px;">
            <span class="act-badge act-badge-calling">📞 ${fmtDurMin(Math.round((at.calling_seconds || 0) / 60))} · ${at.call_count || 0} calls</span>
            <span class="act-badge act-badge-email">✉️ ${fmtDurMin(Math.round((at.email_seconds || 0) / 60))} · ${at.email_count || 0} emails</span>
            <span class="act-badge act-badge-other">📋 ${fmtDurMin(Math.round((at.other_seconds || 0) / 60))} other</span>
            <span class="act-badge act-badge-break">☕ ${fmtDurMin(Math.round((at.break_seconds || 0) / 60))} break</span>
          </div>
        </div>
        <div class="live-team-grid">
          ${(actSum.users || []).filter((u) => !isAdmin || u.role === 'staff' || u.current_activity !== 'idle' || u.total_seconds > 0).map((u) => `
            <div class="live-emp-card on-${esc(u.current_activity)}">
              <div class="between">
                <div class="row" style="gap:8px;min-width:0;">
                  <span class="avatar sm" style="background:${esc(u.avatar_color)}">${initials(u.name)}</span>
                  <strong style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.name)}</strong>
                </div>
                ${actBadge(u.current_activity)}
              </div>
              ${u.current_activity !== 'idle' && u.current_started_at_ms ? `<div class="between" style="font-size:11.5px;"><span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(u.current_note || 'Active now')}</span><strong class="mono" data-act-start="${u.current_started_at_ms}">${fmtTimer(u.current_seconds)}</strong></div>` : `<div class="soft" style="font-size:11.5px;">Not clocked in right now</div>`}
              <div class="muted" style="font-size:11px;display:flex;justify-content:space-between;border-top:1px dashed var(--border);padding-top:6px;">
                <span>📞 ${fmtDurMin(Math.round(u.calling_seconds / 60))} (${u.call_count})</span>
                <span>✉️ ${fmtDurMin(Math.round(u.email_seconds / 60))} (${u.email_count})</span>
                <span>📋 ${fmtDurMin(Math.round(u.other_seconds / 60))}</span>
                <span style="${u.over_break_limit ? 'color:var(--rose);font-weight:700;' : ''}">☕ ${fmtDurMin(Math.round(u.break_seconds / 60))}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    container.innerHTML = `
      <div class="stack-lg">
        ${aiBarHtml}
        ${liveBoardHtml}

        <div class="kpi-grid">
          <div class="kpi-card kpi-indigo"><span class="kpi-label">Active / Today</span><strong class="kpi-val">${d.stats.total}</strong><span class="kpi-sub">${d.stats.pending} pending</span></div>
          <div class="kpi-card kpi-blue"><span class="kpi-label">In Process</span><strong class="kpi-val">${d.stats.started + d.stats.in_process}</strong><span class="kpi-sub">${d.stats.paused} paused</span></div>
          <div class="kpi-card kpi-emerald"><span class="kpi-label">Completed</span><strong class="kpi-val">${d.stats.completed}</strong><span class="kpi-sub">${d.stats.completion_rate}% completion rate</span></div>
          <div class="kpi-card kpi-rose"><span class="kpi-label">Overdue</span><strong class="kpi-val">${d.stats.overdue}</strong><span class="kpi-sub">${d.stats.overdue ? 'Escalated automatically' : 'All on schedule'}</span></div>
          <div class="kpi-card"><span class="kpi-label">Assigned Time</span><strong class="kpi-val">${fmtDurMin(d.stats.assigned_minutes)}</strong><span class="kpi-sub">Total estimated</span></div>
          <div class="kpi-card kpi-amber"><span class="kpi-label">Tracked Time</span><strong class="kpi-val">${fmtDurMin(Math.round(d.stats.actual_seconds / 60))}</strong><span class="kpi-sub">Live timers included</span></div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3>${isAdmin ? 'Priority & Active Queue' : 'My Tasks Queue'}</h3>
              <button class="link-btn" id="dash-view-all">View all tasks →</button>
            </div>
            ${d.priority_tasks.length ? `
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Task</th>
                      ${isAdmin ? '<th>Staff</th>' : ''}
                      <th>Status / Timer</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${d.priority_tasks.map((t) => `
                      <tr class="clickable" data-open-task="${t.id}">
                        <td class="task-title-cell">
                          <strong>${t.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span> ' : ''}${esc(t.title)}</strong>
                          <span>${prioBadge(t.priority)} · Due ${fmtDateTime(t.due_at)}${t.subtask_total ? ` · ✓ ${t.subtask_done}/${t.subtask_total}` : ''}${t.attachment_count ? ` · 📎 ${t.attachment_count}` : ''}</span>
                        </td>
                        ${isAdmin ? `<td><div class="row"><span class="avatar sm" style="background:${esc(t.assignee_color)}">${initials(t.assignee_name)}</span><span>${esc(t.assignee_name)}</span></div></td>` : ''}
                        <td><div class="stack-sm" style="gap:4px;align-items:flex-start;">${statusBadge(t.status)}${timerPillHtml(t)}</div></td>
                        <td><div class="row-wrap" style="gap:5px;">${workflowButtons(t, true)}</div></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            ` : `<div class="empty-state">All tasks completed for today! Great job 🎉</div>`}
          </div>

          <div class="stack-md">
            <div class="card">
              <div class="card-head">
                <h3>Live Active Timers</h3>
                <span class="badge status-in_process">${d.active_timers.length} running</span>
              </div>
              ${d.active_timers.length ? `
                <div class="stack-sm">
                  ${d.active_timers.map((t) => `
                    <div class="between" style="padding:9px 11px;border-radius:10px;background:var(--surface-2);cursor:pointer;" data-open-task="${t.id}">
                      <div class="row" style="min-width:0;">
                        <span class="avatar sm" style="background:${esc(t.assignee_color)}">${initials(t.assignee_name)}</span>
                        <div style="min-width:0;">
                          <strong style="display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">${esc(t.title)}</strong>
                          <span class="muted" style="font-size:11.5px;">${esc(t.assignee_name)}</span>
                        </div>
                      </div>
                      ${timerPillHtml(t)}
                    </div>
                  `).join('')}
                </div>
              ` : `<div class="muted" style="font-size:13px;">No active timers running right now. Click <strong>Start</strong> on any task to begin tracking.</div>`}
            </div>

            ${isAdmin ? `
              <div class="card">
                <div class="card-head">
                  <h3>Team Workload Snapshot</h3>
                  <button class="link-btn" id="dash-manage-staff">Manage →</button>
                </div>
                <div class="stack-sm">
                  ${d.staff_workload.map((s) => {
                    const pct = Math.min(100, Math.round((s.active_minutes / 480) * 100));
                    return `
                      <div>
                        <div class="between" style="margin-bottom:4px;font-size:12.5px;">
                          <div class="row"><span class="avatar sm" style="background:${esc(s.avatar_color)}">${initials(s.name)}</span><strong>${esc(s.name)}</strong><span class="muted">${esc(s.department)}</span></div>
                          <span class="muted">${s.active_tasks} active · ${fmtDurMin(s.active_minutes)}${s.overdue_tasks ? ` · <strong style="color:var(--rose)">${s.overdue_tasks} overdue</strong>` : ''}</span>
                        </div>
                        <div class="progress ${s.overdue_tasks ? 'rose' : pct > 80 ? 'amber' : 'emerald'}"><span style="width:${pct}%"></span></div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            <div class="card">
              <div class="card-head">
                <h3>Recent Activity</h3>
                ${isAdmin ? `<span class="soft" style="font-size:11.5px;">Auto report @ ${esc(d.daily_report_time)}</span>` : ''}
              </div>
              <div class="timeline">
                ${d.recent_logs.slice(0, 6).map((l) => `
                  <div class="timeline-item">
                    <span class="timeline-dot"></span>
                    <div>
                      <strong>${esc(l.user_name || 'Auto-Pilot')}</strong> · <span class="muted">${esc(l.note || l.action)}</span>
                      <div class="soft" style="font-size:11.5px;">${esc(l.task_title)} · ${fmtRelative(l.created_at)}</div>
                    </div>
                  </div>
                `).join('') || `<div class="muted">No activity yet.</div>`}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    bindTaskActions(container);
    const viewAll = document.getElementById('dash-view-all');
    if (viewAll) viewAll.onclick = () => setView('tasks');
    const manageStaff = document.getElementById('dash-manage-staff');
    if (manageStaff) manageStaff.onclick = () => setView('staff');

    const aiForm = document.getElementById('ai-quick-form');
    if (aiForm) {
      const inp = document.getElementById('ai-quick-input');
      container.querySelectorAll('.ai-chip').forEach((ch) => {
        ch.onclick = () => { inp.value = ch.getAttribute('data-ex'); inp.focus(); };
      });
      document.getElementById('ai-preview-btn').onclick = async () => {
        const text = inp.value.trim();
        if (!text) return toast('Type a task instruction first.', 'warn');
        try {
          const { parsed } = await API.post('/api/ai/parse-task', { text });
          openTaskModal(null, parsed);
        } catch (err) { toast(err.message, 'error'); }
      };
      aiForm.onsubmit = async (e) => {
        e.preventDefault();
        const text = inp.value.trim();
        if (!text) return;
        const btn = document.getElementById('ai-quick-btn');
        btn.disabled = true; btn.textContent = 'Assigning...';
        try {
          const { task, parsed } = await API.post('/api/ai/quick-create', { text });
          inp.value = '';
          toast(`AI assigned "${task.title}" to ${task.assignee_name} (${parsed.ai_source})!`, 'success');
          await renderView(false);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          btn.disabled = false; btn.textContent = 'AI Assign';
        }
      };
    }
  }

  // ============ TASKS (LIST + KANBAN) ============
  async function renderTasksView(container) {
    const isAdmin = state.user.role === 'admin';
    if (isAdmin && !state.users.length) await loadUsers();

    const params = new URLSearchParams();
    Object.entries(state.taskFilters).forEach(([k, v]) => { if (v) params.set(k, v); });
    const res = await API.get(`/api/tasks?${params.toString()}`);
    state.tasks = res.tasks || [];

    const staffOpts = state.users
      .filter((u) => u.is_active)
      .map((u) => `<option value="${u.id}" ${String(state.taskFilters.assignee_id) === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`)
      .join('');

    container.innerHTML = `
      <div class="stack-md">
        <div class="filter-bar">
          <input type="search" id="tf-search" placeholder="Search tasks, staff, category..." value="${esc(state.taskFilters.search)}" />
          <select id="tf-status">
            <option value="">All statuses</option>
            ${Object.entries(STATUS_META).map(([k, v]) => `<option value="${k}" ${state.taskFilters.status === k ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
          <select id="tf-priority">
            <option value="">All priorities</option>
            ${['urgent', 'high', 'medium', 'low'].map((p) => `<option value="${p}" ${state.taskFilters.priority === p ? 'selected' : ''}>${p.toUpperCase()}</option>`).join('')}
          </select>
          <select id="tf-scope">
            <option value="">All time</option>
            <option value="today" ${state.taskFilters.scope === 'today' ? 'selected' : ''}>Today &amp; active</option>
            <option value="active" ${state.taskFilters.scope === 'active' ? 'selected' : ''}>Running timers</option>
            <option value="overdue" ${state.taskFilters.scope === 'overdue' ? 'selected' : ''}>Overdue only</option>
          </select>
          ${isAdmin ? `<select id="tf-assignee"><option value="">All staff</option>${staffOpts}</select>` : ''}
          <div style="margin-left:auto;" class="row">
            <div class="segmented">
              <button data-layout="list" class="${state.taskLayout === 'list' ? 'active' : ''}">List</button>
              <button data-layout="board" class="${state.taskLayout === 'board' ? 'active' : ''}">Board</button>
            </div>
            ${isAdmin ? `<button class="btn btn-primary btn-sm" id="tasks-new-btn">+ New Task</button>` : ''}
          </div>
        </div>

        ${state.taskLayout === 'list' ? renderTasksTable(state.tasks, isAdmin) : renderTasksBoard(state.tasks)}
      </div>
    `;

    bindTaskActions(container);
    const searchEl = document.getElementById('tf-search');
    let searchDebounce;
    searchEl.oninput = () => {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => { state.taskFilters.search = searchEl.value.trim(); renderView(false); }, 250);
    };
    document.getElementById('tf-status').onchange = (e) => { state.taskFilters.status = e.target.value; renderView(false); };
    document.getElementById('tf-priority').onchange = (e) => { state.taskFilters.priority = e.target.value; renderView(false); };
    document.getElementById('tf-scope').onchange = (e) => { state.taskFilters.scope = e.target.value; renderView(false); };
    const assEl = document.getElementById('tf-assignee');
    if (assEl) assEl.onchange = (e) => { state.taskFilters.assignee_id = e.target.value; renderView(false); };
    container.querySelectorAll('[data-layout]').forEach((btn) => {
      btn.onclick = () => { state.taskLayout = btn.getAttribute('data-layout'); renderView(false); };
    });
    const newBtn = document.getElementById('tasks-new-btn');
    if (newBtn) newBtn.onclick = () => openTaskModal();
  }

  function renderTasksTable(tasks, isAdmin) {
    if (!tasks.length) {
      return `<div class="card empty-state">No tasks match your filters.</div>`;
    }
    return `
      <div class="card" style="padding:0;overflow:hidden;">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Task &amp; Details</th>
                ${isAdmin ? '<th>Assignee</th>' : ''}
                <th>Priority</th>
                <th>Due Time</th>
                <th>Status &amp; Time Tracked</th>
                <th>Workflow Controls</th>
              </tr>
            </thead>
            <tbody>
              ${tasks.map((t) => `
                <tr class="clickable" data-open-task="${t.id}">
                  <td class="task-title-cell">
                    <strong>
                      ${t.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span> ' : ''}
                      ${t.ai_generated ? '<span class="badge badge-ai">AI</span> ' : ''}
                      ${esc(t.title)}
                    </strong>
                    <span>${esc(t.category)}${t.recurring_rule !== 'none' ? ` · ↻ ${esc(t.recurring_rule)}` : ''}${t.subtask_total ? ` · Checklist ${t.subtask_done}/${t.subtask_total}` : ''}${t.attachment_count ? ` · 📎 ${t.attachment_count}` : ''}</span>
                  </td>
                  ${isAdmin ? `<td><div class="row"><span class="avatar sm" style="background:${esc(t.assignee_color)}">${initials(t.assignee_name)}</span><span>${esc(t.assignee_name)}</span></div></td>` : ''}
                  <td>${prioBadge(t.priority)}</td>
                  <td class="${t.is_overdue ? 'mono' : ''}" style="${t.is_overdue ? 'color:var(--rose);font-weight:700;' : ''}">${fmtDateTime(t.due_at)}</td>
                  <td><div class="stack-sm" style="gap:4px;align-items:flex-start;">${statusBadge(t.status)}${timerPillHtml(t)}</div></td>
                  <td><div class="row-wrap" style="gap:5px;">${workflowButtons(t, true)}</div></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderTasksBoard(tasks) {
    const cols = ['pending', 'started', 'in_process', 'paused', 'completed'];
    return `
      <div class="board-grid">
        ${cols.map((col) => {
          const items = tasks.filter((t) => t.status === col);
          return `
            <div class="board-col">
              <div class="board-col-head">
                <strong>${STATUS_META[col].label}</strong>
                <span class="board-count">${items.length}</span>
              </div>
              ${items.map((t) => `
                <div class="task-card ${t.is_overdue ? 'is-overdue' : ''}" data-open-task="${t.id}">
                  <div class="between">${prioBadge(t.priority)}${t.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span>' : `<span class="soft" style="font-size:11px;">${esc(t.category)}</span>`}</div>
                  <h4>${esc(t.title)}</h4>
                  <div class="between" style="font-size:12px;">
                    <div class="row" style="gap:6px;"><span class="avatar sm" style="background:${esc(t.assignee_color)}">${initials(t.assignee_name)}</span><span>${esc(t.assignee_name.split(' ')[0])}</span>${t.attachment_count ? `<span class="badge status-started" style="font-size:10px;padding:1px 6px;">📎 ${t.attachment_count}</span>` : ''}</div>
                    <span class="muted">${fmtDateTime(t.due_at)}</span>
                  </div>
                  ${timerPillHtml(t)}
                  <div class="task-card-actions">${workflowButtons(t, true)}</div>
                </div>
              `).join('') || `<div class="soft" style="text-align:center;font-size:12px;padding:18px 6px;">Empty</div>`}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  // ============ MY FOCUS & LIVE TIMER ============
  async function renderFocusView(container) {
    const isAdmin = state.user.role === 'admin';
    const res = await API.get(isAdmin ? `/api/tasks?scope=today` : `/api/tasks`);
    const myTasks = (res.tasks || []).filter((t) => isAdmin ? t.assignee_id === state.user.id || t.timer_running : true);
    const active = myTasks.find((t) => t.timer_running) || myTasks.find((t) => t.status !== 'completed');
    const doneCount = myTasks.filter((t) => t.status === 'completed').length;
    const totalMin = Math.round(myTasks.reduce((s, t) => s + liveElapsedSeconds(t), 0) / 60);
    const estMin = myTasks.reduce((s, t) => s + t.assigned_minutes, 0);
    const pct = myTasks.length ? Math.round((doneCount / myTasks.length) * 100) : 0;

    container.innerHTML = `
      <div class="stack-lg">
        ${active ? `
          <div class="focus-hero">
            <div class="stack-sm" style="max-width:560px;">
              <div class="row-wrap">${statusBadge(active.status)}${prioBadge(active.priority)}${active.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span>' : ''}</div>
              <h2 style="margin:4px 0 0;font-size:22px;">${esc(active.title)}</h2>
              <p class="muted" style="margin:0;">${esc(active.description || 'Click Start / In Process to track your work automatically.')}</p>
              <div class="row-wrap" style="margin-top:8px;">
                ${workflowButtons(active)}
                <button class="btn btn-sm" data-open-task="${active.id}">Open Checklist &amp; Notes</button>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="muted" style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">${active.timer_running ? '● Live Timer Running' : 'Elapsed Time'}</div>
              <div class="big-clock" id="focus-big-clock" data-actual="${Number(active.actual_seconds || 0)}" data-active-start="${active.active_started_at || ''}">${fmtTimer(liveElapsedSeconds(active))}</div>
              <div class="muted">Assigned: ${fmtDurMin(active.assigned_minutes)} · Due ${fmtDateTime(active.due_at)}</div>
            </div>
          </div>
        ` : `<div class="card empty-state">🎉 No pending focus tasks right now!</div>`}

        <div class="card">
          <div class="between" style="margin-bottom:8px;">
            <strong>Today's Personal Progress</strong>
            <span class="muted">${doneCount}/${myTasks.length} completed (${pct}%) · Tracked ${fmtDurMin(totalMin)} / ${fmtDurMin(estMin)}</span>
          </div>
          <div class="progress emerald"><span style="width:${pct}%"></span></div>
        </div>

        <div class="card">
          <div class="card-head"><h3>Queue</h3></div>
          ${renderTasksTable(myTasks, isAdmin)}
        </div>
      </div>
    `;
    bindTaskActions(container);
  }

  // ============ STAFF & WORKLOAD ============
  async function renderStaffView(container) {
    await loadUsers();
    container.innerHTML = `
      <div class="stack-md">
        <div class="between">
          <div>
            <h2 style="margin:0;font-size:18px;">Team Accounts &amp; Workload</h2>
            <p class="muted" style="margin:2px 0 0;font-size:13px;">Add staff login accounts, monitor live workload, and let AI balance assignments.</p>
          </div>
          <button class="btn btn-primary" id="add-staff-btn">+ Add Staff / Manager</button>
        </div>

        <div class="staff-grid">
          ${state.users.map((u) => {
            const pct = Math.min(100, Math.round(((u.active_minutes || 0) / 480) * 100));
            return `
              <div class="staff-card" style="${u.is_active ? '' : 'opacity:0.55;'}">
                <div class="between">
                  <div class="row">
                    <div class="avatar lg" style="background:${esc(u.avatar_color)}">${initials(u.name)}</div>
                    <div>
                      <strong style="display:block;font-size:15px;">${esc(u.name)}</strong>
                      <span class="muted" style="font-size:12px;">${esc(u.job_title)} · ${esc(u.department)}</span>
                    </div>
                  </div>
                  <span class="badge ${u.role === 'admin' ? 'status-in_process' : 'status-started'}">${esc(u.role.toUpperCase())}</span>
                </div>
                <div class="muted" style="font-size:12.5px;">${esc(u.email)}${!u.is_active ? ' · <strong>Inactive</strong>' : ''}</div>
                <div class="staff-metrics">
                  <div class="staff-metric"><strong>${u.active_tasks || 0}</strong><span>Active</span></div>
                  <div class="staff-metric"><strong>${u.completed_today || 0}</strong><span>Done Today</span></div>
                  <div class="staff-metric"><strong style="color:${u.overdue_tasks ? 'var(--rose)' : 'inherit'}">${u.overdue_tasks || 0}</strong><span>Overdue</span></div>
                  <div class="staff-metric"><strong>${fmtDurMin(Math.round((u.total_tracked_seconds || 0) / 60))}</strong><span>Logged</span></div>
                </div>
                <div>
                  <div class="between" style="font-size:11.5px;margin-bottom:4px;"><span class="muted">Active Queue Load</span><strong>${fmtDurMin(u.active_minutes || 0)}</strong></div>
                  <div class="progress ${u.overdue_tasks ? 'rose' : pct > 80 ? 'amber' : 'emerald'}"><span style="width:${pct}%"></span></div>
                </div>
                <div class="row" style="justify-content:flex-end;gap:6px;margin-top:auto;flex-wrap:wrap;">
                  <button class="btn btn-sm" data-edit-user="${u.id}">Edit</button>
                  ${u.id !== state.user.id && u.is_active ? `<button class="btn btn-sm" data-deact-user="${u.id}">Deactivate</button>` : ''}
                  ${u.id !== state.user.id ? `<button class="btn btn-danger btn-sm" data-remove-user="${u.id}" data-remove-name="${esc(u.name)}">Remove</button>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('add-staff-btn').onclick = () => openUserModal();
    container.querySelectorAll('[data-edit-user]').forEach((b) => {
      b.onclick = () => openUserModal(state.users.find((x) => x.id === Number(b.getAttribute('data-edit-user'))));
    });
    container.querySelectorAll('[data-deact-user]').forEach((b) => {
      b.onclick = async () => {
        const uid = Number(b.getAttribute('data-deact-user'));
        if (!confirm('Deactivate this employee? Their history stays saved, and they cannot sign in until reactivated.')) return;
        try {
          await API.del(`/api/users/${uid}`);
          toast('Employee deactivated.', 'success');
          renderView(false);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    container.querySelectorAll('[data-remove-user]').forEach((b) => {
      b.onclick = async () => {
        const uid = Number(b.getAttribute('data-remove-user'));
        const uname = b.getAttribute('data-remove-name');
        if (!confirm(`Permanently remove ${uname}? Their assigned tasks will become unassigned.`)) return;
        try {
          await API.del(`/api/users/${uid}?permanent=1`);
          toast(`${uname} removed permanently.`, 'success');
          renderView(false);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
  }

  function openUserModal(existing = null) {
    openModal(`
      <div class="modal-head">
        <h2>${existing ? 'Edit Team Member' : 'Add Staff / Manager Account'}</h2>
        <button class="icon-btn" id="m-close">&times;</button>
      </div>
      <form id="user-form" class="stack-md">
        <div class="form-grid-2">
          <div class="field"><label>Full Name</label><input id="u-name" value="${esc(existing?.name || '')}" required /></div>
          <div class="field"><label>Email (Login ID)</label><input id="u-email" type="email" value="${esc(existing?.email || '')}" ${existing ? 'disabled' : 'required'} /></div>
        </div>
        <div class="form-grid-3">
          <div class="field"><label>Role</label><select id="u-role"><option value="staff" ${existing?.role !== 'admin' ? 'selected' : ''}>Staff</option><option value="admin" ${existing?.role === 'admin' ? 'selected' : ''}>Manager / Admin</option></select></div>
          <div class="field"><label>Department</label><input id="u-dept" value="${esc(existing?.department || 'Operations')}" /></div>
          <div class="field"><label>Job Title</label><input id="u-title" value="${esc(existing?.job_title || 'Team Member')}" /></div>
        </div>
        <div class="form-grid-2">
          <div class="field"><label>${existing ? 'New Password (leave blank to keep)' : 'Password (blank = name@2027)'}</label><input id="u-pass" type="password" placeholder="${existing ? '••••••••' : 'Leave blank for name@2027'}" /></div>
          <div class="field"><label>Account Status</label><select id="u-active"><option value="1" ${existing?.is_active !== false ? 'selected' : ''}>Active</option><option value="0" ${existing?.is_active === false ? 'selected' : ''}>Inactive</option></select></div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" id="m-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Create Account'}</button>
        </div>
      </form>
    `);
    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;

    const minInp = document.getElementById('t-min');
    const minLbl = document.getElementById('t-min-label');
    if (minInp && minLbl) {
      const refreshMinLbl = () => { minLbl.textContent = fmtTaskTimeLabel(Number(minInp.value) || 0); };
      minInp.oninput = refreshMinLbl;
      document.querySelectorAll('[data-time-preset]').forEach((b) => {
        b.onclick = () => { minInp.value = b.getAttribute('data-time-preset'); refreshMinLbl(); };
      });
    }
    document.getElementById('user-form').onsubmit = async (e) => {
      e.preventDefault();
      const payload = {
        name: document.getElementById('u-name').value.trim(),
        email: document.getElementById('u-email').value.trim(),
        role: document.getElementById('u-role').value,
        department: document.getElementById('u-dept').value.trim(),
        job_title: document.getElementById('u-title').value.trim(),
        is_active: document.getElementById('u-active').value === '1',
      };
      const pw = document.getElementById('u-pass').value;
      if (pw) payload.password = pw;
      try {
        if (existing) await API.patch(`/api/users/${existing.id}`, payload);
        else await API.post('/api/users', payload);
        closeModal();
        toast(existing ? 'Account updated!' : 'Team member created!', 'success');
        await loadUsers();
        renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  // ============ DAILY REPORTS ============
  async function renderReportsView(container) {
    const isAdmin = state.user.role === 'admin';
    if (isAdmin && !state.users.length) await loadUsers();
    const qUser = isAdmin && state.reportUserId ? `?user_id=${encodeURIComponent(state.reportUserId)}` : '';
    const [{ report }, { reports: history }] = await Promise.all([
      API.get(`/api/reports/${state.reportDate}${qUser}`),
      API.get('/api/reports'),
    ]);
    const st = report.stats;
    const aiH = report.ai_highlights || {};
    const empOpts = state.users.filter((u) => u.is_active).map((u) =>
      `<option value="${u.id}" ${String(state.reportUserId) === String(u.id) ? 'selected' : ''}>${esc(u.name)} (${esc(u.department)})</option>`
    ).join('');
    const selectedEmp = state.users.find((u) => String(u.id) === String(state.reportUserId));
    const reportHeading = selectedEmp ? `${selectedEmp.name} — Individual Employee Report` : 'All Employees — Combined Report';

    const reportTotalActSec = (report.staff_breakdown || []).reduce(
      (sum, s) => sum + Number(s.calling_seconds ?? (s.calling_minutes || 0) * 60) + Number(s.email_seconds ?? (s.email_minutes || 0) * 60) + Number(s.other_seconds ?? (s.other_minutes || 0) * 60),
      0
    );
    const reportCallSec = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.calling_seconds ?? (s.calling_minutes || 0) * 60), 0);
    const reportEmailSec = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.email_seconds ?? (s.email_minutes || 0) * 60), 0);
    const reportOtherSec = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.other_seconds ?? (s.other_minutes || 0) * 60), 0);
    const reportBreakSec = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.break_seconds ?? (s.break_minutes || 0) * 60), 0);
    const reportCalls = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.call_count || 0), 0);
    const reportEmails = (report.staff_breakdown || []).reduce((sum, s) => sum + Number(s.email_count || 0), 0);
    const taskTrackedMin = Number(st.actual_minutes || 0);
    const displayTracked = taskTrackedMin > 0 ? fmtDurMin(taskTrackedMin) : fmtWorkDur(reportTotalActSec);
    const displayTrackedSub = taskTrackedMin > 0
      ? (reportTotalActSec > 0 ? `Tasks: ${fmtDurMin(taskTrackedMin)} · Activity: ${fmtWorkDur(reportTotalActSec)}` : `Tasks only`)
      : (reportTotalActSec > 0 ? `Activity: ${fmtWorkDur(reportTotalActSec)} · ${reportCalls} calls, ${reportEmails} emails` : `No time tracked yet`);
    const st_kpi_html = `
        <div class="kpi-grid">
          <div class="kpi-card"><span class="kpi-label">Total Tasks</span><strong class="kpi-val">${st.total}</strong></div>
          <div class="kpi-card kpi-emerald"><span class="kpi-label">Completed</span><strong class="kpi-val">${st.completed}</strong><span class="kpi-sub">${st.completion_rate}% rate</span></div>
          <div class="kpi-card kpi-blue"><span class="kpi-label">📞 Calling</span><strong class="kpi-val">${fmtWorkDur(reportCallSec)}</strong><span class="kpi-sub">${reportCalls} ${reportCalls === 1 ? 'call' : 'calls'}</span></div>
          <div class="kpi-card kpi-rose"><span class="kpi-label">✉️ Email</span><strong class="kpi-val">${fmtWorkDur(reportEmailSec)}</strong><span class="kpi-sub">${reportEmails} ${reportEmails === 1 ? 'email' : 'emails'}</span></div>
          <div class="kpi-card"><span class="kpi-label">Assigned Time</span><strong class="kpi-val">${fmtDurMin(st.assigned_minutes)}</strong><span class="kpi-sub">Break: ${fmtWorkDur(reportBreakSec)} · Other: ${fmtWorkDur(reportOtherSec)}</span></div>
          <div class="kpi-card kpi-indigo"><span class="kpi-label">Actual Tracked</span><strong class="kpi-val">${displayTracked}</strong><span class="kpi-sub">${esc(displayTrackedSub)}</span></div>
        </div>
    `;
    container.innerHTML = `
      <div class="stack-lg">
        <div class="filter-bar no-print">
          <div class="row">
            <label style="font-size:12px;font-weight:700;color:var(--text-muted);">Date:</label>
            <input type="date" id="rep-date" value="${esc(state.reportDate)}" style="width:auto;" />
          </div>
          ${isAdmin ? `
            <div class="row">
              <label style="font-size:12px;font-weight:700;color:var(--text-muted);">Report For:</label>
              <select id="rep-user" style="min-width:190px;">
                <option value="">All Employees (Combined)</option>
                ${empOpts}
              </select>
            </div>
          ` : ''}
          <button class="btn btn-primary btn-sm" id="rep-gen-btn">↻ Fetch / Refresh Report</button>
          <button class="btn btn-sm" id="rep-csv-btn">⬇ Export CSV</button>
          <button class="btn btn-sm" id="rep-print-btn">🖨 Print / Save PDF</button>
          <span class="soft" style="margin-left:auto;font-size:12px;">After-shift auto report · ${esc(report.report_date)}</span>
        </div>

        <div class="report-summary-box">
          <div class="between" style="margin-bottom:6px;">
            <strong style="font-size:15px;">📊 ${esc(reportHeading)} — ${esc(report.report_date)}</strong>
            <span class="badge badge-ai">AI: ${esc((aiH.ai_source || 'local').toUpperCase())}</span>
          </div>
          <p style="margin:0;font-size:14px;">${esc(report.summary_text)}</p>
          <div class="grid-even-2" style="margin-top:14px;">
            <div>
              <strong style="font-size:12px;text-transform:uppercase;color:var(--emerald);">Highlights</strong>
              <ul class="report-bullets">${(aiH.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('') || '<li>—</li>'}</ul>
            </div>
            <div>
              <strong style="font-size:12px;text-transform:uppercase;color:var(--rose);">Risks &amp; Recommendations</strong>
              <ul class="report-bullets">${[...(aiH.risks || []), ...(aiH.recommendations || [])].map((h) => `<li>${esc(h)}</li>`).join('') || '<li>All clear — no risks flagged.</li>'}</ul>
            </div>
          </div>
        </div>

        ${st_kpi_html}

        <div class="card">
          <div class="card-head"><h3>Staff Performance &amp; OPMA.in Activity Breakdown</h3></div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Staff Member</th><th>📞 Calling</th><th>✉️ Email</th><th>📋 Other</th><th>☕ Break</th><th>Tasks Done</th><th>Overdue</th><th>Task Time</th><th>Completion</th></tr>
              </thead>
              <tbody>
                ${report.staff_breakdown.map((s) => `
                  <tr>
                    <td><div class="row"><span class="avatar sm" style="background:${esc(s.avatar_color)}">${initials(s.name)}</span><strong>${esc(s.name)}</strong></div></td>
                    <td class="mono">${fmtWorkDur(s.calling_seconds ?? (s.calling_minutes || 0) * 60)}<div class="soft" style="font-size:11px;">${s.call_count || 0} ${(s.call_count || 0) === 1 ? 'call' : 'calls'}</div></td>
                    <td class="mono">${fmtWorkDur(s.email_seconds ?? (s.email_minutes || 0) * 60)}<div class="soft" style="font-size:11px;">${s.email_count || 0} ${(s.email_count || 0) === 1 ? 'email' : 'emails'}</div></td>
                    <td class="mono">${fmtWorkDur(s.other_seconds ?? (s.other_minutes || 0) * 60)}</td>
                    <td class="mono" style="${s.over_break_limit ? 'color:var(--rose);font-weight:700;' : ''}">${fmtWorkDur(s.break_seconds ?? (s.break_minutes || 0) * 60)}${s.over_break_limit ? '<div style="font-size:10px;">OVER LIMIT</div>' : ''}</td>
                    <td><strong style="color:var(--emerald)">${s.completed}/${s.assigned}</strong></td>
                    <td><strong style="color:${s.overdue ? 'var(--rose)' : 'inherit'}">${s.overdue}</strong></td>
                    <td class="mono">${(() => {
                      const actSec = Number(s.calling_seconds ?? (s.calling_minutes || 0) * 60) + Number(s.email_seconds ?? (s.email_minutes || 0) * 60) + Number(s.other_seconds ?? (s.other_minutes || 0) * 60);
                      const tag = s.assigned_minutes === 240 ? '<div class="soft" style="font-size:10px;">Half Day</div>' : (s.assigned_minutes === 480 ? '<div class="soft" style="font-size:10px;">Full Day</div>' : '');
                      const actSub = actSec > 0 ? `<div class="soft" style="font-size:10.5px;">Work: ${fmtWorkDur(actSec)}</div>` : '';
                      return `${fmtDurMin(s.actual_minutes)} / ${fmtDurMin(s.assigned_minutes)}${tag}${actSub}`;
                    })()}</td>
                    <td>
                      <div class="row" style="min-width:90px;">
                        <div class="progress emerald flex-1"><span style="width:${s.completion_rate}%"></span></div>
                        <span class="mono" style="font-size:12px;">${s.completion_rate}%</span>
                      </div>
                    </td>
                  </tr>
                `).join('') || `<tr><td colspan="9" class="empty-state">No activity or tasks logged for this view yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>Activity, Switch &amp; Close-Work Notes Log (${(report.activity_sessions || []).length})</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Staff</th><th>Mode &amp; Task</th><th>Time Window</th><th>Duration / Counts</th><th>Notes (Switch / Stop / Close)</th><th>Proof Files</th></tr></thead>
              <tbody>
                ${(report.activity_sessions || []).map((s) => `
                  <tr>
                    <td><div class="row"><span class="avatar sm" style="background:${esc(s.avatar_color || '#64748b')}">${initials(s.user_name || '?')}</span><strong>${esc(s.user_name || 'Staff')}</strong></div></td>
                    <td>${actBadge(s.activity_type)}${s.task_title ? `<div class="muted" style="font-size:11.5px;margin-top:3px;">${esc(s.task_title)}</div>` : `<div class="soft" style="font-size:11px;margin-top:3px;">General Work</div>`}</td>
                    <td class="mono muted" style="font-size:11.5px;">${fmtDateTime(s.started_at)}<div class="soft">→ ${s.ended_at ? fmtDateTime(s.ended_at) : 'Active now'}</div></td>
                    <td class="mono" style="font-size:12px;">${fmtWorkDur(s.effective_seconds || s.duration_seconds || 0)}${(s.call_count || s.email_count) ? `<div class="soft" style="font-size:11px;">${s.call_count ? `${s.call_count} ${s.call_count === 1 ? 'call' : 'calls'}` : ''}${s.call_count && s.email_count ? ' · ' : ''}${s.email_count ? `${s.email_count} ${s.email_count === 1 ? 'email' : 'emails'}` : ''}</div>` : ''}</td>
                    <td style="max-width:300px;white-space:pre-line;font-size:12px;">${esc(s.note || '—')}</td>
                    <td>
                      ${(s.proof_files || []).length ? `
                        <div class="row-wrap" style="gap:4px;">
                          ${s.proof_files.map((pf) => {
                            const pfUrl = pf.data_url || `/api/activity-attachments/${pf.id}/download`;
                            return `<a class="badge status-started" style="text-decoration:none;font-size:10.5px;" href="${pfUrl}" download="${esc(pf.original_name)}">📎 ${esc(pf.original_name.slice(0, 22))}</a>`;
                          }).join('')}
                        </div>
                      ` : '<span class="soft" style="font-size:11.5px;">—</span>'}
                    </td>
                  </tr>
                `).join('') || `<tr><td colspan="6" class="empty-state">No activity sessions logged for this date.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>Task Log (${report.tasks.length})</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Est. / Actual</th><th>Work Notes &amp; Proof Files</th></tr></thead>
              <tbody>
                ${report.tasks.map((t) => {
                  const baseNotes = String(t.completion_notes || '').trim();
                  const extraNotes = (t.stop_notes || [])
                    .filter((n) => n && n.note && (!baseNotes || !baseNotes.includes(n.note.trim())))
                    .slice(0, 5);
                  return `
                  <tr>
                    <td><strong>${t.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span> ' : ''}${esc(t.title)}</strong></td>
                    <td>${esc(t.assignee_name)}</td>
                    <td>${statusBadge(t.status)}</td>
                    <td>${prioBadge(t.priority)}</td>
                    <td class="mono">${fmtDurMin(t.assigned_minutes)}${t.assigned_minutes === 240 ? '<div class="soft" style="font-size:10px;">Half Day</div>' : (t.assigned_minutes === 480 ? '<div class="soft" style="font-size:10px;">Full Day</div>' : '')} / ${fmtDurMin(t.actual_minutes)}</td>
                    <td class="muted" style="max-width:320px;">
                      ${baseNotes ? `<div style="white-space:pre-line;font-size:12px;">${esc(baseNotes)}</div>` : ''}
                      ${extraNotes.length ? `
                        <div style="margin-top:${baseNotes ? '6px' : '0'};font-size:11.5px;display:flex;flex-direction:column;gap:3px;">
                          ${extraNotes.map((n) => `<div><span class="soft">[${esc(fmtDateTime(n.created_at))}]</span> ${esc(n.note)}</div>`).join('')}
                        </div>
                      ` : (!baseNotes ? '—' : '')}
                      ${(t.proof_files || []).length ? `
                        <div class="row-wrap" style="gap:4px;margin-top:5px;">
                          ${t.proof_files.map((pf) => `<a class="badge status-started" style="text-decoration:none;font-size:10.5px;" href="${pf.data_url || `/api/attachments/${pf.id}/download`}" download="${esc(pf.original_name)}">📎 ${esc(pf.original_name.slice(0, 22))}</a>`).join('')}
                        </div>
                      ` : ''}
                    </td>
                  </tr>
                `;
                }).join('') || `<tr><td colspan="6" class="empty-state">No tasks logged for this date.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>Uploaded Work Files, Documents, Images &amp; PDFs (${(report.attachments || []).length})</h3></div>
          ${(report.attachments || []).length ? `
            <div class="attach-grid">
              ${(report.attachments || []).map((a) => {
                const baseDl = a.kind === 'activity' ? `/api/activity-attachments/${a.id}/download` : `/api/attachments/${a.id}/download`;
                const dlUrl = a.data_url || baseDl;
                const thumbUrl = a.data_url || `${baseDl}?inline=1`;
                return `
                <div class="attach-card">
                  ${/^image\//i.test(a.mime_type) && a.id ? `<img class="attach-thumb" src="${thumbUrl}" alt="${esc(a.original_name)}" />` : `<div class="muted" style="font-size:20px;">📄</div>`}
                  <div class="attach-name">${esc(a.original_name)}</div>
                  <div class="soft" style="font-size:11px;">${esc(a.uploader_name || 'Staff')} · ${Math.max(1, Math.round((a.size_bytes || 0) / 1024))} KB · ${esc(a.task_title || 'General Work')}</div>
                  <a class="btn btn-xs btn-soft" href="${dlUrl}" download="${esc(a.original_name)}" style="text-decoration:none;">⬇ Open / Download</a>
                </div>
              `;
              }).join('')}
            </div>
          ` : `<div class="muted" style="font-size:13px;">No files uploaded for this report view yet.</div>`}
        </div>

        <div class="card no-print">
          <div class="card-head"><h3>Saved Report History</h3></div>
          <div class="row-wrap">
            ${history.map((h) => `
              <button class="btn btn-sm ${h.report_date === state.reportDate ? 'btn-primary' : ''}" data-pick-date="${esc(h.report_date)}">
                ${esc(h.report_date)} · ${h.stats.completion_rate ?? 0}% (${h.generated_by})
              </button>
            `).join('') || `<span class="muted">No saved history yet.</span>`}
          </div>
        </div>
      </div>
    `;

    document.getElementById('rep-date').onchange = (e) => { state.reportDate = e.target.value; renderView(true); };
    const repUserEl = document.getElementById('rep-user');
    if (repUserEl) repUserEl.onchange = (e) => { state.reportUserId = e.target.value; renderView(true); };
    document.getElementById('rep-gen-btn').onclick = async () => {
      try {
        await API.post('/api/reports/generate', { date: state.reportDate });
        toast('Daily report refreshed!', 'success');
        renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };
    document.getElementById('rep-print-btn').onclick = () => window.print();
    const csvBtn = document.getElementById('rep-csv-btn');
    if (csvBtn) csvBtn.onclick = () => {
      if (!location.hostname.endsWith('github.io')) { location.href = '/api/reports/' + state.reportDate + '/export.csv'; return; }
      const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const rows = [
        ['Name','Calling(min)','Calls','Email(min)','Emails','Other(min)','Break(min)','Tasks Done','Assigned','Completion%'],
        ...(report.staff_breakdown || []).map(s => [s.name, s.calling_minutes||0, s.call_count||0, s.email_minutes||0, s.email_count||0, s.other_minutes||0, s.break_minutes||0, s.completed||0, s.assigned||0, s.completion_rate||0]),
        [],
        ['Task','Assignee','Status','Priority','Notes','Proof Files'],
        ...(report.tasks || []).map(t => [t.title, t.assignee_name, t.status, t.priority, t.completion_notes || (t.stop_notes||[]).map(n=>n.note).join(' | '), (t.proof_files||[]).map(p=>p.original_name).join('; ')]),
        [],
        ['Staff','Activity','Linked Task','Duration(min)','Notes','Proof Files'],
        ...(report.activity_sessions || []).map(s => [s.user_name, s.activity_type, s.task_title || 'General Work', Math.round((s.effective_seconds||s.duration_seconds||0)/60), s.note || '', (s.proof_files||[]).map(p=>p.original_name).join('; ')]),
      ];
      const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'opma-report-' + state.reportDate + '.csv'; a.click();
    };
    container.querySelectorAll('[data-pick-date]').forEach((b) => {
      b.onclick = () => { state.reportDate = b.getAttribute('data-pick-date'); renderView(true); };
    });
  }

  // ============ AUTOMATION & AI SETTINGS ============
  async function renderAutomationView(container) {
    const [{ settings: s, automation, firebase, github }, { logs }] = await Promise.all([
      API.get('/api/settings'),
      API.get('/api/automation/logs'),
    ]);

    container.innerHTML = `
      <div class="stack-lg">
        <div class="between">
          <div>
            <h2 style="margin:0;font-size:18px;">Automation Engine &amp; AI Settings</h2>
            <p class="muted" style="margin:2px 0 0;font-size:13px;">Background scheduler runs automatically every 30 seconds. Last check: ${automation.last_run_at ? fmtDateTime(automation.last_run_at) : 'Pending'}.</p>
          </div>
          <button class="btn btn-primary" id="run-auto-now">⚡ Run Automation Cycle Now</button>
        </div>

        <form id="settings-form" class="grid-even-2" style="align-items:start;">
          <div class="card stack-md">
            <div class="card-head"><h3>Automatic Rules &amp; Schedule</h3></div>
            <div class="field"><label>Workspace / Company Name</label><input name="company_name" value="${esc(s.company_name)}" /></div>
            <div>
              <div class="switch-row">
                <div><strong>Master Auto-Pilot Engine</strong><span>Enable all automatic background checks</span></div>
                <label class="toggle"><input type="checkbox" name="automation_enabled" ${s.automation_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div><strong>Auto Deadline Reminders</strong><span>Notify assigned staff before due time</span></div>
                <label class="toggle"><input type="checkbox" name="auto_reminders_enabled" ${s.auto_reminders_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div><strong>Auto Overdue Escalation</strong><span>Flag overdue tasks &amp; alert manager + staff</span></div>
                <label class="toggle"><input type="checkbox" name="auto_overdue_enabled" ${s.auto_overdue_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div><strong>Auto Recurring Tasks</strong><span>Spawn daily, weekday &amp; weekly tasks automatically</span></div>
                <label class="toggle"><input type="checkbox" name="auto_recurring_enabled" ${s.auto_recurring_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="switch-row">
                <div><strong>Auto Daily Reports</strong><span>Generate &amp; save executive summary every day</span></div>
                <label class="toggle"><input type="checkbox" name="auto_daily_report_enabled" ${s.auto_daily_report_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
            </div>
            <div class="form-grid-3">
              <div class="field"><label>Reminder (min before)</label><input type="number" min="5" max="240" name="reminder_minutes_before" value="${esc(s.reminder_minutes_before)}" /></div>
              <div class="field"><label>Recurring Spawn Time</label><input type="time" name="daily_spawn_time" value="${esc(s.daily_spawn_time)}" /></div>
              <div class="field"><label>Daily Report Time</label><input type="time" name="daily_report_time" value="${esc(s.daily_report_time)}" /></div>
            </div>
            <div class="form-grid-2">
              <div class="field"><label>Daily Break Limit (minutes)</label><input type="number" min="10" max="240" name="daily_break_limit_minutes" value="${esc(s.daily_break_limit_minutes || '60')}" /></div>
              <div class="field"><label>Single Long Break Alert (minutes)</label><input type="number" min="5" max="120" name="alert_long_break_minutes" value="${esc(s.alert_long_break_minutes || '30')}" /></div>
            </div>
          </div>

          <div class="stack-md">
            <div class="card stack-md">
              <div class="card-head"><h3>AI Assistant Provider</h3></div>
              <div class="field">
                <label>Engine Mode</label>
                <select name="ai_provider" id="s-ai-provider">
                  <option value="local" ${s.ai_provider === 'local' ? 'selected' : ''}>Built-in Smart AI (Free • Zero setup • Works offline)</option>
                  <option value="openai" ${s.ai_provider === 'openai' ? 'selected' : ''}>OpenAI / Compatible API</option>
                  <option value="gemini" ${s.ai_provider === 'gemini' ? 'selected' : ''}>Google Gemini API</option>
                </select>
              </div>
              <div class="field"><label>API Key (optional — leave blank for built-in AI)</label><input name="ai_api_key" type="password" placeholder="${s.ai_api_key_configured ? esc(s.ai_api_key) : 'sk-... or AIza...'}" /></div>
              <div class="form-grid-2">
                <div class="field"><label>Model Name (optional)</label><input name="ai_model" value="${esc(s.ai_model)}" placeholder="gpt-4o-mini / gemini-2.0-flash" /></div>
                <div class="field"><label>Custom Base URL (OpenAI only)</label><input name="ai_base_url" value="${esc(s.ai_base_url)}" placeholder="https://api.openai.com/v1" /></div>
              </div>
            </div>

            <div class="card stack-md">
              <div class="card-head">
                <h3>🐙 GitHub Free Cloud Storage</h3>
                <span class="badge ${github?.enabled ? 'status-completed' : 'status-pending'}">${github?.enabled ? 'Auto-Backup ON' : 'Not Connected'}</span>
              </div>
              <div class="switch-row" style="border:none;padding:0;">
                <div><strong>Enable Auto-Backup to Private GitHub Repo</strong><span>Free cloud storage for employees, tasks, Calling/Email/Break logs &amp; daily reports</span></div>
                <label class="toggle"><input type="checkbox" name="github_enabled" ${s.github_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="muted" style="font-size:12px;">
                Already logged into GitHub in Chrome?
                <a href="https://github.com/settings/tokens/new?scopes=repo&description=OPMA-Staff-Hub" target="_blank" rel="noopener" style="color:var(--primary);font-weight:700;">Open GitHub Token Page →</a>
                (tick <strong>repo</strong>, click Generate, paste below).
              </div>
              <div class="field"><label>GitHub Personal Access Token</label><input name="github_token" type="password" placeholder="${s.github_token_configured ? esc(s.github_token) : 'ghp_... or github_pat_...'}" /></div>
              <div class="form-grid-3">
                <div class="field"><label>Owner / Username (auto-detected)</label><input name="github_owner" value="${esc(s.github_owner || '')}" placeholder="your-username" /></div>
                <div class="field"><label>Private Repo Name</label><input name="github_repo" value="${esc(s.github_repo || 'opma-staff-data')}" placeholder="opma-staff-data" /></div>
                <div class="field"><label>Folder in Repo</label><input name="github_folder" value="${esc(s.github_folder || 'opma-data')}" placeholder="opma-data" /></div>
              </div>
              ${github?.last_sync_at ? `<div class="muted" style="font-size:12px;">Last backup: ${fmtDateTime(github.last_sync_at)} (${esc(github.last_sync_status || '—')})${github.last_sync_error ? ` · <span style="color:var(--rose)">${esc(github.last_sync_error)}</span>` : ''}</div>` : ''}
              <div class="row-wrap" style="justify-content:space-between;">
                <div class="row-wrap" style="gap:6px;">
                  <button type="button" class="btn btn-sm" id="gh-test-btn">Test GitHub</button>
                  <button type="button" class="btn btn-sm" id="gh-repo-btn">Create Private Repo</button>
                  <button type="button" class="btn btn-soft btn-sm" id="gh-sync-btn">Backup Now</button>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save All Settings</button>
              </div>
            </div>

            <div class="card stack-md">
              <div class="card-head">
                <h3>🔥 Firebase Cloud Sync</h3>
                <span class="badge ${firebase?.enabled ? 'status-completed' : 'status-pending'}">${firebase?.enabled ? 'Sync Active' : 'Not Connected'}</span>
              </div>
              <div class="switch-row" style="border:none;padding:0;">
                <div><strong>Enable Auto-Sync to Firebase</strong><span>Mirror employees, tasks, live Calling/Email/Break status &amp; daily reports</span></div>
                <label class="toggle"><input type="checkbox" name="firebase_enabled" ${s.firebase_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="form-grid-2">
                <div class="field">
                  <label>Firebase Service</label>
                  <select name="firebase_mode">
                    <option value="rtdb" ${(s.firebase_mode || 'rtdb') === 'rtdb' ? 'selected' : ''}>Realtime Database (Easiest)</option>
                    <option value="firestore" ${s.firebase_mode === 'firestore' ? 'selected' : ''}>Cloud Firestore</option>
                  </select>
                </div>
                <div class="field"><label>Root Path / Prefix</label><input name="firebase_root_path" value="${esc(s.firebase_root_path || 'opma_staff_hub')}" placeholder="opma_staff_hub" /></div>
              </div>
              <div class="field"><label>Realtime Database URL (for Realtime DB mode)</label><input name="firebase_database_url" value="${esc(s.firebase_database_url || '')}" placeholder="https://opma-staff-default-rtdb.firebaseio.com" /></div>
              <div class="form-grid-2">
                <div class="field"><label>Firebase Project ID (for Firestore mode)</label><input name="firebase_project_id" value="${esc(s.firebase_project_id || '')}" placeholder="opma-staff-hub" /></div>
                <div class="field"><label>DB Secret / Auth Token (optional)</label><input name="firebase_db_secret" type="password" placeholder="${s.firebase_db_secret_configured ? esc(s.firebase_db_secret) : 'Optional auth secret'}" /></div>
              </div>
              <div class="field"><label>Web API Key (optional, Firestore public rules)</label><input name="firebase_web_api_key" type="password" placeholder="${s.firebase_web_api_key_configured ? esc(s.firebase_web_api_key) : 'AIza...'}" /></div>
              <div class="field"><label>Service Account JSON (recommended for secure production sync)</label><textarea name="firebase_service_account_json" placeholder="${s.firebase_service_account_configured ? 'Configured — paste new JSON only to replace' : 'Paste Firebase service account JSON key here (optional)'}"></textarea></div>
              ${firebase?.last_sync_at ? `<div class="muted" style="font-size:12px;">Last sync: ${fmtDateTime(firebase.last_sync_at)} (${esc(firebase.last_sync_status || '—')})${firebase.last_sync_error ? ` · <span style="color:var(--rose)">${esc(firebase.last_sync_error)}</span>` : ''}</div>` : ''}
              <div class="row-wrap" style="justify-content:space-between;">
                <div class="row">
                  <button type="button" class="btn btn-sm" id="fb-test-btn">Test Firebase</button>
                  <button type="button" class="btn btn-soft btn-sm" id="fb-sync-btn">Sync Now</button>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Save All Settings</button>
              </div>
            </div>

            <div class="card stack-md">
              <div class="card-head"><h3>Webhook Alerts (Slack / Discord / Teams / n8n)</h3></div>
              <div class="switch-row" style="border:none;padding:0;">
                <div><strong>Enable Webhook Dispatch</strong><span>Push real-time alerts to external apps</span></div>
                <label class="toggle"><input type="checkbox" name="webhook_enabled" ${s.webhook_enabled === 'true' ? 'checked' : ''} /><span class="toggle-slider"></span></label>
              </div>
              <div class="field"><label>Webhook URL</label><input name="webhook_url" value="${esc(s.webhook_url)}" placeholder="https://hooks.slack.com/services/..." /></div>
              <div class="field"><label>Events (comma-separated)</label><input name="webhook_events" value="${esc(s.webhook_events)}" /></div>
              <div class="row" style="justify-content:space-between;">
                <button type="button" class="btn btn-sm" id="test-webhook-btn">Send Test Webhook</button>
                <button type="submit" class="btn btn-primary">Save Settings</button>
              </div>
            </div>
          </div>
        </form>

        <div class="card">
          <div class="card-head"><h3>Automation Audit Log</h3></div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Job</th><th>Status</th><th>Summary</th></tr></thead>
              <tbody>
                ${logs.map((l) => `
                  <tr>
                    <td class="mono muted">${fmtDateTime(l.created_at)}</td>
                    <td><strong>${esc(l.job_name)}</strong></td>
                    <td><span class="badge ${l.status === 'error' ? 'badge-overdue' : 'status-completed'}">${esc(l.status)}</span></td>
                    <td>${esc(l.summary)}</td>
                  </tr>
                `).join('') || `<tr><td colspan="4" class="empty-state">No automation logs yet.</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('run-auto-now').onclick = async () => {
      try {
        const res = await API.post('/api/automation/run', {});
        toast(`Cycle done: ${res.spawned || 0} spawned, ${res.reminded || 0} reminders, ${res.escalated || 0} overdue alerts.`, 'success');
        renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };

    document.getElementById('test-webhook-btn').onclick = async () => {
      try {
        await API.post('/api/settings/test-webhook', {});
        toast('Test webhook delivered successfully!', 'success');
      } catch (err) { toast('Webhook failed — save URL first and verify endpoint.', 'error'); }
    };

    document.getElementById('gh-test-btn').onclick = async () => {
      try {
        const r = await API.post('/api/github/test', {});
        toast(`GitHub connected as @${r.login}!`, 'success');
      } catch (err) { toast(`GitHub test failed: ${err.message}`, 'error'); }
    };

    document.getElementById('gh-repo-btn').onclick = async () => {
      try {
        const r = await API.post('/api/github/create-repo', {});
        toast(`${r.created ? 'Created' : 'Connected'} private repo: ${r.owner}/${r.repo}`, 'success');
        renderView(false);
      } catch (err) { toast(`Create repo failed: ${err.message}`, 'error'); }
    };

    document.getElementById('gh-sync-btn').onclick = async () => {
      try {
        const r = await API.post('/api/github/sync', {});
        toast(`Backed up ${r.counts.users} employees, ${r.counts.tasks} tasks & ${r.counts.reports} reports to ${r.owner}/${r.repo}!`, 'success');
        renderView(false);
      } catch (err) { toast(`Backup failed: ${err.message}`, 'error'); }
    };

    document.getElementById('fb-test-btn').onclick = async () => {
      try {
        const r = await API.post('/api/firebase/test', {});
        toast(`Firebase connected! (${r.mode})`, 'success');
      } catch (err) { toast(`Firebase test failed: ${err.message}`, 'error'); }
    };

    document.getElementById('fb-sync-btn').onclick = async () => {
      try {
        const r = await API.post('/api/firebase/sync', {});
        toast(`Synced ${r.counts.users} employees, ${r.counts.tasks} tasks & ${r.counts.reports} reports!`, 'success');
        renderView(false);
      } catch (err) { toast(`Sync failed: ${err.message}`, 'error'); }
    };

    document.getElementById('settings-form').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {};
      const boolKeys = ['automation_enabled', 'auto_reminders_enabled', 'auto_overdue_enabled', 'auto_recurring_enabled', 'auto_daily_report_enabled', 'webhook_enabled', 'firebase_enabled', 'github_enabled'];
      boolKeys.forEach((k) => { payload[k] = e.target.elements[k].checked ? 'true' : 'false'; });
      const secretKeys = new Set(['ai_api_key', 'firebase_db_secret', 'firebase_web_api_key', 'firebase_service_account_json', 'github_token']);
      for (const [k, v] of fd.entries()) {
        if (boolKeys.includes(k)) continue;
        if (secretKeys.has(k) && !v) continue;
        payload[k] = v;
      }
      try {
        const res = await API.patch('/api/settings', payload);
        state.companyName = res.settings.company_name;
        updateSidebarUser();
        toast('Settings saved!', 'success');
        renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  // ============ TASK CREATE / EDIT MODAL ============
  async function openTaskModal(existing = null, aiPrefill = null) {
    if (!state.users.length) await loadUsers();
    const staffOpts = state.users.filter((u) => u.is_active).map((u) => {
      const selId = aiPrefill?.assignee_id ?? existing?.assignee_id ?? '';
      return `<option value="${u.id}" ${String(selId) === String(u.id) ? 'selected' : ''}>${esc(u.name)} (${esc(u.department)})</option>`;
    }).join('');

    const defDue = existing?.due_at || aiPrefill?.due_at || new Date(Date.now() + 3 * 3600000).toISOString();
    const subtasksText = (aiPrefill?.subtasks || []).join('\n');

    openModal(`
      <div class="modal-head">
        <h2>${existing ? 'Edit Task' : 'Assign New Task'}</h2>
        <button class="icon-btn" id="m-close">&times;</button>
      </div>

      ${!existing ? `
        <div class="card" style="background:var(--primary-soft);border-color:transparent;margin-bottom:14px;padding:12px;">
          <div class="row" style="gap:8px;">
            <input id="tm-ai-text" placeholder="✨ Type naturally: e.g., Call supplier about steel order by 3pm tomorrow, 45 mins" />
            <button type="button" class="btn btn-primary btn-sm" id="tm-ai-fill">AI Auto-Fill</button>
          </div>
          ${aiPrefill?.assignment_reason ? `<div class="muted" style="font-size:11.5px;margin-top:6px;">🤖 ${esc(aiPrefill.assignment_reason)}</div>` : ''}
        </div>
      ` : ''}

      <form id="task-form" class="stack-md">
        <div class="field"><label>Task Title</label><input id="t-title" value="${esc(aiPrefill?.title ?? existing?.title ?? '')}" required placeholder="e.g., Prepare weekly sales pipeline update" /></div>
        <div class="field"><label>Description / Instructions</label><textarea id="t-desc" placeholder="Provide clear instructions for the staff member...">${esc(aiPrefill?.description ?? existing?.description ?? '')}</textarea></div>
        <div class="form-grid-2">
          <div class="field">
            <label>Assign To <button type="button" class="link-btn" id="t-auto-assign" style="float:right;">🤖 Auto-pick best</button></label>
            <select id="t-assignee">${staffOpts}</select>
          </div>
          <div class="field"><label>Category / Dept</label><input id="t-cat" value="${esc(aiPrefill?.category ?? existing?.category ?? 'Operations')}" /></div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label>Priority</label>
            <select id="t-prio">
              ${['low', 'medium', 'high', 'urgent'].map((p) => `<option value="${p}" ${(aiPrefill?.priority ?? existing?.priority ?? 'medium') === p ? 'selected' : ''}>${p.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Task Time (minutes) <span id="t-min-label" class="soft" style="font-weight:500;">${esc(fmtTaskTimeLabel(aiPrefill?.assigned_minutes ?? existing?.assigned_minutes ?? 60))}</span></label>
            <input id="t-min" type="number" min="5" max="2880" value="${esc(aiPrefill?.assigned_minutes ?? existing?.assigned_minutes ?? 60)}" />
            <div class="row-wrap" style="gap:4px;margin-top:5px;">
              <button type="button" class="btn btn-xs" data-time-preset="60">1h</button>
              <button type="button" class="btn btn-xs" data-time-preset="120">2h</button>
              <button type="button" class="btn btn-xs btn-soft" data-time-preset="240">Half Day (4h)</button>
              <button type="button" class="btn btn-xs btn-soft" data-time-preset="480">Full Day (8h)</button>
            </div>
          </div>
          <div class="field">
            <label>Recurring Schedule</label>
            <select id="t-rec">
              ${['none', 'daily', 'weekdays', 'weekly'].map((r) => `<option value="${r}" ${(aiPrefill?.recurring_rule ?? existing?.recurring_rule ?? 'none') === r ? 'selected' : ''}>${r === 'none' ? 'One-time' : r.charAt(0).toUpperCase() + r.slice(1)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field"><label>Due Date &amp; Time</label><input id="t-due" type="datetime-local" value="${toDatetimeLocalValue(defDue)}" /></div>
        ${!existing ? `
          <div class="field"><label>Subtasks Checklist (one per line, optional)</label><textarea id="t-subs" placeholder="Review source data&#10;Complete main action&#10;Send update summary">${esc(subtasksText)}</textarea></div>
          <div class="field">
            <label>📎 Attach Related Documents for Employee (Optional — PDF, Images, Word, Excel, multiple allowed)</label>
            <input id="t-assign-files" type="file" multiple />
            <div class="soft" style="font-size:11.5px;margin-top:3px;">Attached files are sent straight to the assigned employee with the task.</div>
          </div>
        ` : `
          <div class="field"><label>Reason / Change Note <span style="color:var(--rose);">* (Required when changing task)</span></label><textarea id="t-change-note" required placeholder="Explain what you changed and why..."></textarea></div>
          <div class="field"><label>📎 Attach Proof / Related Documents (Optional — PDF, Images, Word, Excel)</label><input id="t-proof-files" type="file" multiple /></div>
        `}
        <div id="tf-error" class="form-error hidden"></div>
        <div class="modal-foot">
          <button type="button" class="btn" id="m-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Assign & Notify Staff'}</button>
        </div>
      </form>
    `, true);

    document.getElementById('m-close').onclick = closeModal;
    document.getElementById('m-cancel').onclick = closeModal;

    const minInp = document.getElementById('t-min');
    const minLbl = document.getElementById('t-min-label');
    if (minInp && minLbl) {
      const refreshMinLbl = () => { minLbl.textContent = fmtTaskTimeLabel(Number(minInp.value) || 0); };
      minInp.oninput = refreshMinLbl;
      document.querySelectorAll('[data-time-preset]').forEach((b) => {
        b.onclick = () => { minInp.value = b.getAttribute('data-time-preset'); refreshMinLbl(); };
      });
    }

    const autoPickBtn = document.getElementById('t-auto-assign');
    if (autoPickBtn) {
      autoPickBtn.onclick = async () => {
        try {
          const cat = document.getElementById('t-cat').value.trim();
          const { suggested } = await API.post('/api/ai/suggest-assignee', { category: cat });
          if (suggested) {
            document.getElementById('t-assignee').value = suggested.id;
            toast(`Auto-selected ${suggested.name} (${suggested.active_tasks} active tasks)`, 'success');
          }
        } catch (err) { toast(err.message, 'error'); }
      };
    }

    const aiFillBtn = document.getElementById('tm-ai-fill');
    if (aiFillBtn) {
      aiFillBtn.onclick = async () => {
        const text = document.getElementById('tm-ai-text').value.trim();
        if (!text) return toast('Enter an instruction first.', 'warn');
        aiFillBtn.disabled = true; aiFillBtn.textContent = 'Parsing...';
        try {
          const { parsed } = await API.post('/api/ai/parse-task', { text });
          openTaskModal(null, parsed);
        } catch (err) {
          toast(err.message, 'error');
          aiFillBtn.disabled = false; aiFillBtn.textContent = 'AI Auto-Fill';
        }
      };
    }

    document.getElementById('task-form').onsubmit = async (e) => {
      e.preventDefault();
      const dueVal = document.getElementById('t-due').value;
      const payload = {
        title: document.getElementById('t-title').value.trim(),
        description: document.getElementById('t-desc').value.trim(),
        assignee_id: Number(document.getElementById('t-assignee').value) || null,
        category: document.getElementById('t-cat').value.trim() || 'Operations',
        priority: document.getElementById('t-prio').value,
        assigned_minutes: Number(document.getElementById('t-min').value) || 60,
        recurring_rule: document.getElementById('t-rec').value,
        due_at: dueVal ? new Date(dueVal).toISOString() : null,
        ai_generated: Boolean(aiPrefill),
      };
      if (!existing) {
        const rawSubs = document.getElementById('t-subs').value;
        payload.subtasks = rawSubs.split('\n').map((x) => x.trim()).filter(Boolean);
      } else {
        const changeNoteEl = document.getElementById('t-change-note');
        const changeNote = changeNoteEl ? changeNoteEl.value.trim() : '';
        const errBox = document.getElementById('tf-error');
        if (!changeNote) {
          if (errBox) {
            errBox.textContent = 'Please add a note explaining why you are changing this task.';
            errBox.classList.remove('hidden');
          }
          return;
        }
        if (errBox) errBox.classList.add('hidden');
        payload.change_note = changeNote;
      }
      try {
        if (existing) {
          const proofInput = document.getElementById('t-proof-files');
          let uploadedCount = 0;
          if (proofInput && proofInput.files && proofInput.files.length > 0) {
            uploadedCount = await uploadFilesToTask(existing.id, proofInput.files);
          }
          await API.patch(`/api/tasks/${existing.id}`, payload);
          toast(`Task updated${uploadedCount ? ` + ${uploadedCount} proof file(s) uploaded` : ''}!`, 'success');
        } else {
          const submitBtn = document.querySelector('#task-form button[type="submit"]');
          if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Assigning...'; }
          const created = await API.post('/api/tasks', payload);
          const assignFiles = document.getElementById('t-assign-files')?.files;
          let uploadedCount = 0;
          if (assignFiles && assignFiles.length > 0 && created?.task?.id) {
            if (submitBtn) submitBtn.textContent = 'Uploading documents...';
            uploadedCount = await uploadFilesToTask(created.task.id, assignFiles);
          }
          toast(`Task assigned & staff notified${uploadedCount ? ` + ${uploadedCount} document(s) sent` : ''}!`, 'success');
        }
        closeModal();
        renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };
  }

  // ============ TASK DETAIL MODAL ============
  async function openTaskDetail(taskId) {
    try {
      const { task: t } = await API.get(`/api/tasks/${taskId}`);
      const isAdmin = state.user.role === 'admin';
      openModal(`
        <div class="modal-head">
          <div class="stack-sm" style="gap:6px;">
            <div class="row-wrap">
              ${statusBadge(t.status)}
              ${prioBadge(t.priority)}
              ${t.is_overdue ? '<span class="badge badge-overdue">OVERDUE</span>' : ''}
              ${t.recurring_rule !== 'none' ? `<span class="badge status-pending">↻ ${esc(t.recurring_rule)}</span>` : ''}
            </div>
            <h2>${esc(t.title)}</h2>
            <div class="muted" style="font-size:12.5px;">Assigned to <strong>${esc(t.assignee_name)}</strong> · ${esc(t.category)} · Due ${fmtDateTime(t.due_at)}</div>
          </div>
          <button class="icon-btn" id="m-close">&times;</button>
        </div>

        <div class="stack-md">
          <div class="between" style="background:var(--surface-2);padding:12px 14px;border-radius:11px;flex-wrap:wrap;gap:10px;">
            <div class="row-wrap">${workflowButtons(t)}</div>
            ${timerPillHtml(t)}
          </div>

          ${t.description ? `<p style="margin:0;font-size:13.5px;color:var(--text);">${esc(t.description)}</p>` : ''}
          ${t.completion_notes ? `<div style="padding:10px 12px;border-radius:9px;background:var(--emerald-soft);color:var(--emerald);font-size:13px;"><strong>Completion Notes:</strong> ${esc(t.completion_notes)}</div>` : ''}

          <div>
            <div class="between" style="margin-bottom:8px;">
              <strong style="font-size:13.5px;">Checklist (${t.subtask_done}/${t.subtask_total})</strong>
            </div>
            <div class="stack-sm" id="td-subtasks">
              ${(t.subtasks || []).map((s) => `
                <div class="subtask-row ${s.is_done ? 'done' : ''}">
                  <input type="checkbox" data-sub-id="${s.id}" ${s.is_done ? 'checked' : ''} />
                  <span class="flex-1">${esc(s.title)}</span>
                  <button class="icon-btn" style="width:24px;height:24px;" data-del-sub="${s.id}" title="Remove">&times;</button>
                </div>
              `).join('') || `<div class="muted" style="font-size:12.5px;">No checklist items yet.</div>`}
            </div>
            <form id="td-add-sub" class="row" style="margin-top:8px;">
              <input id="td-sub-input" placeholder="Add checklist item..." />
              <button type="submit" class="btn btn-sm">Add</button>
            </form>
          </div>

          <div>
            <div class="between" style="margin-bottom:6px;">
              <strong style="font-size:13.5px;">📎 Work Files / Documents / Images / PDFs (${(t.attachments || []).length})</strong>
              <label class="btn btn-soft btn-xs" style="cursor:pointer;">
                + Upload File
                <input type="file" id="td-file-input" multiple style="display:none;" />
              </label>
            </div>
            <div class="attach-grid" id="td-attachments">
              ${(t.attachments || []).map((a) => {
                const dlUrl = a.data_url || `/api/attachments/${a.id}/download`;
                const isImg = /^image\//i.test(a.mime_type || '');
                return `
                  <div class="attach-card">
                    ${isImg ? `<img class="attach-thumb" src="${a.data_url || `${dlUrl}?inline=1`}" alt="${esc(a.original_name)}" />` : `<div style="font-size:22px;">📄</div>`}
                    <div class="attach-name">${esc(a.original_name)}</div>
                    <div class="soft" style="font-size:10.5px;">${esc(a.uploader_name || '')} · ${Math.max(1, Math.round((a.size_bytes || 0) / 1024))} KB</div>
                    <div class="row" style="gap:5px;margin-top:auto;">
                      <a class="btn btn-xs btn-soft flex-1" href="${dlUrl}" download="${esc(a.original_name)}" style="text-decoration:none;">⬇ Save</a>
                      ${(isAdmin || a.uploaded_by === state.user.id) ? `<button class="btn btn-xs btn-danger" data-del-att="${a.id}">✕</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('') || `<div class="muted" style="font-size:12.5px;">No files uploaded yet. Upload PDF, images, Word, Excel, or any file.</div>`}
            </div>
          </div>

          <div>
            <strong style="display:block;font-size:13.5px;margin-bottom:8px;">Progress Updates &amp; Activity Log</strong>
            <form id="td-comment-form" class="stack-sm" style="margin-bottom:10px;">
              <div class="row">
                <input id="td-comment-input" placeholder="${isAdmin ? 'Post a note (tick Silent below to keep private from employee)...' : 'Post a quick update or note...'}" />
                <button type="submit" class="btn btn-soft btn-sm">Post</button>
              </div>
              ${isAdmin ? `<label class="row muted" style="font-size:12px;cursor:pointer;gap:6px;"><input type="checkbox" id="td-silent-note" style="width:auto;" checked /> 👁 Silent admin note (do NOT notify employee)</label>` : ''}
            </form>
            <div class="timeline" style="max-height:190px;overflow-y:auto;">
              ${(t.logs || []).map((l) => `
                <div class="timeline-item">
                  <span class="timeline-dot"></span>
                  <div>
                    <strong>${esc(l.user_name || 'Auto-Pilot')}</strong> · <span class="muted">${esc(l.note || l.action)}</span>
                    <div class="soft" style="font-size:11px;">${fmtDateTime(l.created_at)}</div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          ${isAdmin ? `
            <div class="modal-foot" style="justify-content:space-between;">
              <button type="button" class="btn btn-danger btn-sm" id="td-delete">Delete Task</button>
              <div class="row">
                <button type="button" class="btn btn-sm" id="td-edit">Edit Details</button>
                <button type="button" class="btn btn-primary btn-sm" id="td-done">Close</button>
              </div>
            </div>
          ` : `
            <div class="modal-foot"><button type="button" class="btn btn-primary btn-sm" id="td-done">Close</button></div>
          `}
        </div>
      `, true);

      document.getElementById('m-close').onclick = closeModal;
      document.getElementById('td-done').onclick = closeModal;

      const modalBox = document.getElementById('modal-box');
      modalBox.querySelectorAll('[data-action="status"]').forEach((btn) => {
        btn.onclick = async () => {
          const st = btn.getAttribute('data-status');
          const isStarting = st === 'started' || st === 'in_process';
          const otherRunning = isStarting ? await findOtherRunningTask(t.id) : null;
          if (statusChangeNeedsNote(t.status, st) || otherRunning) {
            return openStatusNoteModal(t.id, st, () => openTaskDetail(t.id), t.status, otherRunning);
          }
          try {
            await API.post(`/api/tasks/${t.id}/status`, { status: st });
            toast(`Marked ${STATUS_META[st].label}`, 'success');
            await openTaskDetail(t.id);
            renderView(false);
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      modalBox.querySelectorAll('[data-sub-id]').forEach((chk) => {
        chk.onchange = async () => {
          await API.patch(`/api/subtasks/${chk.getAttribute('data-sub-id')}`, { is_done: chk.checked });
          await openTaskDetail(t.id);
          renderView(false);
        };
      });
      modalBox.querySelectorAll('[data-del-sub]').forEach((b) => {
        b.onclick = async () => {
          await API.del(`/api/subtasks/${b.getAttribute('data-del-sub')}`);
          await openTaskDetail(t.id);
        };
      });
      document.getElementById('td-add-sub').onsubmit = async (e) => {
        e.preventDefault();
        const title = document.getElementById('td-sub-input').value.trim();
        if (!title) return;
        await API.post(`/api/tasks/${t.id}/subtasks`, { title });
        await openTaskDetail(t.id);
      };
      const fileInput = document.getElementById('td-file-input');
      if (fileInput) {
        fileInput.onchange = async () => {
          const files = Array.from(fileInput.files || []);
          for (const f of files) {
            try {
              const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(f);
              });
              await API.post(`/api/tasks/${t.id}/attachments`, {
                name: f.name,
                mime_type: f.type || 'application/octet-stream',
                size_bytes: f.size,
                data_base64: dataUrl,
              });
              toast(`Uploaded ${f.name}`, 'success');
            } catch (err) {
              toast(`Upload failed (${f.name}): ${err.message}`, 'error');
            }
          }
          await openTaskDetail(t.id);
          renderView(false);
        };
      }
      modalBox.querySelectorAll('[data-del-att]').forEach((b) => {
        b.onclick = async () => {
          if (!confirm('Remove this uploaded file?')) return;
          await API.del(`/api/attachments/${b.getAttribute('data-del-att')}`);
          toast('File removed.', 'success');
          await openTaskDetail(t.id);
          renderView(false);
        };
      });

      document.getElementById('td-comment-form').onsubmit = async (e) => {
        e.preventDefault();
        const note = document.getElementById('td-comment-input').value.trim();
        if (!note) return;
        const silentEl = document.getElementById('td-silent-note');
        const silent = Boolean(silentEl && silentEl.checked);
        await API.post(`/api/tasks/${t.id}/comments`, { note, silent });
        toast(silent ? 'Silent note saved (employee not notified).' : 'Update posted & notified!', 'success');
        await openTaskDetail(t.id);
      };

      const editBtn = document.getElementById('td-edit');
      if (editBtn) editBtn.onclick = () => openTaskModal(t);
      const delBtn = document.getElementById('td-delete');
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm('Delete this task permanently?')) return;
        await API.del(`/api/tasks/${t.id}`);
        closeModal();
        toast('Task deleted.', 'success');
        renderView(false);
      };
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ============ AUTH & BOOTSTRAP ============
  function showLogin() {
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    if (state.sse) { state.sse.close(); state.sse = null; }
  }

  function showApp() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    updateSidebarUser();
    loadNotifications();
    connectSSE();
    refreshActivityTaskDropdown();
    if (state.user.role === 'admin') loadUsers();
    setView(state.view);
  }

  function bindGlobalEvents() {
    // Login form
    document.getElementById('login-form').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('login-error');
      errBox.classList.add('hidden');
      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;
      try {
        const res = await API.post('/api/auth/login', { email, password });
        state.user = res.user;
        state.view = 'dashboard';
        showApp();
        toast(`Welcome back, ${res.user.name}!`, 'success');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    };

    // Quick demo pills removed for organization security

    // Sidebar navigation
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.onclick = () => setView(btn.getAttribute('data-view'));
    });

    // Mobile sidebar
    document.getElementById('menu-toggle').onclick = () => {
      document.getElementById('sidebar').classList.add('open');
      document.getElementById('sidebar-backdrop').classList.add('open');
    };
    const closeMenu = () => {
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebar-backdrop').classList.remove('open');
    };
    document.getElementById('sidebar-close').onclick = closeMenu;
    document.getElementById('sidebar-backdrop').onclick = closeMenu;

    // Logout
    document.getElementById('logout-btn').onclick = async () => {
      if (window.API && typeof window.API.stopLiveSync === 'function') window.API.stopLiveSync();
      await API.post('/api/auth/logout', {});
      state.user = null;
      showLogin();
    };

    // Change Password modal
    const chPwBtn = document.getElementById('change-pw-btn');
    if (chPwBtn) {
      chPwBtn.onclick = () => {
        openModal(`
          <div class="modal-head">
            <h2>🔒 Change My Password</h2>
            <button class="icon-btn" id="m-close">&times;</button>
          </div>
          <form id="chpw-form" class="stack-md">
            <div class="field"><label>Current Password</label><input id="cp-old" type="password" required /></div>
            <div class="field"><label>New Password (min 8 characters recommended)</label><input id="cp-new" type="password" minlength="6" required /></div>
            <div class="field"><label>Confirm New Password</label><input id="cp-confirm" type="password" minlength="6" required /></div>
            <div class="modal-foot">
              <button type="button" class="btn" id="m-cancel">Cancel</button>
              <button type="submit" class="btn btn-primary">Update Password</button>
            </div>
          </form>
        `);
        document.getElementById('m-close').onclick = closeModal;
        document.getElementById('m-cancel').onclick = closeModal;
        document.getElementById('chpw-form').onsubmit = async (e) => {
          e.preventDefault();
          const cur = document.getElementById('cp-old').value;
          const nw = document.getElementById('cp-new').value;
          const cf = document.getElementById('cp-confirm').value;
          if (nw !== cf) return toast('New passwords do not match.', 'error');
          try {
            await API.post('/api/auth/change-password', { current_password: cur, new_password: nw });
            closeModal();
            toast('Password updated securely!', 'success');
          } catch (err) { toast(err.message, 'error'); }
        };
      };
    }

    // Assign Task top button
    document.getElementById('new-task-top-btn').onclick = () => openTaskModal();

    // OPMA.in Live Activity Bar buttons (requires note + optional proof when stopping or switching!)
    const actTaskSel = document.getElementById('act-task-select');
    if (actTaskSel) {
      actTaskSel.onchange = () => {
        const cur = state.myActivity;
        if (!cur) return;
        const nextTaskId = actTaskSel.value ? Number(actTaskSel.value) : null;
        const prevTaskId = cur.task_id ? Number(cur.task_id) : null;
        if (nextTaskId === prevTaskId) return;
        if (cur.activity_type === 'break') return;
        openActivitySwitchModal({
          activityType: cur.activity_type,
          taskId: nextTaskId,
          onCancel: () => { actTaskSel.value = prevTaskId ? String(prevTaskId) : ''; },
        });
      };
    }

    document.querySelectorAll('#activity-bar .act-btn').forEach((btn) => {
      btn.onclick = async () => {
        const type = btn.getAttribute('data-act');
        const taskSel = document.getElementById('act-task-select');
        const taskId = type === 'break' ? null : (taskSel && taskSel.value ? Number(taskSel.value) : null);
        const cur = state.myActivity;
        const isSwitching = Boolean(cur && (cur.activity_type !== type || Number(cur.task_id || 0) !== Number(taskId || 0)));

        if (isSwitching || type === 'break') {
          openActivitySwitchModal({ activityType: type, taskId });
          return;
        }
        if (cur && !isSwitching) {
          toast(`Already tracking ${ACT_META[type].icon} ${ACT_META[type].label}`, 'info');
          return;
        }
        try {
          const res = await API.post('/api/activity/switch', {
            activity_type: type,
            note: '',
            task_id: taskId,
          });
          state.myActivity = res.active || null;
          renderActivityBar();
          const msg = res.active?.task_title
            ? `Started ${ACT_META[type].icon} ${ACT_META[type].label} on "${res.active.task_title}"`
            : `Started ${ACT_META[type].icon} ${ACT_META[type].label}`;
          toast(msg, 'success');
          if (state.view === 'dashboard' || state.view === 'tasks' || state.view === 'reports') renderView(false);
        } catch (err) { toast(err.message, 'error'); }
      };
    });
    const closeWorkBtn = document.getElementById('act-close-work');
    if (closeWorkBtn) {
      closeWorkBtn.onclick = () => openCloseWorkModal();
    }
    document.getElementById('act-add-call').onclick = async () => {
      try {
        const res = await API.post('/api/activity/counter', { kind: 'calling', delta: 1 });
        if (res.today_user) updateCounterButtons(res.today_user);
        else { state.myTodayCounts.call_count += 1; updateCounterButtons(); }
        toast(`📞 +1 Call logged! (Today: ${state.myTodayCounts.call_count})`, 'success');
        if (state.view === 'dashboard' || state.view === 'reports') renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };
    document.getElementById('act-add-email').onclick = async () => {
      try {
        const res = await API.post('/api/activity/counter', { kind: 'email', delta: 1 });
        if (res.today_user) updateCounterButtons(res.today_user);
        else { state.myTodayCounts.email_count += 1; updateCounterButtons(); }
        toast(`✉️ +1 Email logged! (Today: ${state.myTodayCounts.email_count})`, 'success');
        if (state.view === 'dashboard' || state.view === 'reports') renderView(false);
      } catch (err) { toast(err.message, 'error'); }
    };

    // Theme toggle
    document.getElementById('theme-toggle').onclick = () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
    };

    // Desktop notification + sound toggle
    document.getElementById('desktop-notif-btn').onclick = async () => {
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      state.soundEnabled = !state.soundEnabled;
      localStorage.setItem('tf_sound', state.soundEnabled ? '1' : '0');
      toast(`Sound alerts ${state.soundEnabled ? 'enabled' : 'muted'}. Desktop notifications: ${('Notification' in window) ? Notification.permission : 'unsupported'}`, 'info');
      if (state.soundEnabled) playChime();
    };

    // Notifications dropdown
    const notifToggle = document.getElementById('notif-toggle');
    const notifDrop = document.getElementById('notif-dropdown');
    notifToggle.onclick = (e) => {
      e.stopPropagation();
      notifDrop.classList.toggle('hidden');
      if (!notifDrop.classList.contains('hidden')) loadNotifications();
    };
    document.addEventListener('click', (e) => {
      if (!notifDrop.contains(e.target) && e.target !== notifToggle) {
        notifDrop.classList.add('hidden');
      }
    });
    document.getElementById('notif-mark-all').onclick = async () => {
      await API.post('/api/notifications/read-all', {});
      state.notifications.forEach((n) => { n.is_read = true; });
      state.unreadCount = 0;
      renderNotifUI();
    };

    // Modal backdrop close
    document.getElementById('modal-overlay').onclick = (e) => {
      if (e.target.id === 'modal-overlay') closeModal();
    };
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  async function init() {
    applyTheme();
    bindGlobalEvents();
    updateClock();
    state.ticker = setInterval(tickTimers, 1000);

    try {
      const info = await API.get('/api/public/info');
      state.companyName = info.company_name || state.companyName;
      document.getElementById('login-company-name').textContent = state.companyName;
    } catch { /* ignore */ }

    try {
      const me = await API.get('/api/auth/me');
      state.user = me.user;
      state.companyName = me.company_name || state.companyName;
      state.unreadCount = me.unread_notifications || 0;
      state.myActivity = me.active_activity || null;
      if (me.today_user) updateCounterButtons(me.today_user);
      renderActivityBar();
      showApp();
    } catch {
      showLogin();
    }
  }

  init();
})();
