/* Premier Studio FL — studio calendar */
(function () {
  'use strict';
  const cfg = window.PSFL_CONFIG;
  const store = window.PSFL.store;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));

  /* ── Helpers ─────────────────────────────────────────────── */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const iso = store.iso;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfWeek = d => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -d.getDay());
  const todayISO = () => iso(new Date());
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const money = n => '$' + (Math.round((n || 0) * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const time12 = t => {
    if (!t) return '';
    let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return m ? `${h}:${String(m).padStart(2, '0')}${ap}` : `${h}${ap}`;
  };
  const longDate = s => parse(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const shortDate = s => parse(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const svcById = id => cfg.services.find(s => s.id === id);
  const COUNTS = ['confirmed', 'completed'];

  /* Overlaps: a booking without an end time is assumed to last cfg.shootMinutes,
     and cfg.travelMinutes is kept free between two shoots. */
  const SHOOT = cfg.shootMinutes || 120, TRAVEL = cfg.travelMinutes != null ? cfg.travelMinutes : 30;
  const mins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const span = b => {
    if (!b.start_time) return null;
    const a = mins(b.start_time); let z = b.end_time ? mins(b.end_time) : a + SHOOT;
    if (z <= a) z = a + SHOOT;
    return [a, z];
  };
  const hhmm = n => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
  // Other bookings that clash with b: kind 'overlap' (times cross) or 'tight' (less than the travel gap).
  function clashesOf(b, statuses) {
    const s = span(b); if (!s) return [];
    return S.bookings.filter(o => o.id !== b.id && o.date === b.date && statuses.includes(o.status)).map(o => {
      const t = span(o); if (!t) return null;
      const gap = Math.max(t[0] - s[1], s[0] - t[1]);
      if (gap < 0) return { b: o, kind: 'overlap', t };
      if (gap < TRAVEL) return { b: o, kind: 'tight', t, gap, after: s[0] >= t[1] };
      return null;
    }).filter(Boolean).sort((x, y) => x.t[0] - y.t[0]);
  }
  const clashText = c => {
    const who = esc(c.b.client_name || label(c.b)), when = `${time12(hhmm(c.t[0]))}–${time12(hhmm(c.t[1]))}`, where = c.b.location ? ' · ' + esc(c.b.location) : '';
    if (c.b.status === 'pending') return `Also requested at this time: ${who}, ${when}`;
    return c.kind === 'overlap' ? `Overlaps ${who}, ${when}${where}` : `Only ${c.gap} min ${c.after ? 'after' : 'before'} ${who} (${when}${where})`;
  };

  const amountOf = b => (b.amount != null && b.amount !== '') ? Number(b.amount) || 0
    : (b.players || []).reduce((t, p) => t + (Number(p.amount) || 0), 0);
  const collectedOf = b => b.paid ? amountOf(b) : (b.players || []).reduce((t, p) => t + (p.paid ? Number(p.amount) || 0 : 0), 0);
  const estimate = services => (services || []).reduce((t, s) => { const d = svcById(s.id); return t + (d ? d.price * (Number(s.qty) || 1) : 0); }, 0);
  const svcLabel = s => { const d = svcById(s.id); const n = d ? d.name : s.id; return (Number(s.qty) > 1 ? s.qty + ' × ' : '') + n; };
  const svcText = b => (b.services || []).map(svcLabel).join(', ');
  const label = b => b.title || b.team || b.client_name || 'Booking';

  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  /* ── State ───────────────────────────────────────────────── */
  const S = { bookings: [], blocked: [], view: 'calendar', cal: ls('psfl_cal') || 'month', cursor: new Date(), q: '', ePeriod: 'month', eCursor: new Date(), editing: null, qty: 1, amountTouched: false };
  const blockedMap = () => Object.fromEntries(S.blocked.map(b => [b.date, b]));
  function visible() {
    const q = S.q.trim().toLowerCase();
    return S.bookings.filter(b => {
      if (b.status === 'declined') return false;
      if (!q) return true;
      return [b.client_name, b.client_email, b.team, b.title, b.location, b.sport, b.notes, ...(b.players || []).map(p => p.name + ' ' + (p.position || ''))].join(' ').toLowerCase().includes(q);
    });
  }
  function byDate(list) {
    const m = {}; list.forEach(b => { (m[b.date] = m[b.date] || []).push(b); });
    Object.values(m).forEach(a => a.sort((x, y) => (x.start_time || '99').localeCompare(y.start_time || '99')));
    return m;
  }

  /* ── Auth ────────────────────────────────────────────────── */
  async function boot() {
    if (store.mode === 'demo') { $('#demoBanner').hidden = false; return enterApp(); }
    store.onAuthEvent(evt => { if (evt === 'PASSWORD_RECOVERY') { showLogin(); $('#loginForm').hidden = true; $('#newPwForm').hidden = false; } });
    let user = null;
    try { user = await store.getUser(); }
    catch (e) { if (readCopy()) return enterApp(); } // no signal: open with the bookings saved on this device
    if (user && store.needsPassword) { showLogin(); $('#loginForm').hidden = true; $('#newPwForm').hidden = false; return; }
    if (user) return checkStaff();
    showLogin();
  }
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; }
  async function checkStaff() {
    try {
      if (await store.isStaff()) return enterApp();
      await store.signOut(); showLogin();
      $('#loginMsg').textContent = "This account doesn't have access.";
    } catch (e) { showLogin(); $('#loginMsg').textContent = e.message; }
  }
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), msg = $('#loginMsg');
    btn.disabled = true; msg.textContent = ''; msg.className = 'msg';
    try { await store.signIn(f.email.value.trim(), f.password.value); await checkStaff(); }
    catch (err) { msg.textContent = /invalid/i.test(err.message) ? 'Wrong email or password.' : err.message; }
    btn.disabled = false;
  });
  $('#forgotBtn').addEventListener('click', async () => {
    const email = $('#loginForm').email.value.trim(), msg = $('#loginMsg');
    if (!email) { msg.className = 'msg'; msg.textContent = 'Type your email first.'; return; }
    try { await store.sendReset(email); msg.className = 'msg ok'; msg.textContent = 'Check your email for a reset link.'; }
    catch (err) { msg.className = 'msg'; msg.textContent = err.message; }
  });
  $('#newPwForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await store.updatePassword(e.target.password.value);
      history.replaceState(null, '', location.pathname);
      $('#newPwForm').hidden = true; $('#loginForm').hidden = false; checkStaff();
    } catch (err) { $('#newPwMsg').textContent = err.message; }
  });

  async function enterApp() {
    $('#login').hidden = true; $('#app').hidden = false;
    const F = $('#bookingForm');
    F.service.innerHTML = '<option value="">None</option>' + cfg.services.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    F.sport.innerHTML = '<option value="">None</option>' + cfg.sports.map(s => `<option>${esc(s)}</option>`).join('');
    setCal(S.cal, true);
    await reload();
    if (!S.subscribed) { S.subscribed = true; store.subscribe(debounce(reload, 300)); }
    store.cleanupGalleries(30).catch(e => console.warn('Gallery cleanup', e));
    if (location.hash === '#requests' || /view=requests/.test(location.hash)) setView('requests');
  }
  /* Every successful load is also kept on this device, so a bad connection
     never shows an empty calendar: the last copy stays visible until we reconnect. */
  const COPY = 'psfl_studio_copy';
  function readCopy() { try { return JSON.parse(ls(COPY)) || null; } catch (e) { return null; } }
  function showSync(msg) {
    const el = $('#syncBanner'); el.hidden = !msg;
    if (msg) el.innerHTML = `${esc(msg)} <button type="button">Try again</button>`;
  }
  let retryT;
  async function reload() {
    clearTimeout(retryT);
    try {
      if (store.mode === 'live' && !(await store.ensureSession())) return signedOut();
      const [b, x] = await Promise.all([store.listBookings(), store.listBlocked()]);
      // An empty answer can also mean the sign-in quietly ran out. Check before trusting it.
      if (store.mode === 'live' && !(b || []).length && !(await store.isStaff())) return signedOut();
      S.bookings = b || []; S.blocked = x || [];
      if (store.mode === 'live') ls(COPY, JSON.stringify({ at: new Date().toISOString(), bookings: S.bookings, blocked: S.blocked }));
      showSync('');
      renderAll();
    } catch (e) {
      const copy = readCopy();
      if (copy && !S.bookings.length) { S.bookings = copy.bookings || []; S.blocked = copy.blocked || []; renderAll(); }
      const when = copy ? new Date(copy.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
      const off = !navigator.onLine || e.message === 'offline';
      showSync(off && S.bookings.length ? `No connection. Showing your bookings as of ${when}. They update when you're back online.`
        : S.bookings.length
        ? `Can't reach your bookings right now. Showing the copy saved ${when ? 'on ' + when : 'earlier'}. Your bookings are safe online.`
        : "Can't reach your bookings right now. Your bookings are safe online.");
      retryT = setTimeout(reload, 15000);
    }
  }
  function signedOut() {
    showLogin(); $('#loginMsg').className = 'msg'; $('#loginMsg').textContent = 'Please sign in again.';
  }
  $('#syncBanner').addEventListener('click', e => { if (e.target.closest('button')) reload(); });
  // Phones pause pages in the background. Fetch fresh bookings whenever the page comes back.
  const wake = debounce(() => { if (!$('#app').hidden) reload(); }, 400);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', e => { if (e.persisted) wake(); });
  function renderAll() {
    const pending = S.bookings.filter(b => b.status === 'pending').length;
    $('#reqCount').hidden = !pending; $('#reqCount').textContent = pending;
    if (S.view === 'calendar') renderCalendar();
    if (S.view === 'requests') renderRequests();
    if (S.view === 'earnings') renderEarnings();
  }

  /* ── Navigation ──────────────────────────────────────────── */
  function setView(v) {
    S.view = v;
    $$('.tab').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    $$('.view').forEach(el => { el.hidden = el.id !== 'view-' + v; });
    renderAll();
  }
  $$('.tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));

  $('#moreBtn').addEventListener('click', e => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    menu(`<button data-a="off">Time off</button><button data-a="fs">${document.fullscreenElement ? 'Exit full screen' : 'Full screen'}</button>
      <button data-a="backup">Download backup</button>
      <a href="../booking.html" target="_blank" rel="noopener">Open public booking page</a>
      ${store.mode === 'live' ? '<button data-a="out">Sign out</button>' : ''}`, r.right - 220, r.bottom + 6, async a => {
      if (a === 'off') openOff();
      if (a === 'fs') toggleFS();
      if (a === 'backup') downloadBackup();
      if (a === 'out') { ls(COPY, ''); await store.signOut(); location.reload(); }
    });
  });
  function toggleFS() {
    const hint = () => toast('Use your browser’s full screen (⌃⌘F on Mac, F11 on Windows)');
    try {
      if (!document.fullscreenElement) { const p = document.documentElement.requestFullscreen(); if (p) p.catch(hint); }
      else document.exitFullscreen();
    } catch (e) { hint(); }
  }

  /* ── Popover menu ────────────────────────────────────────── */
  function menu(html, x, y, onPick) {
    const m = $('#menu'); m.innerHTML = html; m.hidden = false;
    // x = 'center' puts a dialog in the middle of the screen.
    if (x === 'center') { x = (innerWidth - m.offsetWidth) / 2; y = (innerHeight - m.offsetHeight) / 2; }
    m.style.left = Math.max(8, Math.min(x, innerWidth - Math.max(230, m.offsetWidth + 8))) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
    m.onclick = ev => { const t = ev.target.closest('[data-a]'); if (t) { m.hidden = true; onPick(t.dataset.a); } else if (ev.target.closest('a')) m.hidden = true; };
  }
  document.addEventListener('mousedown', e => { if (!e.target.closest('#menu') && !e.target.closest('#moreBtn')) $('#menu').hidden = true; });
  function ask(msg, okLabel) {
    return new Promise(resolve => {
      menu(`<div class="mh">${esc(msg)}</div><button data-a="ok" class="danger">${esc(okLabel)}</button><button data-a="no">Cancel</button>`,
        'center', 0, a => resolve(a === 'ok'));
    });
  }

  /* ── Calendar ────────────────────────────────────────────── */
  function setCal(m, silent) {
    S.cal = m; ls('psfl_cal', m);
    $$('#calSeg button').forEach(x => x.classList.toggle('on', x.dataset.cal === m));
    if (!silent) renderCalendar();
  }
  $$('#calSeg button').forEach(b => b.addEventListener('click', () => setCal(b.dataset.cal)));
  const phone = () => innerWidth <= 860;
  function renderCalendar() {
    const c = S.cursor;
    if (phone() && S.cal === 'week') setCal('month', true);
    if (S.cal === 'week') {
      const a = startOfWeek(c), z = addDays(a, 6);
      $('#calTitle').innerHTML = a.getMonth() === z.getMonth()
        ? `${MONTHS[a.getMonth()]} <span>${a.getDate()}–${z.getDate()}</span>`
        : `${MONTHS[a.getMonth()].slice(0, 3)} – ${MONTHS[z.getMonth()].slice(0, 3)} <span>${z.getFullYear()}</span>`;
    } else if (S.cal === 'list') $('#calTitle').innerHTML = S.q ? `Search <span>${esc(S.q)}</span>` : 'Upcoming';
    else $('#calTitle').innerHTML = `${MONTHS[c.getMonth()]} <span>${c.getFullYear()}</span>`;
    $('#prevBtn').parentNode.style.visibility = S.cal === 'list' ? 'hidden' : '';
    const body = $('#calBody');
    body.innerHTML = S.cal === 'week' ? weekHTML() : S.cal === 'list' ? listHTML() : monthHTML();
    if (S.cal === 'week') { const el = $('#wkScroll'); if (el) el.scrollTop = (8 - H0) * HH; }
  }

  const evLine = b => `<div class="ev-line ${b.status}" data-id="${b.id}" title="${esc(label(b))}"><i class="dot"></i>${b.start_time ? `<span class="t">${time12(b.start_time)}</span>` : ''}<span class="n">${esc(label(b))}</span></div>`;

  function monthHTML() {
    const c = S.cursor, first = new Date(c.getFullYear(), c.getMonth(), 1), last = new Date(c.getFullYear(), c.getMonth() + 1, 0);
    const start = startOfWeek(first), t = todayISO(), map = byDate(visible()), blk = blockedMap();
    const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    const small = phone();
    if (!S.sel || S.sel.slice(0, 7) !== iso(first).slice(0, 7)) S.sel = t.slice(0, 7) === iso(first).slice(0, 7) ? t : iso(first);
    const cellH = (($('#calBody').clientHeight || 600) - 30) / weeks;
    const fit = Math.max(1, Math.floor((cellH - 42) / 22));
    let h = `<div class="month"><div class="dow">${DOW.map(d => `<div>${d}</div>`).join('')}</div><div class="grid" style="grid-template-rows:repeat(${weeks},minmax(0,1fr))">`;
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i), k = iso(d), items = map[k] || [];
      const show = items.length > fit ? fit - 1 : items.length;
      h += `<div class="day${d.getMonth() !== c.getMonth() ? ' out' : ''}${k === t ? ' today' : ''}${blk[k] ? ' off' : ''}${small && k === S.sel ? ' sel' : ''}" data-date="${k}">
        <span class="dnum">${d.getDate()}</span>
        ${blk[k] ? `<span class="off-label">${esc(blk[k].reason || 'Unavailable')}</span>` : ''}
        ${items.slice(0, show).map(evLine).join('')}
        ${items.length > show ? `<span class="more-line">${items.length - show} more</span>` : ''}
      </div>`;
    }
    h += '</div></div>';
    if (small) {
      const items = map[S.sel] || [], off = blk[S.sel];
      h += `<div class="agenda"><div class="ag-head"><b>${esc(longDate(S.sel))}</b>${off ? `<span>${esc(off.reason || 'Unavailable')}</span>` : ''}</div>
        ${items.length ? `<div class="rows">${items.map(itemHTML).join('')}</div>` : `<p class="ag-empty">${off ? 'You marked this day unavailable.' : 'Nothing booked yet.'}</p>`}
        <div class="ag-actions"><button class="btn primary" data-new="${S.sel}">Add booking</button>${off ? `<button class="text-btn" data-block="${S.sel}">Make available again</button>` : `<button class="text-btn" data-off="${S.sel}">Time off</button>`}</div></div>`;
    }
    return h;
  }

  const H0 = 6, H1 = 23, HH = 52;
  function weekHTML() {
    const a = startOfWeek(S.cursor), t = todayISO(), map = byDate(visible()), blk = blockedMap();
    let head = '<div></div>', all = '<div></div>', cols = '', hours = '<div>';
    for (let h = H0; h < H1; h++) hours += `<div class="hr">${h === H0 ? '' : time12(String(h).padStart(2, '0') + ':00')}</div>`;
    hours += '</div>';
    for (let i = 0; i < 7; i++) {
      const d = addDays(a, i), k = iso(d), items = map[k] || [];
      head += `<div class="${k === t ? 'today' : ''}" data-date="${k}">${DOW[d.getDay()]}<b>${d.getDate()}</b></div>`;
      all += `<div data-date="${k}">${blk[k] ? `<span class="off-label">${esc(blk[k].reason || 'Unavailable')}</span>` : ''}${items.filter(b => !b.start_time).map(evLine).join('')}</div>`;
      let evs = '', slots = '', now = '';
      items.filter(b => b.start_time).forEach(b => {
        const [h, m] = b.start_time.split(':').map(Number);
        let dur = 60;
        if (b.end_time) { const [eh, em] = b.end_time.split(':').map(Number); dur = Math.max(30, eh * 60 + em - (h * 60 + m)); }
        const top = Math.max(0, (h - H0) * HH + m / 60 * HH), ht = Math.max(24, dur / 60 * HH - 2);
        evs += `<div class="blk ${b.status}" data-id="${b.id}" style="top:${top}px;height:${ht}px"><b>${esc(label(b))}</b><span>${time12(b.start_time)}${b.location ? ' · ' + esc(b.location) : ''}</span></div>`;
      });
      for (let h = H0; h < H1; h++) slots += `<div class="slot" data-date="${k}" data-hour="${h}"></div>`;
      if (k === t) { const n = new Date(); if (n.getHours() >= H0 && n.getHours() < H1) now = `<div class="now" style="top:${(n.getHours() - H0) * HH + n.getMinutes() / 60 * HH}px"></div>`; }
      cols += `<div class="col">${slots}${evs}${now}</div>`;
    }
    return `<div class="week"><div class="wk-head">${head}</div><div class="wk-all">${all}</div><div class="wk-scroll" id="wkScroll"><div class="wk-grid">${hours}${cols}</div></div></div>`;
  }

  function listHTML() {
    const t = todayISO();
    const list = visible().filter(b => S.q || (b.date >= t && b.status !== 'cancelled'));
    if (!list.length) return `<div class="list"><div class="empty"><b>${S.q ? 'No matches' : 'Nothing coming up'}</b>${S.q ? 'Try another name, team or player.' : 'Click New booking to add one.'}</div></div>`;
    const map = byDate(list), keys = Object.keys(map).sort();
    if (S.q) keys.reverse();
    return '<div class="list">' + keys.map(k => {
      const d = parse(k);
      return `<div class="list-day"><div class="list-date"><b>${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}</b>${DOW[d.getDay()]}${k.slice(0, 4) !== t.slice(0, 4) ? ' ' + k.slice(0, 4) : ''}</div><div class="rows">${map[k].map(itemHTML).join('')}</div></div>`;
    }).join('') + '</div>';
  }
  function itemHTML(b) {
    const amt = amountOf(b), owed = amt - collectedOf(b);
    const sub = [b.status === 'pending' ? 'Request' : b.status === 'declined' ? 'Declined' : '', svcText(b), b.location].filter(Boolean).map(esc).join(' · ');
    return `<div class="item" data-id="${b.id}"><span class="t">${b.start_time ? time12(b.start_time) : 'All day'}</span>
      <div><div class="n">${esc(label(b))}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>
      <div class="a num">${amt ? money(amt) + (owed > 0 ? `<small class="owed">${money(owed)} owed</small>` : '<small>Paid</small>') : ''}</div></div>`;
  }

  function shift(n) {
    const c = S.cursor;
    S.cursor = S.cal === 'month' ? new Date(c.getFullYear(), c.getMonth() + n, 1) : addDays(c, 7 * n);
    S.sel = null;
    renderCalendar();
  }
  $('#prevBtn').addEventListener('click', () => shift(-1));
  $('#nextBtn').addEventListener('click', () => shift(1));
  $('#todayBtn').addEventListener('click', () => { S.cursor = new Date(); S.sel = null; renderCalendar(); });
  $('#searchInput').addEventListener('input', debounce(() => {
    S.q = $('#searchInput').value.trim();
    if (S.q && S.cal !== 'list') { S.prevCal = S.cal; setCal('list'); }
    else if (!S.q && S.prevCal) { setCal(S.prevCal); S.prevCal = null; }
    else renderCalendar();
  }, 150));
  window.addEventListener('resize', debounce(() => { if (S.view === 'calendar' && S.cal === 'month') renderCalendar(); }, 120));

  $('#calBody').addEventListener('click', e => {
    const nb = e.target.closest('[data-new]');
    if (nb) return openBooking(null, nb.dataset.new);
    const ob = e.target.closest('[data-off]');
    if (ob) return openOff(ob.dataset.off);
    const bl = e.target.closest('[data-block]');
    if (bl) return toggleBlock(bl.dataset.block, !blockedMap()[bl.dataset.block]);
    if (phone() && S.cal === 'month') {
      const cell = e.target.closest('.day');
      if (cell) { S.sel = cell.dataset.date; return renderCalendar(); }
    }
    const ev = e.target.closest('[data-id]');
    if (ev) return openBooking(S.bookings.find(b => b.id === ev.dataset.id));
    if (e.target.closest('.more-line')) { S.cursor = parse(e.target.closest('[data-date]').dataset.date); return setCal('week'); }
    const slot = e.target.closest('.slot');
    if (slot) return openBooking(null, slot.dataset.date, String(slot.dataset.hour).padStart(2, '0') + ':00');
    const day = e.target.closest('[data-date]');
    if (!day) return;
    const items = (byDate(visible())[day.dataset.date] || []);
    if (phone() && items.length && day.classList.contains('day')) {
      const r = day.getBoundingClientRect();
      return menu(`<div class="mh">${esc(longDate(day.dataset.date))}</div>` + items.map(b => `<button data-a="${b.id}">${b.start_time ? time12(b.start_time) + ' · ' : ''}${esc(label(b))}</button>`).join('') + '<button data-a="new">+ New booking</button>',
        r.left, r.bottom, a => a === 'new' ? openBooking(null, day.dataset.date) : openBooking(S.bookings.find(b => b.id === a)));
    }
    openBooking(null, day.dataset.date);
  });
  $('#calBody').addEventListener('contextmenu', e => {
    const day = e.target.closest('[data-date]'); if (!day || e.target.closest('[data-id]')) return;
    e.preventDefault(); dayMenu(day.dataset.date, e.clientX, e.clientY);
  });
  function dayMenu(date, x, y) {
    const off = blockedMap()[date];
    menu(`<div class="mh">${esc(longDate(date))}</div><button data-a="new">New booking</button><button data-a="${off ? 'unblock' : 'block'}">${off ? 'Make available again' : 'Mark unavailable'}</button>${off ? '' : '<button data-a="off">Time off from this day…</button>'}`, x, y, a => {
      if (a === 'new') openBooking(null, date); else if (a === 'off') openOff(date); else toggleBlock(date, a === 'block');
    });
  }
  async function toggleBlock(date, block) {
    try {
      if (block) await store.blockDay(date, 'Unavailable'); else await store.unblockDay(date);
      toast(block ? 'Day marked unavailable' : 'Day is available again'); reload();
    } catch (e) { toast(e.message, true); }
  }

  /* ── Time off ────────────────────────────────────────────── */
  const OF = $('#offForm');
  function offRanges() {
    const t = todayISO(), days = S.blocked.filter(b => b.date >= t).sort((a, b) => a.date.localeCompare(b.date));
    const out = [];
    days.forEach(b => {
      const last = out[out.length - 1];
      if (last && iso(addDays(parse(last.to), 1)) === b.date && (last.reason || '') === (b.reason || '')) { last.to = b.date; last.dates.push(b.date); }
      else out.push({ from: b.date, to: b.date, reason: b.reason, dates: [b.date] });
    });
    return out;
  }
  const rangeText = r => {
    const a = parse(r.from), z = parse(r.to), md = d => `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
    return r.from === r.to ? `${DOW[a.getDay()]}, ${md(a)}` : a.getMonth() === z.getMonth() ? `${md(a)} – ${z.getDate()}` : `${md(a)} – ${md(z)}`;
  };
  function renderOffList() {
    const rs = offRanges();
    $('#offListLabel').hidden = !rs.length;
    $('#offList').innerHTML = rs.map((r, i) => `<div class="row"><span>${esc(rangeText(r))}${r.reason && r.reason !== 'Unavailable' ? ` <small>${esc(r.reason)}</small>` : ''}</span><button type="button" class="text-btn danger" data-rm="${i}">Remove</button></div>`).join('');
  }
  function openOff(date) {
    OF.reset(); $('#offMsg').textContent = '';
    if (date) { OF.from.value = date; OF.to.value = date; }
    renderOffList();
    $('#scrim').hidden = false; $('#offSheet').hidden = false;
    S.offOpen = true;
  }
  function closeOff() { $('#offSheet').hidden = true; $('#scrim').hidden = true; S.offOpen = false; }
  $('#offBtn').addEventListener('click', () => openOff());
  $('#offCancel').addEventListener('click', closeOff);
  $('#scrim').addEventListener('click', () => { if (S.offOpen) closeOff(); });
  $('#offChips').addEventListener('click', e => {
    const q = e.target.closest('[data-q]'); if (!q) return;
    const n = new Date(); n.setHours(0, 0, 0, 0);
    let sat = addDays(n, (6 - n.getDay() + 7) % 7);
    if (n.getDay() === 0) sat = addDays(n, -1);
    if (q.dataset.q === 'next') sat = addDays(sat, 7);
    const from = n > sat ? n : sat;
    OF.from.value = iso(from); OF.to.value = iso(addDays(sat, 1));
  });
  OF.from.addEventListener('change', () => { if (!OF.to.value || OF.to.value < OF.from.value) OF.to.value = OF.from.value; });
  OF.addEventListener('submit', async e => {
    e.preventDefault();
    const a = OF.from.value, z = OF.to.value || a, msg = $('#offMsg');
    if (!a) { msg.textContent = 'Pick the first day.'; return; }
    if (z < a) { msg.textContent = 'The last day is before the first day.'; return; }
    const dates = []; for (let d = parse(a); iso(d) <= z; d = addDays(d, 1)) dates.push(iso(d));
    if (dates.length > 120) { msg.textContent = 'That is more than 120 days. Pick a shorter stretch.'; return; }
    const clash = S.bookings.filter(b => ['confirmed', 'pending'].includes(b.status) && b.date >= a && b.date <= z);
    if (clash.length && !(await ask(`${clash.length} booking${clash.length > 1 ? 's are' : ' is'} already on those days. Block them anyway?`, 'Block anyway'))) return;
    try {
      await store.blockDays(dates, OF.reason.value.trim() || 'Time off');
      closeOff(); toast(dates.length === 1 ? 'Day blocked' : `${dates.length} days blocked`); reload();
    } catch (err) { msg.textContent = err.message; }
  });
  $('#offList').addEventListener('click', async e => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    const r = offRanges()[+b.dataset.rm]; if (!r) return;
    try { await store.unblockDays(r.dates); toast('Time off removed'); await reload(); renderOffList(); }
    catch (err) { toast(err.message, true); }
  });

  /* ── Requests ────────────────────────────────────────────── */
  function renderRequests() {
    const t = todayISO();
    const pending = S.bookings.filter(b => b.status === 'pending').sort((a, b) => a.date.localeCompare(b.date));
    const handled = S.bookings.filter(b => b.source === 'website' && b.status !== 'pending')
      .sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || '')).slice(0, 6);
    let h = '<div class="inner">';
    if (!pending.length) h += '<div class="empty"><b>No new requests</b>Requests from your booking page show up here.</div>';
    else h += pending.map(b => {
      const d = parse(b.date), est = estimate(b.services);
      const same = S.bookings.filter(x => x.date === b.date && x.status === 'confirmed');
      const clash = clashesOf(b, ['confirmed', 'pending']);
      const contact = [b.client_email, b.client_phone].filter(Boolean).map(esc).join(' · ');
      const players = (b.players || []).map(p => p.name).filter(Boolean);
      return `<div class="req" data-id="${b.id}">
        <div class="req-date"><b>${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}</b>${DOW[d.getDay()]}${b.start_time ? ' · ' + time12(b.start_time) : ''}</div>
        <div class="req-main">
          <div class="req-name">${esc(b.client_name)}</div>
          <div class="req-sub">${[svcText(b), est ? money(est) : '', players.join(', '), b.team, b.location].filter(Boolean).map(esc).join(' · ')}</div>
          ${contact ? `<div class="req-sub">${contact}</div>` : ''}
          ${b.client_message ? `<div class="req-msg">“${esc(b.client_message)}”</div>` : ''}
          ${clash.map(c => `<div class="req-warn${c.kind === 'overlap' && c.b.status === 'confirmed' ? ' hard' : ''}">${clashText(c)}</div>`).join('')}
          ${same.length && !clash.some(c => c.b.status === 'confirmed') ? `<div class="req-warn soft">You already have ${same.length} booking${same.length > 1 ? 's' : ''} that day</div>` : ''}
          ${b.date < t ? '<div class="req-warn">This date has passed</div>' : ''}
        </div>
        <div class="req-actions"><button class="btn" data-act="decline">Decline</button><button class="btn primary" data-act="approve">Accept</button></div>
      </div>`;
    }).join('');
    if (handled.length) h += `<p class="section">Recently handled</p><div class="rows">${handled.map(itemHTML).join('')}</div>`;
    $('#requestsBody').innerHTML = h + '</div>';
  }
  $('#requestsBody').addEventListener('click', e => {
    const card = e.target.closest('[data-id]'); if (!card) return;
    const b = S.bookings.find(x => x.id === card.dataset.id);
    const act = e.target.dataset.act;
    if (act === 'approve') return approve(b);
    if (act === 'decline') return decline(b);
    openBooking(b);
  });
  async function approve(b, fromSheet) {
    const hit = clashesOf(b, ['confirmed']);
    if (hit.length) {
      const c = hit[0], who = c.b.client_name || label(c.b), when = time12(hhmm(c.t[0]));
      const msg = c.kind === 'overlap' ? `This overlaps ${who} at ${when}. Accept anyway?` : `This is only ${c.gap} min ${c.after ? 'after' : 'before'} ${who} at ${when}. Accept anyway?`;
      if (!(await ask(hit.length > 1 ? msg.replace(' Accept', ` (+${hit.length - 1} more) Accept`) : msg, 'Accept anyway'))) return;
    }
    const row = Object.assign({}, b, { status: 'confirmed' });
    if ((row.amount == null || row.amount === '') && estimate(row.services)) row.amount = estimate(row.services);
    try {
      await store.saveBooking(row);
      if (fromSheet) closeSheet();
      await reload();
      if (row.client_email) {
        menu(`<div class="mh">Accepted and added to the calendar</div><a href="${esc(mailto(row))}" target="_blank" rel="noopener">Email ${esc(row.client_name.split(' ')[0])} a confirmation</a><button data-a="x">Done</button>`,
          'center', 0, () => {});
      } else toast('Accepted and added to the calendar');
    } catch (e) { toast(e.message, true); }
  }
  async function decline(b, fromSheet) {
    if (!(await ask(`Decline ${b.client_name}'s request?`, 'Decline'))) return;
    try { await store.saveBooking(Object.assign({}, b, { status: 'declined' })); toast('Request declined'); if (fromSheet) closeSheet(); reload(); }
    catch (e) { toast(e.message, true); }
  }
  function mailto(b) {
    const first = (b.client_name || '').split(' ')[0] || 'there';
    const when = longDate(b.date) + (b.start_time ? ' at ' + time12(b.start_time) : '');
    let subject, body;
    if (b.status === 'completed') {
      subject = 'Your photos — Premier Studio FL';
      body = `Hi ${first},\n\nThanks again for having us on ${longDate(b.date)}! Your photos are being edited and will be delivered soon.` +
        (amountOf(b) > collectedOf(b) ? `\n\nThe remaining balance is ${money(amountOf(b) - collectedOf(b))}.` : '') + `\n\nPremier Studio FL\npremierstudiofl.com`;
    } else {
      subject = `You're booked — ${shortDate(b.date)} · Premier Studio FL`;
      body = `Hi ${first},\n\nYour session is confirmed.\n\nWhen: ${when}\n` + (b.location ? `Where: ${b.location}\n` : '') +
        (svcText(b) ? `Service: ${svcText(b)}\n` : '') + (amountOf(b) ? `Total: ${money(amountOf(b))}\n` : '') +
        `\nIf anything changes, just reply to this email.\n\nSee you there,\nPremier Studio FL\npremierstudiofl.com`;
    }
    return `mailto:${encodeURIComponent(b.client_email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /* ── Booking sheet ───────────────────────────────────────── */
  const F = $('#bookingForm');
  const TEXT = ['client_name', 'date', 'start_time', 'end_time', 'client_email', 'client_phone', 'location', 'team', 'notes'];
  function openBooking(b, date, time) {
    S.editing = b || null;
    const isNew = !b;
    b = b || { status: 'confirmed', date: date || todayISO(), start_time: time || '', services: [], players: [] };
    F.reset();
    TEXT.forEach(k => { F[k].value = b[k] ? String(b[k]).slice(0, k.endsWith('time') ? 5 : undefined) : ''; });
    if (b.sport && !cfg.sports.includes(b.sport)) F.sport.insertAdjacentHTML('beforeend', `<option>${esc(b.sport)}</option>`);
    F.sport.value = b.sport || '';
    F.status.value = b.status === 'declined' ? 'cancelled' : b.status;
    const s0 = (b.services || [])[0];
    F.service.value = s0 ? s0.id : ''; S.qty = s0 ? (Number(s0.qty) || 1) : 1;
    F.amount.value = b.amount != null && b.amount !== '' ? b.amount : '';
    S.amountTouched = !isNew && F.amount.value !== '';
    F.paid.checked = !!b.paid;
    $$('#bookingForm .missing').forEach(x => x.classList.remove('missing'));
    syncPositions(); $('#players').innerHTML = ''; (b.players || []).forEach(addPlayerRow);
    syncQty();

    const pending = b.status === 'pending';
    $('#sheetTitle').textContent = isNew ? 'New booking' : pending ? 'Request' : 'Booking';
    const note = $('#requestNote');
    note.hidden = b.source !== 'website';
    if (!note.hidden) note.innerHTML = `Sent from your booking page${b.created_at ? ' on ' + esc(new Date(b.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : ''}.${b.client_message ? `<q>${esc(b.client_message)}</q>` : ''}`;
    const hasMore = !isNew && (b.team || (b.players || []).length || b.notes);
    setMore(!!hasMore || pending);
    $('#approveBtn').hidden = $('#declineBtn').hidden = !pending;
    $('#deleteBtn').hidden = isNew || pending;
    $('#blockBtn').hidden = !isNew;
    $('#mailBtn').hidden = !b.client_email || pending;
    $('#galBtn').hidden = isNew || pending;
    if (b.client_email) $('#mailBtn').href = mailto(b);
    $('#scrim').hidden = false; $('#sheet').hidden = false;
    if (isNew) setTimeout(() => F.client_name.focus(), 60);
  }
  function closeSheet() { $('#sheet').hidden = true; $('#scrim').hidden = true; S.editing = null; }
  $('#cancelBtn').addEventListener('click', closeSheet);
  $('#scrim').addEventListener('click', closeSheet);

  /* ── Gallery ─────────────────────────────────────────────── */
  const G = { b: null, g: null, busy: false };
  const galUrl = g => new URL('../gallery.html?g=' + encodeURIComponent(g.slug), location.href).href;
  const slugify = s => (s || 'photos').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 30) || 'photos';
  const rand = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghjkmnpqrstuvwxyz23456789'[x % 31]).join('');
  function galSubtitle(b) {
    const d = parse(b.date);
    return [`${DOW[d.getDay()]}, ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`, (b.location || '').replace(/ · Jersey: .*$/, ''), svcText(b),
      (b.players || []).map(p => p.name).filter(Boolean).join(' · ')].filter(Boolean).join('  |  ');
  }
  function newGallery(b) {
    const d = parse(b.date);
    return { slug: `${slugify(b.client_name || b.team)}-${MONTHS[d.getMonth()].slice(0, 3).toLowerCase()}${d.getDate()}-${rand(6)}`,
      booking_id: b.id, title: b.client_name || b.team || 'Your photos', subtitle: galSubtitle(b),
      price: amountOf(b) || null, download_url: '', photos: [] };
  }
  function renderGal() {
    const g = G.g, ph = g ? g.photos : [];
    $('#galCount').textContent = ph.length ? `${ph.length} photo${ph.length > 1 ? 's' : ''}` : '';
    $('#galThumbs').innerHTML = ph.map((p, i) => `<div class="thumb${p.blur ? ' lk' : ''}"><img src="${esc(store.photoUrl(p.path))}" alt="" loading="lazy"><button type="button" class="x" data-rm="${i}" aria-label="Remove photo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></div>`).join('');
    const ready = !!(g && g.id);
    $('#galCopy').disabled = !ready || !ph.length;
    $('#galOpen').hidden = !ready || !ph.length;
    if (ready) $('#galOpen').href = galUrl(g);
    $('#galDelete').hidden = !ready;
    if (g && g.paid_at && !ph.length) { $('#galMsg').classList.remove('ok'); $('#galMsg').textContent = 'Paid. Previews were removed 30 days after payment to save space.'; }
  }
  async function openGallery(b) {
    G.b = b; G.g = null; $('#galMsg').textContent = ''; $('#galMsg').classList.remove('ok');
    closeSheet();
    $('#scrim').hidden = false; $('#galSheet').hidden = false; S.galOpen = true;
    $('#galTitle').textContent = b.client_name || 'Gallery';
    try { G.g = await store.galleryForBooking(b.id); } catch (e) { $('#galMsg').textContent = 'Gallery storage is not set up yet.'; }
    if (!G.g) G.g = newGallery(b);
    $('#galPrice').value = G.g.price != null ? G.g.price : '';
    $('#galLink').value = G.g.download_url || '';
    renderGal();
  }
  function closeGallery() { if (G.busy) return; $('#galSheet').hidden = true; $('#scrim').hidden = true; S.galOpen = false; }
  async function saveGal() {
    const saved = await store.saveGallery(G.g);
    G.g = Object.assign(G.g, saved); renderGal();
  }
  // Your logo (white wordmark) as the watermark; falls back to text if it can't load.
  let logoP = null;
  const logoImg = () => logoP || (logoP = new Promise(res => {
    const im = new Image();
    im.onload = () => res({ img: im, ratio: (im.naturalHeight || 45.77) / (im.naturalWidth || 400) });
    im.onerror = () => res(null);
    im.src = '../images/logo/premierstudio-logo.svg';
  }));
  // Shrink a full-size photo to a watermarked web copy, right in the browser.
  const CLEAR = 6; // parents see this many photos sharp; the rest are uploaded blurred
  async function shrink(file, blur) {
    const MAX = blur ? 640 : 1000;
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); }); }
    const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, k = Math.min(1, MAX / Math.max(w0, h0));
    const w = Math.round(w0 * k), h = Math.round(h0 * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    if (blur) {
      // Shrink to a few pixels and scale back up, so no detail survives in the file itself.
      const t = document.createElement('canvas'); t.width = 24; t.height = Math.max(1, Math.round(24 * h / w));
      t.getContext('2d').drawImage(src, 0, 0, t.width, t.height);
      x.filter = 'blur(' + Math.round(w * 0.02) + 'px)'; x.drawImage(t, -w * 0.05, -h * 0.05, w * 1.1, h * 1.1); x.filter = 'none';
      if (src.close) src.close();
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.7));
      return { blob, w, h };
    }
    x.drawImage(src, 0, 0, w, h);
    const logo = await logoImg();
    x.shadowColor = 'rgba(0,0,0,0.3)'; x.shadowBlur = Math.round(w * 0.006);
    if (logo) {
      const lw = Math.round(w * 0.5), lh = Math.round(lw * logo.ratio);
      x.globalAlpha = 0.5; x.drawImage(logo.img, (w - lw) / 2, (h - lh) / 2, lw, lh); x.globalAlpha = 1;
    } else {
      const fs = Math.round(Math.min(w, h) * 0.06);
      x.font = `600 ${fs}px "Plus Jakarta Sans", system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = 'rgba(255,255,255,0.45)'; x.fillText('PREMIER STUDIO', w / 2, h / 2);
    }
    if (src.close) src.close();
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return { blob, w, h };
  }
  async function addPhotos(files) {
    files = [...files].filter(f => /^image\//.test(f.type));
    if (!files.length || G.busy) return;
    G.busy = true; const pr = $('#galProgress'); pr.hidden = false; $('#galMsg').textContent = '';
    try {
      if (!G.g.id) await saveGal();
      let n = G.g.photos.reduce((m, p) => Math.max(m, parseInt((p.path.split('/').pop() || '0'), 10) || 0), 0);
      for (let i = 0; i < files.length; i++) {
        pr.textContent = `Preparing ${i + 1} of ${files.length}…`;
        const blur = G.g.photos.filter(p => !p.blur).length >= CLEAR;
        const { blob, w, h } = await shrink(files[i], blur);
        const path = `${G.g.slug}/${String(++n).padStart(3, '0')}.jpg`;
        await store.uploadPhoto(path, blob);
        G.g.photos.push(blur ? { path, w, h, blur: true } : { path, w, h });
        renderGal();
      }
      await saveGal();
      pr.textContent = `${files.length} photo${files.length > 1 ? 's' : ''} added`;
      setTimeout(() => { pr.hidden = true; }, 2500);
    } catch (e) { pr.hidden = true; $('#galMsg').textContent = e.message; try { await saveGal(); } catch (x) { /* keep message */ } }
    G.busy = false;
  }
  const drop = $('#galDrop');
  $('#galFiles').addEventListener('change', e => { addPhotos(e.target.files); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addPhotos(e.dataTransfer.files));
  $('#galSheet').addEventListener('dragover', e => e.preventDefault());
  $('#galSheet').addEventListener('drop', e => { e.preventDefault(); if (!drop.contains(e.target)) addPhotos(e.dataTransfer.files); });
  $('#galThumbs').addEventListener('click', async e => {
    const b = e.target.closest('[data-rm]'); if (!b || G.busy) return;
    const p = G.g.photos[+b.dataset.rm]; if (!p) return;
    try { await store.removePhotos([p.path]); G.g.photos.splice(+b.dataset.rm, 1); await saveGal(); }
    catch (err) { $('#galMsg').textContent = err.message; }
  });
  const galField = async () => {
    const link = $('#galLink').value.trim(), price = $('#galPrice').value;
    if (link && !/^https:\/\//.test(link)) { $('#galMsg').textContent = 'The Dropbox link should start with https://'; return; }
    $('#galMsg').textContent = '';
    G.g.download_url = link || null; G.g.price = price === '' ? null : Number(price);
    if (G.g.id) { try { await saveGal(); } catch (err) { $('#galMsg').textContent = err.message; } }
  };
  $('#galLink').addEventListener('change', galField);
  $('#galPrice').addEventListener('change', galField);
  $('#galCopy').addEventListener('click', async () => {
    await galField();
    const url = galUrl(G.g), m = $('#galMsg');
    try { await navigator.clipboard.writeText(url); m.textContent = !G.g.download_url ? 'Link copied. Add your Dropbox link so they can pay.' : !(G.g.price > 0) ? 'Link copied. Add a price so they can pay.' : 'Link copied. Send it to your client.'; }
    catch (e) { m.textContent = url; }
    m.classList.add('ok');
  });
  $('#galDelete').addEventListener('click', async () => {
    if (!G.g.id || !(await ask('Delete this gallery and its photos? Your originals are not touched.', 'Delete'))) return;
    try { await store.deleteGallery(G.g); toast('Gallery deleted'); G.g = newGallery(G.b); $('#galLink').value = ''; renderGal(); }
    catch (err) { $('#galMsg').textContent = err.message; }
  });
  $('#galClose').addEventListener('click', closeGallery);
  $('#scrim').addEventListener('click', () => { if (S.galOpen) closeGallery(); });
  $('#galBtn').addEventListener('click', () => { if (S.editing && S.editing.id) openGallery(S.editing); });
  function setMore(open) { $('#more').hidden = !open; $('#moreToggle').setAttribute('aria-expanded', open); }
  $('#moreToggle').addEventListener('click', () => setMore($('#more').hidden));

  function syncQty() {
    const def = svcById(F.service.value);
    $('#qtyRow').hidden = !(def && def.unit === 'player');
    $('#qtyVal').textContent = S.qty;
    if (!S.amountTouched && def && def.price) F.amount.value = def.price * (def.unit === 'player' ? S.qty : 1);
    sizeAmt();
  }
  F.service.addEventListener('change', () => { const d = svcById(F.service.value); if (d && d.min) S.qty = Math.max(S.qty, d.min); syncQty(); });
  $('#qtyRow').addEventListener('click', e => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    const d = svcById(F.service.value) || {};
    S.qty = Math.max(d.min || 1, Math.min(d.max || 60, S.qty + Number(b.dataset.q))); syncQty();
  });
  const sizeAmt = () => { F.amount.style.width = (Math.max(1, String(F.amount.value).length) + 0.6) + 'ch'; };
  F.amount.addEventListener('input', () => { S.amountTouched = F.amount.value !== ''; sizeAmt(); });
  new MutationObserver(sizeAmt).observe($('#sheet') || document.body, { attributes: true, attributeFilter: ['hidden'] });

  function syncPositions() {
    const all = cfg.positions || {};
    const list = all[F.sport.value] || [...new Set(Object.values(all).flat())];
    let dl = $('#posList');
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'posList'; document.body.appendChild(dl); }
    dl.innerHTML = list.map(x => `<option value="${esc(x)}">`).join('');
  }
  F.sport.addEventListener('change', syncPositions);

  function addPlayerRow(p) {
    p = p || {};
    const row = document.createElement('div'); row.className = 'player';
    row.innerHTML = `<input class="pn" placeholder="Player name" value="${esc(p.name || '')}">
      <input class="ppos" placeholder="Position" list="posList" autocomplete="off" value="${esc(p.position || '')}">
      <input class="pa" type="number" min="0" step="1" inputmode="decimal" placeholder="$0" value="${p.amount != null ? esc(p.amount) : ''}">
      <button type="button" class="pp ${p.paid ? 'y' : ''}">${p.paid ? 'Paid' : 'Owes'}</button>
      <button type="button" class="x" aria-label="Remove player">×</button>`;
    $('#players').appendChild(row); return row;
  }
  $('#addPlayer').addEventListener('click', () => {
    const d = svcById(F.service.value);
    addPlayerRow(d && d.unit === 'player' ? { amount: d.price } : {}).querySelector('.pn').focus(); syncTotal();
  });
  $('#players').addEventListener('click', e => {
    if (e.target.closest('.x')) { e.target.closest('.player').remove(); syncTotal(); }
    const pp = e.target.closest('.pp');
    if (pp) { pp.classList.toggle('y'); pp.textContent = pp.classList.contains('y') ? 'Paid' : 'Owes'; syncPaid(); }
  });
  $('#players').addEventListener('input', e => { if (e.target.classList.contains('pa')) syncTotal(); });
  function readPlayers() {
    return $$('#players .player').map(r => {
      const a = r.querySelector('.pa').value;
      const pos = r.querySelector('.ppos').value.trim();
      const p = { name: r.querySelector('.pn').value.trim(), amount: a === '' ? null : Number(a), paid: r.querySelector('.pp').classList.contains('y') };
      if (pos) p.position = pos;
      return p;
    }).filter(p => p.name || p.amount);
  }
  function syncTotal() {
    const ps = readPlayers();
    if (ps.some(p => p.amount != null)) { F.amount.value = ps.reduce((t, p) => t + (p.amount || 0), 0); S.amountTouched = true; sizeAmt(); }
    syncPaid();
  }
  function syncPaid() { const ps = readPlayers().filter(p => p.amount); if (ps.length) F.paid.checked = ps.every(p => p.paid); }
  F.paid.addEventListener('change', () => {
    $$('#players .pp').forEach(pp => { pp.classList.toggle('y', F.paid.checked); pp.textContent = F.paid.checked ? 'Paid' : 'Owes'; });
  });

  function collect() {
    const row = S.editing ? Object.assign({}, S.editing) : { source: 'studio' };
    TEXT.forEach(k => { row[k] = F[k].value.trim(); });
    row.sport = F.sport.value; row.status = F.status.value;
    const rest = (row.services || []).slice(1);
    row.services = F.service.value ? [{ id: F.service.value, qty: S.qty }].concat(rest) : rest;
    row.players = readPlayers();
    row.amount = F.amount.value === '' ? null : Number(F.amount.value);
    row.paid = F.paid.checked;
    return row;
  }
  F.addEventListener('submit', async e => {
    e.preventDefault();
    const row = collect();
    if (!row.client_name) { F.client_name.focus(); return toast('Add a client name', true); }
    if (!row.date) return toast('Pick a date', true);
    if (row.status !== 'cancelled') {
      const need = [];
      if (!row.start_time) need.push([F.start_time, 'start time']);
      if (!row.sport) need.push([F.sport, 'sport']);
      if (!row.location) need.push([F.location, 'field']);
      if (!row.client_phone && !row.client_email) need.push([F.client_phone, 'phone or email']);
      $$('#bookingForm .missing').forEach(x => x.classList.remove('missing'));
      if (need.length) {
        need.forEach(([el]) => { (el === F.client_phone ? F.client_phone.closest('.group').previousElementSibling : el.closest('.row')).classList.add('missing'); });
        need[0][0].focus();
        return toast('Add the ' + need.map(n => n[1]).join(', ').replace(/, ([^,]*)$/, ' and $1'), true);
      }
    }
    const btn = $('#saveBtn'); btn.disabled = true;
    try { await store.saveBooking(row); toast(S.editing ? 'Saved' : 'Booking added'); closeSheet(); await reload(); }
    catch (err) { toast(err.message, true); }
    btn.disabled = false;
  });
  $('#approveBtn').addEventListener('click', () => approve(collect(), true));
  $('#declineBtn').addEventListener('click', () => decline(collect(), true));
  $('#deleteBtn').addEventListener('click', async () => {
    if (!S.editing || !(await ask('Delete this booking?', 'Delete'))) return;
    try { await store.deleteBooking(S.editing.id); toast('Deleted'); closeSheet(); reload(); } catch (e) { toast(e.message, true); }
  });
  $('#blockBtn').addEventListener('click', () => { const d = F.date.value; closeSheet(); if (d) toggleBlock(d, !blockedMap()[d]); });
  $('#newBtn').addEventListener('click', () => {
    const c = S.cursor, t = new Date();
    const other = S.view === 'calendar' && S.cal === 'month' && (c.getMonth() !== t.getMonth() || c.getFullYear() !== t.getFullYear());
    openBooking(null, other ? iso(new Date(c.getFullYear(), c.getMonth(), 1)) : todayISO());
  });

  /* ── Earnings ────────────────────────────────────────────── */
  function range(p, c) {
    if (p === 'week') { const a = startOfWeek(c); return [a, addDays(a, 6)]; }
    if (p === 'month') return [new Date(c.getFullYear(), c.getMonth(), 1), new Date(c.getFullYear(), c.getMonth() + 1, 0)];
    return [new Date(c.getFullYear(), 0, 1), new Date(c.getFullYear(), 11, 31)];
  }
  const step = (p, c, n) => p === 'week' ? addDays(c, 7 * n) : p === 'month' ? new Date(c.getFullYear(), c.getMonth() + n, 1) : new Date(c.getFullYear() + n, 0, 1);
  const inRange = (a, z) => { const A = iso(a), Z = iso(z); return S.bookings.filter(b => COUNTS.includes(b.status) && b.date >= A && b.date <= Z); };
  function renderEarnings() {
    const p = S.ePeriod, c = S.eCursor, [a, z] = range(p, c);
    $('#eTitle').innerHTML = p === 'year' ? `${c.getFullYear()}` : p === 'month' ? `${MONTHS[c.getMonth()]} <span>${c.getFullYear()}</span>`
      : `${MONTHS[a.getMonth()].slice(0, 3)} ${a.getDate()} <span>– ${a.getMonth() === z.getMonth() ? '' : MONTHS[z.getMonth()].slice(0, 3) + ' '}${z.getDate()}</span>`;
    const list = inRange(a, z).sort((x, y) => x.date.localeCompare(y.date));
    const earned = list.reduce((s, b) => s + amountOf(b), 0), paid = list.reduce((s, b) => s + collectedOf(b), 0);
    const [pa, pz] = range(p, step(p, c, -1)), prev = inRange(pa, pz).reduce((s, b) => s + amountOf(b), 0);
    const word = { week: 'last week', month: 'last month', year: 'last year' }[p];
    const diff = prev ? `${earned >= prev ? '+' : '−'}${money(Math.abs(earned - prev))} vs ${word}` : '';

    let buckets = [];
    if (p === 'year') buckets = MONTHS.map((m, i) => ({ l: m.slice(0, 3), a: iso(new Date(c.getFullYear(), i, 1)), z: iso(new Date(c.getFullYear(), i + 1, 0)) }));
    else for (let d = new Date(a); d <= z; d = addDays(d, 1)) {
      const k = iso(d); buckets.push({ l: p === 'week' ? DOW[d.getDay()] : (d.getDate() === 1 || d.getDate() % (phone() ? 10 : 5) === 0 ? d.getDate() : ''), a: k, z: k });
    }
    const t = todayISO();
    buckets.forEach(bk => { const it = list.filter(b => b.date >= bk.a && b.date <= bk.z); bk.v = it.reduce((s, b) => s + amountOf(b), 0); bk.c = it.reduce((s, b) => s + collectedOf(b), 0); bk.cur = t >= bk.a && t <= bk.z; });
    const max = Math.max(1, ...buckets.map(b => b.v));

    $('#earningsBody').innerHTML = `<div class="inner">
      <div class="totals">
        <div class="total main"><div class="k">Earned</div><div class="v num">${money(earned)}</div>${diff ? `<div class="d">${diff}</div>` : ''}</div>
        <div class="total"><div class="k">Paid</div><div class="v num">${money(paid)}</div></div>
        <div class="total"><div class="k">Owed</div><div class="v num" style="${earned - paid > 0 ? 'color:var(--red)' : ''}">${money(earned - paid)}</div></div>
        <div class="total"><div class="k">Sessions</div><div class="v num">${list.length}</div></div>
      </div>
      <div class="key"><span><i style="background:var(--text)"></i>Paid</span><span><i style="background:#2a2a2a"></i>Owed</span></div>
      <div class="chart">${buckets.map(bk => `<div class="col-bar${bk.cur ? ' cur' : ''}" title="${esc(String(bk.l || bk.a))}: ${money(bk.v)}"><div class="f" style="height:${bk.v / max * 100}%"><div class="p" style="height:${bk.v ? bk.c / bk.v * 100 : 0}%"></div></div></div>`).join('')}</div>
      <div class="axis">${buckets.map(bk => `<span>${bk.l}</span>`).join('')}</div>
      ${list.length ? list.map(b => { const amt = amountOf(b), full = amt && collectedOf(b) >= amt;
        return `<div class="e-row" data-id="${b.id}"><span class="d"><span class="hide">${DOW[parse(b.date).getDay()]}, </span>${MONTHS[parse(b.date).getMonth()].slice(0, 3)} ${parse(b.date).getDate()}</span><div><div>${esc(label(b))}</div><div class="s hide">${esc(svcText(b))}</div></div><span class="num">${money(amt)}</span><button class="paid-btn ${full ? 'y' : 'n'}" data-pay="${b.id}" title="Click to change">${full ? 'Paid' : 'Owed'}</button></div>`; }).join('')
        : '<div class="empty"><b>Nothing earned yet</b>Add an amount to a booking and it shows up here.</div>'}
      ${list.length ? '<button class="text-btn export" id="csvBtn">Export as spreadsheet (CSV)</button>' : ''}
    </div>`;
  }
  $('#earningsBody').addEventListener('click', async e => {
    if (e.target.id === 'csvBtn') return exportCSV();
    const pay = e.target.closest('[data-pay]');
    if (pay) {
      const b = S.bookings.find(x => x.id === pay.dataset.pay), full = collectedOf(b) >= amountOf(b);
      try { await store.saveBooking(Object.assign({}, b, { paid: !full, players: (b.players || []).map(p => Object.assign({}, p, { paid: !full })) })); toast(full ? 'Marked as owed' : 'Marked as paid'); reload(); }
      catch (err) { toast(err.message, true); }
      return;
    }
    const r = e.target.closest('[data-id]'); if (r) openBooking(S.bookings.find(x => x.id === r.dataset.id));
  });
  $$('#eSeg button').forEach(b => b.addEventListener('click', () => { S.ePeriod = b.dataset.p; $$('#eSeg button').forEach(x => x.classList.toggle('on', x === b)); renderEarnings(); }));
  $('#ePrev').addEventListener('click', () => { S.eCursor = step(S.ePeriod, S.eCursor, -1); renderEarnings(); });
  $('#eNext').addEventListener('click', () => { S.eCursor = step(S.ePeriod, S.eCursor, 1); renderEarnings(); });
  $('#eToday').addEventListener('click', () => { S.eCursor = new Date(); renderEarnings(); });
  function exportCSV() {
    const [a, z] = range(S.ePeriod, S.eCursor);
    const rows = [['Date', 'Start', 'Session', 'Client', 'Email', 'Phone', 'Sport', 'Team', 'Service', 'Players', 'Status', 'Amount', 'Paid', 'Owed']];
    inRange(a, z).sort((x, y) => x.date.localeCompare(y.date)).forEach(b => rows.push([
      b.date, b.start_time || '', label(b), b.client_name, b.client_email || '', b.client_phone || '', b.sport || '', b.team || '', svcText(b),
      (b.players || []).map(p => p.name + (p.position ? ` – ${p.position}` : '') + (p.amount != null ? ` ($${p.amount})` : '')).join('; '), b.status, amountOf(b), collectedOf(b), amountOf(b) - collectedOf(b)]));
    const csv = rows.map(r => r.map(v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `premierstudio-earnings-${iso(a)}-to-${iso(z)}.csv`; link.click();
  }

  // Every booking ever saved, as a spreadsheet that opens in Excel or Numbers.
  async function downloadBackup() {
    let list = S.bookings, blocked = S.blocked;
    try { [list, blocked] = await Promise.all([store.listBookings(), store.listBlocked()]); } catch (e) { /* use what is on screen */ }
    if (!list.length) return toast('No bookings to back up yet');
    const cols = ['date', 'start_time', 'end_time', 'status', 'source', 'title', 'client_name', 'client_email', 'client_phone', 'sport', 'team', 'location',
      'services', 'players', 'amount', 'paid', 'notes', 'client_message', 'created_at', 'updated_at', 'id'];
    const show = (k, b) => k === 'services' ? svcText(b)
      : k === 'players' ? (b.players || []).map(p => [p.name, p.position, p.amount != null && p.amount !== '' ? '$' + p.amount : '', p.paid ? 'paid' : ''].filter(Boolean).join(' ')).join('; ')
      : b[k] == null ? '' : b[k];
    const rows = [cols.map(c => c.replace(/_/g, ' '))].concat(list.slice().sort((x, y) => x.date.localeCompare(y.date)).map(b => cols.map(k => show(k, b))));
    rows.push([], ['Time off'], ...(blocked || []).map(x => [x.date, x.reason || '']));
    const csv = rows.map(r => r.map(v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    link.download = `premierstudio-bookings-backup-${todayISO()}.csv`; link.click();
    toast(`Saved ${list.length} bookings`);
  }

  /* ── Keyboard ────────────────────────────────────────────── */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && S.galOpen) { closeGallery(); return; }
    if (e.key === 'Escape') { if (!$('#sheet').hidden) closeSheet(); $('#menu').hidden = true; return; }
    if ($('#app').hidden || !$('#sheet').hidden || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); $('#newBtn').click(); }
    if (k === 'f') toggleFS();
    if (S.view === 'calendar') {
      if (k === 't') $('#todayBtn').click();
      if (k === 'arrowleft') shift(-1);
      if (k === 'arrowright') shift(1);
      if (k === 'm') setCal('month'); if (k === 'w') setCal('week'); if (k === 'l') setCal('list');
    }
    if (S.view === 'earnings') { if (k === 'arrowleft') $('#ePrev').click(); if (k === 'arrowright') $('#eNext').click(); }
  });

  // Keep the studio page on this device so it opens with no signal.
  if ('serviceWorker' in navigator && store.mode === 'live') navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline mode', e));

  if (window.PSFL.placeSuggest) PSFL.placeSuggest($('#bookingForm').location);
  boot();
})();
