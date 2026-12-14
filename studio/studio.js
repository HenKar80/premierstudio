/* Premier Studio FL — private studio calendar */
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
  const longDate = s => parse(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const shortDate = s => parse(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const svcById = id => cfg.services.find(s => s.id === id);
  const COLORS = ['#8fb3e8', '#7fc79b', '#c9a0e8', '#e8a98f', '#e8d38f'];
  const shooterColor = name => { const i = cfg.photographers.indexOf(name); return i < 0 ? 'transparent' : COLORS[i % COLORS.length]; };
  const COUNTS = ['confirmed', 'completed'];

  function amountOf(b) {
    if (b.amount != null && b.amount !== '') return Number(b.amount) || 0;
    return (b.players || []).reduce((t, p) => t + (Number(p.amount) || 0), 0);
  }
  function collectedOf(b) {
    if (b.paid) return amountOf(b);
    return (b.players || []).reduce((t, p) => t + (p.paid ? Number(p.amount) || 0 : 0), 0);
  }
  function estimate(services) {
    return (services || []).reduce((t, s) => {
      const def = svcById(s.id); return t + (def ? def.price * (Number(s.qty) || 1) : 0);
    }, 0);
  }
  const svcLabel = s => { const d = svcById(s.id); const n = d ? d.name : s.id; return (Number(s.qty) > 1 ? s.qty + ' × ' : '') + n; };
  const label = b => b.title || b.team || b.client_name || 'Booking';

  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2800);
  }

  /* ── State ───────────────────────────────────────────────── */
  const S = {
    bookings: [], blocked: [], view: 'calendar', cal: localStorage.getItem('psfl_cal') || 'month',
    cursor: new Date(), who: '', q: '', ePeriod: 'month', eCursor: new Date(), eWho: '', editing: null, status: 'confirmed'
  };
  const blockedMap = () => Object.fromEntries(S.blocked.map(b => [b.date, b]));

  function visible() {
    const q = S.q.trim().toLowerCase();
    return S.bookings.filter(b => {
      if (b.status === 'declined') return false;
      if (S.who && b.photographer !== S.who) return false;
      if (!q) return true;
      const hay = [b.client_name, b.client_email, b.team, b.title, b.location, b.sport, b.notes, ...(b.players || []).map(p => p.name)].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  function byDate(list) {
    const m = {}; list.forEach(b => { (m[b.date] = m[b.date] || []).push(b); });
    Object.values(m).forEach(a => a.sort((x, y) => (x.start_time || '99').localeCompare(y.start_time || '99')));
    return m;
  }

  /* ── Auth ────────────────────────────────────────────────── */
  async function boot() {
    if (store.mode === 'demo') { $('#demoBanner').hidden = false; return enterApp({ email: 'Demo mode' }); }
    store.onAuthEvent(evt => {
      if (evt === 'PASSWORD_RECOVERY') { showLogin(); $('#loginForm').hidden = true; $('#newPwForm').hidden = false; }
    });
    const user = await store.getUser().catch(() => null);
    if (user && !location.hash.includes('type=recovery')) return checkStaff(user);
    showLogin();
  }
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; }
  async function checkStaff(user) {
    try {
      if (await store.isStaff()) return enterApp(user);
      await store.signOut(); showLogin();
      $('#loginMsg').textContent = "This account isn't on the studio team. Ask Henrik to add it.";
    } catch (e) { showLogin(); $('#loginMsg').textContent = e.message; }
  }
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, btn = $('button[type=submit]', f), msg = $('#loginMsg');
    btn.disabled = true; msg.textContent = ''; msg.className = 'form-msg';
    try { const u = await store.signIn(f.email.value.trim(), f.password.value); await checkStaff(u); }
    catch (err) { msg.textContent = /invalid/i.test(err.message) ? 'Wrong email or password.' : err.message; }
    btn.disabled = false;
  });
  $('#forgotBtn').addEventListener('click', async () => {
    const email = $('#loginForm').email.value.trim(), msg = $('#loginMsg');
    if (!email) { msg.className = 'form-msg'; msg.textContent = 'Type your email above first.'; return; }
    try { await store.sendReset(email); msg.className = 'form-msg ok'; msg.textContent = 'Check your email for a reset link.'; }
    catch (err) { msg.className = 'form-msg'; msg.textContent = err.message; }
  });
  $('#newPwForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await store.updatePassword(e.target.password.value);
      history.replaceState(null, '', location.pathname);
      const u = await store.getUser(); $('#newPwForm').hidden = true; $('#loginForm').hidden = false; checkStaff(u);
    } catch (err) { $('#newPwMsg').textContent = err.message; }
  });
  $('#signOutBtn').addEventListener('click', async () => { await store.signOut(); location.reload(); });

  async function enterApp(user) {
    $('#login').hidden = true; $('#app').hidden = false;
    $('#whoAmI').textContent = user.email || '';
    const opts = '<option value="">Everyone</option>' + cfg.photographers.map(p => `<option>${esc(p)}</option>`).join('');
    $('#whoFilter').innerHTML = opts; $('#eWho').innerHTML = opts;
    $('#bookingForm').sport.innerHTML = '<option value=""></option>' + cfg.sports.map(s => `<option>${esc(s)}</option>`).join('');
    $('#bookingForm').photographer.innerHTML = '<option value="">—</option>' + cfg.photographers.map(p => `<option>${esc(p)}</option>`).join('');
    $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.cal === S.cal));
    await reload();
    store.subscribe(debounce(reload, 300));
    const v = (location.hash.match(/view=(\w+)/) || [])[1];
    if (v) setView(v);
  }
  function debounce(fn, ms) { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

  async function reload() {
    try {
      const [b, x] = await Promise.all([store.listBookings(), store.listBlocked()]);
      S.bookings = b || []; S.blocked = x || [];
      renderAll();
    } catch (e) { toast('Could not load bookings: ' + e.message, true); }
  }
  function renderAll() {
    renderSidebar();
    if (S.view === 'calendar') renderCalendar();
    if (S.view === 'requests') renderRequests();
    if (S.view === 'earnings') renderEarnings();
    if (S.view === 'clients') renderClients();
  }

  /* ── Sidebar ─────────────────────────────────────────────── */
  function renderSidebar() {
    const now = new Date(), t = todayISO();
    const mKey = t.slice(0, 7);
    const counted = S.bookings.filter(b => COUNTS.includes(b.status));
    const month = counted.filter(b => b.date.slice(0, 7) === mKey);
    const in7 = iso(addDays(now, 7));
    const upcoming = S.bookings.filter(b => b.status === 'confirmed' && b.date >= t && b.date <= in7);
    const unpaid = counted.filter(b => b.date <= t).reduce((s, b) => s + Math.max(0, amountOf(b) - collectedOf(b)), 0);
    const pending = S.bookings.filter(b => b.status === 'pending').length;
    $('#reqBadge').hidden = !pending; $('#reqBadge').textContent = pending;
    $('#sideStats').innerHTML = `
      <div class="stat-card"><div class="k">${MONTHS[now.getMonth()]} earnings</div><div class="v">${money(month.reduce((s, b) => s + amountOf(b), 0))}</div><div class="s">${month.length} session${month.length === 1 ? '' : 's'}</div></div>
      <div class="stat-card"><div class="k">Next 7 days</div><div class="v">${upcoming.length}</div><div class="s">${upcoming[0] ? 'Next: ' + esc(shortDate(upcoming[0].date)) + (upcoming[0].start_time ? ' · ' + time12(upcoming[0].start_time) : '') : 'Nothing booked'}</div></div>
      <div class="stat-card"><div class="k">Unpaid</div><div class="v" style="color:${unpaid ? 'var(--red)' : 'inherit'}">${money(unpaid)}</div><div class="s">From past sessions</div></div>`;
  }

  /* ── Views ───────────────────────────────────────────────── */
  function setView(v) {
    S.view = v;
    $$('.side-link').forEach(b => b.classList.toggle('active', b.dataset.view === v));
    $$('.view').forEach(el => { el.hidden = el.id !== 'view-' + v; });
    $('#sidebar').classList.remove('open');
    history.replaceState(null, '', v === 'calendar' ? location.pathname : '#view=' + v);
    renderAll();
  }
  $$('.side-link').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  $$('#menuBtn,[data-menu]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); $('#sidebar').classList.toggle('open'); }));
  document.addEventListener('click', e => { if (!e.target.closest('#sidebar')) $('#sidebar').classList.remove('open'); });

  /* ── Calendar ────────────────────────────────────────────── */
  function renderCalendar() {
    const c = S.cursor;
    if (S.cal === 'month') $('#calTitle').innerHTML = `${MONTHS[c.getMonth()]} <span>${c.getFullYear()}</span>`;
    else if (S.cal === 'week') {
      const a = startOfWeek(c), z = addDays(a, 6);
      $('#calTitle').innerHTML = a.getMonth() === z.getMonth()
        ? `${MONTHS[a.getMonth()]} ${a.getDate()}–${z.getDate()} <span>${z.getFullYear()}</span>`
        : `${MONTHS[a.getMonth()].slice(0, 3)} ${a.getDate()} – ${MONTHS[z.getMonth()].slice(0, 3)} ${z.getDate()} <span>${z.getFullYear()}</span>`;
    } else $('#calTitle').innerHTML = S.q ? `Results <span>for “${esc(S.q)}”</span>` : `Upcoming <span>sessions</span>`;
    const body = $('#calBody');
    if (S.cal === 'month') body.innerHTML = monthHTML();
    if (S.cal === 'week') { body.innerHTML = weekHTML(); scrollWeek(); }
    if (S.cal === 'list') body.innerHTML = listHTML();
  }

  function chipHTML(b) {
    const who = b.photographer ? `<i class="pdot" style="background:${shooterColor(b.photographer)}"></i>` : '';
    return `<div class="chip st-${b.status}" data-id="${b.id}" title="${esc(label(b))}">${who}${b.start_time ? `<b>${time12(b.start_time)}</b>` : ''}<span>${esc(label(b))}</span></div>`;
  }

  function monthHTML() {
    const c = S.cursor, first = new Date(c.getFullYear(), c.getMonth(), 1);
    const start = startOfWeek(first), t = todayISO(), map = byDate(visible()), blk = blockedMap();
    const last = new Date(c.getFullYear(), c.getMonth() + 1, 0);
    const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
    const rowH = $('#calBody').clientHeight - 32;
    const maxChips = Math.max(1, Math.floor((rowH / weeks - 34) / 22));
    let html = `<div class="month"><div class="dow">${DOW.map(d => `<div>${d}</div>`).join('')}</div><div class="weeks" style="grid-template-rows:repeat(${weeks},1fr)">`;
    for (let i = 0; i < weeks * 7; i++) {
      const d = addDays(start, i), k = iso(d), items = map[k] || [];
      const cls = ['day', d.getMonth() !== c.getMonth() ? 'out' : '', k === t ? 'today' : '', k < t ? 'past' : '', blk[k] ? 'blocked' : ''].join(' ');
      const earned = items.filter(b => COUNTS.includes(b.status)).reduce((s, b) => s + amountOf(b), 0);
      const show = items.length > maxChips ? maxChips - 1 : items.length;
      html += `<div class="${cls}" data-date="${k}">
        <div class="day-head"><span class="dnum">${d.getDate()}</span>${earned ? `<span class="day-money">${money(earned)}</span>` : ''}</div>
        ${blk[k] ? `<div class="block-tag">⊘ ${esc(blk[k].reason || 'Blocked')}</div>` : ''}
        ${items.slice(0, show).map(chipHTML).join('')}
        ${items.length > show ? `<div class="more">+${items.length - show} more</div>` : ''}
      </div>`;
    }
    return html + '</div></div>';
  }

  const H0 = 6, H1 = 23, HH = 56;
  function weekHTML() {
    const a = startOfWeek(S.cursor), t = todayISO(), map = byDate(visible()), blk = blockedMap();
    const days = [...Array(7)].map((_, i) => addDays(a, i));
    let head = '<div></div>', all = '<div>All day</div>', cols = '';
    days.forEach(d => {
      const k = iso(d), items = map[k] || [];
      head += `<div class="${k === t ? 'today' : ''} ${blk[k] ? 'blocked' : ''}" data-date="${k}">${DOW[d.getDay()]}<b>${d.getDate()}</b></div>`;
      all += `<div data-date="${k}">${blk[k] ? `<div class="block-tag">⊘ ${esc(blk[k].reason || 'Blocked')}</div>` : ''}${items.filter(b => !b.start_time).map(chipHTML).join('')}</div>`;
      let evs = '';
      items.filter(b => b.start_time).forEach(b => {
        const [h, m] = b.start_time.split(':').map(Number);
        let dur = 60;
        if (b.end_time) { const [eh, em] = b.end_time.split(':').map(Number); dur = Math.max(30, eh * 60 + em - (h * 60 + m)); }
        const top = Math.max(0, (h - H0) * HH + m / 60 * HH), ht = Math.max(26, dur / 60 * HH - 2);
        evs += `<div class="ev st-${b.status}" data-id="${b.id}" style="top:${top}px;height:${ht}px;${b.photographer ? `box-shadow:inset -3px 0 0 ${shooterColor(b.photographer)}` : ''}">
          <b>${esc(label(b))}</b><small>${time12(b.start_time)}${b.end_time ? '–' + time12(b.end_time) : ''}${b.location ? ' · ' + esc(b.location) : ''}</small></div>`;
      });
      let slots = '';
      for (let h = H0; h < H1; h++) slots += `<div class="slot" data-date="${k}" data-hour="${h}"></div>`;
      let now = '';
      if (k === t) { const n = new Date(); if (n.getHours() >= H0 && n.getHours() < H1) now = `<div class="now-line" style="top:${(n.getHours() - H0) * HH + n.getMinutes() / 60 * HH}px"></div>`; }
      cols += `<div class="week-col">${slots}${evs}${now}</div>`;
    });
    let hours = '<div>';
    for (let h = H0; h < H1; h++) hours += `<div class="hour-label">${h === H0 ? '' : time12(String(h).padStart(2, '0') + ':00')}</div>`;
    hours += '</div>';
    return `<div class="week"><div class="week-head">${head}</div><div class="week-allday">${all}</div>
      <div class="week-scroll" id="weekScroll"><div class="week-grid">${hours}${cols}</div></div></div>`;
  }
  function scrollWeek() { const el = $('#weekScroll'); if (el) el.scrollTop = (8 - H0) * HH; }

  function listHTML() {
    const t = todayISO();
    const list = visible().filter(b => S.q ? true : (b.date >= t && b.status !== 'cancelled'));
    if (!list.length) return `<div class="empty"><b>${S.q ? 'No matches' : 'No upcoming sessions'}</b>${S.q ? 'Try another name, team or player.' : 'Press N to add one.'}</div>`;
    const map = byDate(list);
    const keys = Object.keys(map).sort();
    if (S.q) keys.reverse();
    return '<div class="agenda">' + keys.map(k => {
      const d = parse(k);
      return `<div class="agenda-day"><div class="agenda-date">${DOW[d.getDay()]} · ${MONTHS[d.getMonth()].slice(0, 3)}<b>${d.getDate()}</b>${k.slice(0, 4) !== t.slice(0, 4) ? k.slice(0, 4) : ''}</div>
        <div class="agenda-items">${map[k].map(rowCard).join('')}</div></div>`;
    }).join('') + '</div>';
  }
  function rowCard(b) {
    const amt = amountOf(b);
    const pay = b.status === 'pending' ? '<span class="pill pending">Request</span>'
      : amt ? (collectedOf(b) >= amt ? '<span class="pill paid">Paid</span>' : '<span class="pill unpaid">Unpaid</span>') : '';
    const players = (b.players || []).map(p => p.name).filter(Boolean);
    return `<div class="row-card" data-id="${b.id}">
      <div class="t">${b.start_time ? time12(b.start_time) : 'All day'}${b.end_time ? '<br>' + time12(b.end_time) : ''}</div>
      <div><div class="n">${esc(label(b))}${pay}${b.status === 'cancelled' ? '<span class="pill">Cancelled</span>' : ''}</div>
        <div class="m">${[b.client_name !== label(b) ? b.client_name : '', b.location, players.length ? players.length + ' player' + (players.length > 1 ? 's' : '') : '', b.photographer ? '📷 ' + b.photographer : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div class="amt">${amt ? money(amt) : ''}</div></div>`;
  }

  function shift(n) {
    const c = S.cursor;
    if (S.cal === 'month') S.cursor = new Date(c.getFullYear(), c.getMonth() + n, 1);
    else S.cursor = addDays(c, 7 * n);
    renderCalendar();
  }
  $('#prevBtn').addEventListener('click', () => shift(-1));
  $('#nextBtn').addEventListener('click', () => shift(1));
  $('#todayBtn').addEventListener('click', () => { S.cursor = new Date(); renderCalendar(); });
  $$('#viewSeg button').forEach(b => b.addEventListener('click', () => setCal(b.dataset.cal)));
  function setCal(m) {
    S.cal = m; localStorage.setItem('psfl_cal', m);
    $$('#viewSeg button').forEach(x => x.classList.toggle('on', x.dataset.cal === m));
    renderCalendar();
  }
  $('#searchInput').addEventListener('input', debounce(() => {
    S.q = $('#searchInput').value; if (S.q && S.cal !== 'list') setCal('list'); else renderCalendar();
  }, 150));
  $('#whoFilter').addEventListener('change', e => { S.who = e.target.value; renderCalendar(); });
  $('#fsBtn').addEventListener('click', toggleFS);
  function toggleFS() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  }
  window.addEventListener('resize', debounce(() => { if (S.view === 'calendar' && S.cal === 'month') renderCalendar(); }, 120));

  // Calendar clicks
  $('#calBody').addEventListener('click', e => {
    const card = e.target.closest('[data-id]');
    if (card) return openBooking(S.bookings.find(b => b.id === card.dataset.id));
    const more = e.target.closest('.more');
    if (more) { S.cursor = parse(more.closest('[data-date]').dataset.date); return setCal('week'); }
    const slot = e.target.closest('.slot');
    if (slot) return openBooking(null, slot.dataset.date, String(slot.dataset.hour).padStart(2, '0') + ':00');
    const day = e.target.closest('[data-date]');
    if (day) openBooking(null, day.dataset.date);
  });
  $('#calBody').addEventListener('contextmenu', e => {
    const day = e.target.closest('[data-date]'); if (!day || e.target.closest('[data-id]')) return;
    e.preventDefault(); dayMenu(day.dataset.date, e.clientX, e.clientY);
  });
  let lp;
  $('#calBody').addEventListener('touchstart', e => {
    const day = e.target.closest('[data-date]'); if (!day || e.target.closest('[data-id]')) return;
    const t = e.touches[0];
    lp = setTimeout(() => { lp = 'fired'; dayMenu(day.dataset.date, t.clientX, t.clientY); }, 550);
  }, { passive: true });
  $('#calBody').addEventListener('touchend', e => { if (lp === 'fired') e.preventDefault(); clearTimeout(lp); lp = null; });
  $('#calBody').addEventListener('touchmove', () => { clearTimeout(lp); lp = null; }, { passive: true });

  function dayMenu(date, x, y) {
    const m = $('#dayMenu'), blk = blockedMap()[date];
    m.innerHTML = `<div class="ph">${esc(shortDate(date))}</div>
      <button data-a="new">+ New booking</button>
      ${blk ? `<button data-a="unblock">Unblock day</button>`
            : `<div style="padding:0.3rem 0.5rem 0.5rem"><input id="blockReason" placeholder="Reason (optional)" style="width:100%;background:rgba(255,255,255,0.05);border:1px solid var(--line-2);border-radius:6px;padding:0.45rem 0.6rem;color:var(--white);outline:none;font-size:0.8rem"></div>
               <button data-a="block">⊘ Block day for website bookings</button>`}`;
    m.hidden = false;
    m.style.left = Math.min(x, innerWidth - 240) + 'px'; m.style.top = Math.min(y, innerHeight - 170) + 'px';
    m.onclick = async ev => {
      const a = ev.target.dataset.a; if (!a) return;
      m.hidden = true;
      try {
        if (a === 'new') openBooking(null, date);
        if (a === 'block') { await store.blockDay(date, ($('#blockReason') || {}).value || ''); toast('Day blocked'); }
        if (a === 'unblock') { await store.unblockDay(date); toast('Day unblocked'); }
        if (a !== 'new') reload();
      } catch (err) { toast(err.message, true); }
    };
  }
  document.addEventListener('mousedown', e => { if (!e.target.closest('#dayMenu')) $('#dayMenu').hidden = true; });

  /* ── Requests ────────────────────────────────────────────── */
  function renderRequests() {
    const t = todayISO();
    const pending = S.bookings.filter(b => b.status === 'pending').sort((a, b) => a.date.localeCompare(b.date));
    const recent = S.bookings.filter(b => b.source === 'website' && b.status !== 'pending')
      .sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || '')).slice(0, 8);
    const confirmedOn = d => S.bookings.filter(x => x.date === d && x.status === 'confirmed');
    let html = `<div class="section-h">Waiting for you · ${pending.length}</div>`;
    if (!pending.length) html += `<div class="empty"><b>All caught up</b>New requests from your website booking page will show up here.</div>`;
    else html += '<div class="req-grid">' + pending.map(b => {
      const est = estimate(b.services), others = confirmedOn(b.date);
      const players = (b.players || []).map(p => p.name).filter(Boolean);
      return `<div class="req-card" data-id="${b.id}">
        <div class="req-top"><div class="req-date">${esc(parse(b.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}<small>${esc(DOW[parse(b.date).getDay()])}${b.start_time ? ' · ' + time12(b.start_time) : ''}${b.date < t ? ' · past date' : ''}</small></div>
          ${est ? `<div class="req-date" style="text-align:right">${money(est)}<small>Estimate</small></div>` : ''}</div>
        <div><div class="req-name">${esc(b.client_name)}</div>
          <div class="req-meta">${b.client_email ? `<a href="mailto:${esc(b.client_email)}">${esc(b.client_email)}</a>` : ''}${b.client_phone ? ` · <a href="tel:${esc(b.client_phone)}">${esc(b.client_phone)}</a>` : ''}<br>
          ${[b.sport, b.team, b.location].filter(Boolean).map(esc).join(' · ')}</div></div>
        <div class="req-svcs">${(b.services || []).map(s => `<span class="tag">${esc(svcLabel(s))}</span>`).join('')}${players.map(p => `<span class="tag">👤 ${esc(p)}</span>`).join('')}</div>
        ${b.client_message ? `<div class="req-msg">“${esc(b.client_message)}”</div>` : ''}
        ${others.length ? `<div class="conflict">Heads up: ${others.length} other session${others.length > 1 ? 's' : ''} that day (${others.map(o => esc(time12(o.start_time) || 'all day')).join(', ')})</div>` : ''}
        <div class="req-actions"><button class="btn btn-ghost btn-sm" data-act="decline">Decline</button><button class="btn btn-ghost btn-sm" data-act="open">Review</button><button class="btn btn-accent btn-sm" data-act="approve">Approve</button></div>
      </div>`;
    }).join('') + '</div>';
    if (recent.length) html += `<div class="section-h">Recently handled</div><div class="agenda-items">${recent.map(rowCard).join('')}</div>`;
    $('#requestsBody').innerHTML = html;
  }
  $('#requestsBody').addEventListener('click', async e => {
    const card = e.target.closest('[data-id]'); if (!card) return;
    const b = S.bookings.find(x => x.id === card.dataset.id);
    const act = e.target.dataset.act;
    if (act === 'approve') return approve(b);
    if (act === 'decline') return decline(b);
    openBooking(b);
  });
  async function approve(b, fromDrawer) {
    const row = Object.assign({}, b, { status: 'confirmed' });
    if ((row.amount == null || row.amount === '') && estimate(row.services)) row.amount = estimate(row.services);
    try {
      await store.saveBooking(row);
      toast('Approved — added to the calendar');
      if (fromDrawer) closeDrawer();
      await reload();
      if (b.client_email) offerEmail(row);
    } catch (e) { toast(e.message, true); }
  }
  async function decline(b, fromDrawer) {
    if (!(await ask(`Decline the request from ${b.client_name}?`, 'Decline'))) return;
    try { await store.saveBooking(Object.assign({}, b, { status: 'declined' })); toast('Request declined'); if (fromDrawer) closeDrawer(); reload(); }
    catch (e) { toast(e.message, true); }
  }
  function ask(msg, okLabel) {
    return new Promise(resolve => {
      const m = $('#dayMenu');
      m.innerHTML = `<div class="ph">${esc(msg)}</div><button data-ok style="color:var(--red)">${esc(okLabel)}</button><button data-no>Cancel</button>`;
      m.hidden = false; m.style.left = (innerWidth / 2 - 120) + 'px'; m.style.top = (innerHeight / 2 - 60) + 'px';
      m.onclick = ev => {
        if (ev.target.dataset.ok !== undefined) { m.hidden = true; resolve(true); }
        if (ev.target.dataset.no !== undefined) { m.hidden = true; resolve(false); }
      };
    });
  }
  function offerEmail(b) {
    const m = $('#dayMenu');
    m.innerHTML = `<div class="ph">Let ${esc(b.client_name)} know?</div><a class="btn btn-solid btn-sm" style="margin:0.4rem;display:flex" href="${esc(mailto(b))}" target="_blank" rel="noopener">Send confirmation email</a><button data-x>Not now</button>`;
    m.hidden = false; m.style.left = (innerWidth / 2 - 120) + 'px'; m.style.top = (innerHeight / 2 - 60) + 'px';
    m.onclick = ev => { if (ev.target.dataset.x !== undefined || ev.target.tagName === 'A') m.hidden = true; };
  }

  /* ── Email + calendar links ──────────────────────────────── */
  function mailto(b) {
    const first = (b.client_name || '').split(' ')[0] || 'there';
    const when = longDate(b.date) + (b.start_time ? ' at ' + time12(b.start_time) : '');
    const svcs = (b.services || []).map(svcLabel).join(', ');
    let subject, body;
    if (b.status === 'completed') {
      subject = 'Your photos — Premier Studio FL';
      body = `Hi ${first},\n\nThanks again for having us on ${longDate(b.date)}! Your photos are being edited and will be delivered soon.` +
        (amountOf(b) > collectedOf(b) ? `\n\nThe remaining balance is ${money(amountOf(b) - collectedOf(b))}.` : '') + `\n\nPremier Studio FL\npremierstudiofl.com`;
    } else {
      subject = `You're booked — ${shortDate(b.date)} · Premier Studio FL`;
      body = `Hi ${first},\n\nGreat news — your session is confirmed!\n\nWhen: ${when}\n` + (b.location ? `Where: ${b.location}\n` : '') +
        (svcs ? `Service: ${svcs}\n` : '') + (amountOf(b) ? `Total: ${money(amountOf(b))}\n` : '') +
        `\nIf anything changes (game time, field, etc.), just reply to this email.\n\nSee you there!\nPremier Studio FL\npremierstudiofl.com`;
    }
    return `mailto:${encodeURIComponent(b.client_email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  function gcal(b) {
    const d = b.date.replace(/-/g, '');
    let dates;
    if (b.start_time) {
      const st = b.start_time.replace(/:/g, '').slice(0, 4) + '00';
      let en = b.end_time ? b.end_time.replace(/:/g, '').slice(0, 4) + '00' : String(Math.min(23, +b.start_time.slice(0, 2) + 1)).padStart(2, '0') + b.start_time.slice(3, 5) + '00';
      dates = `${d}T${st}/${d}T${en}`;
    } else dates = `${d}/${iso(addDays(parse(b.date), 1)).replace(/-/g, '')}`;
    const details = [b.client_name, b.client_phone, b.client_email, (b.services || []).map(svcLabel).join(', '), (b.players || []).map(p => p.name).join(', '), b.notes].filter(Boolean).join('\n');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('📷 ' + label(b)) +
      '&dates=' + dates + '&details=' + encodeURIComponent(details) + '&location=' + encodeURIComponent(b.location || '');
  }

  /* ── Drawer ──────────────────────────────────────────────── */
  const F = $('#bookingForm');
  function openBooking(b, date, time) {
    S.editing = b || null;
    const isNew = !b;
    b = b || { status: 'confirmed', date: date || todayISO(), start_time: time || '', services: [], players: [], photographer: S.who || '' };
    F.reset();
    ['date', 'start_time', 'end_time', 'title', 'client_name', 'client_email', 'client_phone', 'sport', 'team', 'location', 'photographer', 'notes']
      .forEach(k => { F[k].value = b[k] ? String(b[k]).slice(0, k.endsWith('time') ? 5 : undefined) : ''; });
    if (b.sport && !cfg.sports.includes(b.sport)) F.sport.insertAdjacentHTML('beforeend', `<option>${esc(b.sport)}</option>`), F.sport.value = b.sport;
    F.amount.value = b.amount != null ? b.amount : '';
    F.paid.checked = !!b.paid;
    setStatus(b.status === 'declined' ? 'cancelled' : b.status);
    renderSvcPicker(b.services || []);
    $('#players').innerHTML = ''; (b.players || []).forEach(addPlayerRow);
    $('#drawerEyebrow').textContent = isNew ? 'New booking' : (b.source === 'website' ? 'Website request' : 'Booking');
    $('#drawerTitle').textContent = isNew ? 'Add a session' : label(b);
    const pending = b.status === 'pending';
    const note = $('#requestNote');
    note.hidden = !(b.source === 'website');
    if (!note.hidden) note.innerHTML = `Requested from your website${b.created_at ? ' on ' + esc(new Date(b.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : ''}.${b.client_message ? `<q>${esc(b.client_message)}</q>` : ''}`;
    $('#approveBtn').hidden = $('#declineBtn').hidden = !pending;
    $('#deleteBtn').hidden = isNew;
    $('#mailBtn').hidden = !b.client_email;
    if (b.client_email) $('#mailBtn').href = mailto(b);
    $('#gcalBtn').hidden = isNew; if (!isNew) $('#gcalBtn').href = gcal(b);
    updateEstimate();
    $('#scrim').hidden = false; $('#drawer').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false');
    setTimeout(() => (isNew ? F.client_name : F.title).focus(), 320);
  }
  function closeDrawer() {
    $('#drawer').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); $('#scrim').hidden = true; S.editing = null;
  }
  $('#drawerClose').addEventListener('click', closeDrawer);
  $('#scrim').addEventListener('click', closeDrawer);
  function setStatus(s) { S.status = s; $$('#statusSeg button').forEach(b => b.classList.toggle('on', b.dataset.s === s)); }
  $$('#statusSeg button').forEach(b => b.addEventListener('click', () => setStatus(b.dataset.s)));

  function renderSvcPicker(selected) {
    const sel = Object.fromEntries(selected.map(s => [s.id, s.qty || 1]));
    $('#svcPicker').innerHTML = cfg.services.map(s => {
      const on = s.id in sel;
      return `<label class="svc-opt ${on ? 'on' : ''}" data-svc="${s.id}"><input type="checkbox" ${on ? 'checked' : ''}><span>${esc(s.name)}</span>
        <span class="pr">${s.price ? money(s.price) + ' / ' + s.unit : ''}</span>
        <input type="number" min="1" max="99" value="${on ? sel[s.id] : (s.min || 1)}" title="Quantity" ${s.unit === 'custom' ? 'style="visibility:hidden"' : ''}></label>`;
    }).join('');
  }
  $('#svcPicker').addEventListener('change', e => {
    const row = e.target.closest('.svc-opt');
    if (e.target.type === 'number') row.querySelector('input[type=checkbox]').checked = true;
    row.classList.toggle('on', row.querySelector('input[type=checkbox]').checked);
    updateEstimate();
  });
  function readServices() {
    return $$('.svc-opt').filter(r => r.querySelector('input[type=checkbox]').checked)
      .map(r => ({ id: r.dataset.svc, qty: Number(r.querySelector('input[type=number]').value) || 1 }));
  }
  function addPlayerRow(p) {
    p = p || {};
    const row = document.createElement('div'); row.className = 'player';
    row.innerHTML = `<input class="p-name" placeholder="Player name / #" value="${esc(p.name || '')}">
      <input class="p-amt" type="number" min="0" step="1" inputmode="decimal" placeholder="$" value="${p.amount != null ? esc(p.amount) : ''}">
      <button type="button" class="p-paid ${p.paid ? 'y' : ''}">${p.paid ? 'Paid' : 'Unpaid'}</button>
      <button type="button" class="icon-btn x" aria-label="Remove player"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
    $('#players').appendChild(row);
    return row;
  }
  $('#addPlayer').addEventListener('click', () => {
    const def = readServices().map(s => svcById(s.id)).find(s => s && s.unit === 'player');
    addPlayerRow(def ? { amount: def.price } : {}).querySelector('.p-name').focus(); syncTotal();
  });
  $('#players').addEventListener('click', e => {
    if (e.target.closest('.x')) { e.target.closest('.player').remove(); syncTotal(); }
    const pb = e.target.closest('.p-paid');
    if (pb) { pb.classList.toggle('y'); pb.textContent = pb.classList.contains('y') ? 'Paid' : 'Unpaid'; syncPaid(); }
  });
  $('#players').addEventListener('input', e => { if (e.target.classList.contains('p-amt')) syncTotal(); });
  function readPlayers() {
    return $$('#players .player').map(r => {
      const amt = r.querySelector('.p-amt').value;
      return { name: r.querySelector('.p-name').value.trim(), amount: amt === '' ? null : Number(amt), paid: r.querySelector('.p-paid').classList.contains('y') };
    }).filter(p => p.name || p.amount);
  }
  function syncTotal() {
    const ps = readPlayers(); const sum = ps.reduce((t, p) => t + (p.amount || 0), 0);
    if (ps.some(p => p.amount != null)) F.amount.value = sum;
    syncPaid(); updateEstimate();
  }
  function syncPaid() {
    const ps = readPlayers().filter(p => p.amount);
    if (ps.length) F.paid.checked = ps.every(p => p.paid);
  }
  F.paid.addEventListener('change', () => {
    $$('#players .p-paid').forEach(pb => { pb.classList.toggle('y', F.paid.checked); pb.textContent = F.paid.checked ? 'Paid' : 'Unpaid'; });
  });
  function updateEstimate() {
    const est = estimate(readServices());
    $('#estimate').innerHTML = est ? `Price list: ${money(est)}${String(F.amount.value) !== String(est) ? ` · <button type="button" id="useEst">use</button>` : ''}` : '';
    const u = $('#useEst'); if (u) u.onclick = () => { F.amount.value = est; updateEstimate(); };
  }
  F.amount.addEventListener('input', updateEstimate);

  function collect() {
    const row = S.editing ? Object.assign({}, S.editing) : { source: 'studio' };
    ['date', 'start_time', 'end_time', 'title', 'client_name', 'client_email', 'client_phone', 'sport', 'team', 'location', 'photographer', 'notes']
      .forEach(k => { row[k] = F[k].value.trim(); });
    row.status = S.status; row.services = readServices(); row.players = readPlayers();
    row.amount = F.amount.value === '' ? null : Number(F.amount.value);
    row.paid = F.paid.checked;
    return row;
  }
  F.addEventListener('submit', async e => {
    e.preventDefault();
    const row = collect();
    if (!row.date) return toast('Pick a date', true);
    if (!row.client_name) { F.client_name.focus(); return toast('Add a client name', true); }
    const btn = $('#saveBtn'); btn.disabled = true;
    try { await store.saveBooking(row); toast(S.editing ? 'Saved' : 'Booking added'); closeDrawer(); await reload(); }
    catch (err) { toast(err.message, true); }
    btn.disabled = false;
  });
  $('#approveBtn').addEventListener('click', () => { const r = collect(); approve(r, true); });
  $('#declineBtn').addEventListener('click', () => decline(collect(), true));
  $('#deleteBtn').addEventListener('click', async () => {
    if (!S.editing || !(await ask('Delete this booking for good?', 'Delete'))) return;
    try { await store.deleteBooking(S.editing.id); toast('Deleted'); closeDrawer(); reload(); } catch (e) { toast(e.message, true); }
  });
  $('#newBtn').addEventListener('click', () => openBooking(null, S.view === 'calendar' && S.cal !== 'list' && S.cursor > new Date() ? iso(S.cursor) : todayISO()));

  /* ── Earnings ────────────────────────────────────────────── */
  function periodRange(p, c) {
    if (p === 'week') { const a = startOfWeek(c); return [a, addDays(a, 6)]; }
    if (p === 'month') return [new Date(c.getFullYear(), c.getMonth(), 1), new Date(c.getFullYear(), c.getMonth() + 1, 0)];
    return [new Date(c.getFullYear(), 0, 1), new Date(c.getFullYear(), 11, 31)];
  }
  function shiftPeriod(p, c, n) {
    if (p === 'week') return addDays(c, 7 * n);
    if (p === 'month') return new Date(c.getFullYear(), c.getMonth() + n, 1);
    return new Date(c.getFullYear() + n, 0, 1);
  }
  function earningsIn(a, z) {
    const A = iso(a), Z = iso(z);
    return S.bookings.filter(b => COUNTS.includes(b.status) && b.date >= A && b.date <= Z && (!S.eWho || b.photographer === S.eWho));
  }
  function renderEarnings() {
    const p = S.ePeriod, c = S.eCursor, [a, z] = periodRange(p, c);
    $('#eTitle').innerHTML = p === 'year' ? `${c.getFullYear()} <span>year</span>`
      : p === 'month' ? `${MONTHS[c.getMonth()]} <span>${c.getFullYear()}</span>`
      : `${MONTHS[a.getMonth()].slice(0, 3)} ${a.getDate()} – ${MONTHS[z.getMonth()].slice(0, 3)} ${z.getDate()} <span>${z.getFullYear()}</span>`;
    const list = earningsIn(a, z).sort((x, y) => x.date.localeCompare(y.date));
    const [pa, pz] = periodRange(p, shiftPeriod(p, c, -1));
    const prev = earningsIn(pa, pz).reduce((s, b) => s + amountOf(b), 0);
    const earned = list.reduce((s, b) => s + amountOf(b), 0);
    const collected = list.reduce((s, b) => s + collectedOf(b), 0);
    const players = list.reduce((s, b) => s + Math.max((b.players || []).filter(x => x.name).length, (b.services || []).filter(x => (svcById(x.id) || {}).unit === 'player').reduce((t, x) => t + (+x.qty || 1), 0)), 0);
    const delta = prev ? Math.round((earned - prev) / prev * 100) : null;
    const pName = { week: 'last week', month: 'last month', year: 'last year' }[p];
    const allYear = earningsIn(new Date(c.getFullYear(), 0, 1), new Date(c.getFullYear(), 11, 31)).reduce((s, b) => s + amountOf(b), 0);

    // chart buckets
    let buckets = [];
    if (p === 'year') buckets = MONTHS.map((m, i) => ({ l: m.slice(0, 3), a: iso(new Date(c.getFullYear(), i, 1)), z: iso(new Date(c.getFullYear(), i + 1, 0)), cur: i === new Date().getMonth() && c.getFullYear() === new Date().getFullYear() }));
    else {
      for (let d = new Date(a); d <= z; d = addDays(d, 1)) {
        const k = iso(d);
        buckets.push({ l: p === 'week' ? DOW[d.getDay()] : (d.getDate() === 1 || d.getDate() % 5 === 0 ? d.getDate() : ''), a: k, z: k, cur: k === todayISO(), title: shortDate(k) });
      }
    }
    buckets.forEach(bk => { const items = list.filter(b => b.date >= bk.a && b.date <= bk.z); bk.v = items.reduce((s, b) => s + amountOf(b), 0); bk.c = items.reduce((s, b) => s + collectedOf(b), 0); });
    const max = Math.max(1, ...buckets.map(b => b.v));

    // breakdowns
    const bySvc = {}, byWho = {}, bySport = {};
    list.forEach(b => {
      const amt = amountOf(b), svcs = b.services || [], est = estimate(svcs);
      if (!svcs.length) bySvc['Unspecified'] = (bySvc['Unspecified'] || 0) + amt;
      svcs.forEach(s => {
        const def = svcById(s.id), share = est ? (def ? def.price * (+s.qty || 1) : 0) / est : 1 / svcs.length;
        const n = def ? def.name : s.id; bySvc[n] = (bySvc[n] || 0) + amt * share;
      });
      const w = b.photographer || 'Unassigned'; byWho[w] = (byWho[w] || 0) + amt;
      const sp = b.sport || 'Other'; bySport[sp] = (bySport[sp] || 0) + amt;
    });
    const bd = (obj, color) => {
      const rows = Object.entries(obj).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
      if (!rows.length) return '<div class="muted" style="font-size:0.8rem">No earnings yet</div>';
      const top = rows[0][1];
      return rows.map(([k, v]) => `<div class="bd-row"><div class="top"><span>${esc(k)}</span><span>${money(v)}</span></div><div class="bd-track"><div style="width:${v / top * 100}%;${color ? `background:${color(k)}` : ''}"></div></div></div>`).join('');
    };

    $('#earningsBody').innerHTML = `
      <div class="kpis">
        <div class="kpi hero"><div class="k">Earned</div><div class="v">${money(earned)}</div><div class="s">${delta == null ? '&nbsp;' : `<span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%</span> vs ${pName}`}</div></div>
        <div class="kpi"><div class="k">Collected</div><div class="v" style="color:var(--green)">${money(collected)}</div><div class="s">${earned ? Math.round(collected / earned * 100) : 0}% paid</div></div>
        <div class="kpi"><div class="k">Outstanding</div><div class="v" style="color:${earned - collected > 0 ? 'var(--red)' : 'inherit'}">${money(earned - collected)}</div><div class="s">Still to collect</div></div>
        <div class="kpi"><div class="k">Sessions</div><div class="v">${list.length}</div><div class="s">Avg ${money(list.length ? earned / list.length : 0)} / session</div></div>
        <div class="kpi"><div class="k">Players shot</div><div class="v">${players}</div><div class="s">${p === 'year' ? 'This year' : money(allYear) + ' so far in ' + c.getFullYear()}</div></div>
      </div>
      <div class="e-split">
        <div class="panel"><h4><span>${p === 'year' ? 'By month' : 'By day'}</span><span>${money(earned)}</span></h4>
          <div class="chart">${buckets.map(bk => `<div class="bar ${bk.cur ? 'cur' : ''}" title="${esc(bk.title || bk.l)}: ${money(bk.v)} earned · ${money(bk.c)} collected">
            ${p !== 'month' && bk.v ? `<span class="val">${money(bk.v)}</span>` : ''}
            <div class="fill" style="height:${bk.v / max * 100}%"><div class="paidpart" style="height:${bk.v ? bk.c / bk.v * 100 : 0}%"></div></div><span class="lbl">${bk.l}</span></div>`).join('')}</div>
          <div class="chart-legend"><span><i style="background:var(--white)"></i>Collected</span><span><i style="background:rgba(242,240,235,0.18)"></i>Unpaid</span></div>
        </div>
        <div class="panel"><h4><span>By service</span></h4><div class="breakdown">${bd(bySvc)}</div>
          <h4 style="margin-top:1.8rem"><span>By shooter</span></h4><div class="breakdown">${bd(byWho, shooterColor)}</div>
          <h4 style="margin-top:1.8rem"><span>By sport</span></h4><div class="breakdown">${bd(bySport)}</div></div>
      </div>
      <div class="panel" style="margin-top:1rem"><h4><span>Sessions</span><span>${list.length}</span></h4>
        ${list.length ? `<table class="etable"><thead><tr><th>Date</th><th>Session</th><th class="hide-sm">Client</th><th class="hide-sm">Shooter</th><th class="num">Amount</th><th class="num">Status</th></tr></thead><tbody>
        ${list.map(b => { const amt = amountOf(b), col = collectedOf(b), full = amt && col >= amt;
          return `<tr data-id="${b.id}"><td>${esc(shortDate(b.date))}</td><td>${esc(label(b))}</td><td class="hide-sm">${esc(b.client_name)}</td><td class="hide-sm">${esc(b.photographer || '—')}</td><td class="num">${money(amt)}</td>
          <td class="num"><button class="paid-toggle ${full ? 'y' : 'n'}" data-pay="${b.id}" title="Click to mark ${full ? 'unpaid' : 'paid'}">${full ? 'Paid' : col ? 'Part paid' : 'Unpaid'}</button></td></tr>`; }).join('')}
        </tbody></table>` : '<div class="empty"><b>No earnings in this period</b>Add an amount to a confirmed or completed booking and it shows up here.</div>'}
      </div>`;
  }
  $('#earningsBody').addEventListener('click', async e => {
    const pay = e.target.closest('[data-pay]');
    if (pay) {
      e.stopPropagation();
      const b = S.bookings.find(x => x.id === pay.dataset.pay);
      const full = collectedOf(b) >= amountOf(b);
      const row = Object.assign({}, b, { paid: !full, players: (b.players || []).map(p => Object.assign({}, p, { paid: !full })) });
      try { await store.saveBooking(row); toast(full ? 'Marked unpaid' : 'Marked paid 💰'); reload(); } catch (err) { toast(err.message, true); }
      return;
    }
    const tr = e.target.closest('tr[data-id]'); if (tr) openBooking(S.bookings.find(x => x.id === tr.dataset.id));
  });
  $$('#eSeg button').forEach(b => b.addEventListener('click', () => {
    S.ePeriod = b.dataset.p; $$('#eSeg button').forEach(x => x.classList.toggle('on', x === b)); renderEarnings();
  }));
  $('#ePrev').addEventListener('click', () => { S.eCursor = shiftPeriod(S.ePeriod, S.eCursor, -1); renderEarnings(); });
  $('#eNext').addEventListener('click', () => { S.eCursor = shiftPeriod(S.ePeriod, S.eCursor, 1); renderEarnings(); });
  $('#eToday').addEventListener('click', () => { S.eCursor = new Date(); renderEarnings(); });
  $('#eWho').addEventListener('change', e => { S.eWho = e.target.value; renderEarnings(); });
  $('#csvBtn').addEventListener('click', () => {
    const [a, z] = periodRange(S.ePeriod, S.eCursor);
    const rows = [['Date', 'Start', 'Session', 'Client', 'Email', 'Phone', 'Sport', 'Team', 'Services', 'Players', 'Shooter', 'Status', 'Amount', 'Collected', 'Outstanding']];
    earningsIn(a, z).sort((x, y) => x.date.localeCompare(y.date)).forEach(b => rows.push([
      b.date, b.start_time || '', label(b), b.client_name, b.client_email || '', b.client_phone || '', b.sport || '', b.team || '',
      (b.services || []).map(svcLabel).join('; '), (b.players || []).map(p => p.name + (p.amount != null ? ` ($${p.amount})` : '')).join('; '),
      b.photographer || '', b.status, amountOf(b), collectedOf(b), amountOf(b) - collectedOf(b)]));
    const csv = rows.map(r => r.map(v => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `premierstudio-earnings-${iso(a)}-to-${iso(z)}.csv`; link.click();
  });

  /* ── Clients ─────────────────────────────────────────────── */
  function renderClients() {
    const m = {};
    S.bookings.filter(b => b.status !== 'declined').forEach(b => {
      const key = (b.client_email || b.client_name || '').toLowerCase(); if (!key) return;
      const c = m[key] = m[key] || { name: b.client_name, email: b.client_email, phone: b.client_phone, n: 0, earned: 0, owed: 0, last: '', teams: new Set() };
      c.n++; if (b.client_phone) c.phone = b.client_phone;
      if (COUNTS.includes(b.status)) { c.earned += amountOf(b); c.owed += Math.max(0, amountOf(b) - collectedOf(b)); }
      if (b.date > c.last) c.last = b.date;
      if (b.team) c.teams.add(b.team);
    });
    const list = Object.values(m).sort((a, b) => b.earned - a.earned || b.last.localeCompare(a.last));
    $('#clientsBody').innerHTML = !list.length ? '<div class="empty"><b>No clients yet</b>They appear here as you add bookings.</div>' :
      `<div class="panel"><h4><span>${list.length} clients</span><span>Lifetime value</span></h4><table class="etable"><thead><tr><th>Client</th><th class="hide-sm">Contact</th><th class="num">Sessions</th><th class="num hide-sm">Last</th><th class="num">Earned</th></tr></thead><tbody>` +
      list.map(c => `<tr data-q="${esc(c.email || c.name)}"><td><b style="font-weight:500">${esc(c.name)}</b><div class="muted" style="font-size:0.72rem">${esc([...c.teams].join(', '))}</div></td>
        <td class="hide-sm">${esc(c.email || '')}${c.phone ? '<br><span class="muted">' + esc(c.phone) + '</span>' : ''}</td><td class="num">${c.n}</td><td class="num hide-sm">${esc(shortDate(c.last))}</td>
        <td class="num">${money(c.earned)}${c.owed ? `<div style="color:var(--red);font-size:0.7rem">${money(c.owed)} owed</div>` : ''}</td></tr>`).join('') + '</tbody></table></div>';
  }
  $('#clientsBody').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-q]'); if (!tr) return;
    $('#searchInput').value = S.q = tr.dataset.q; S.cal = 'list'; localStorage.setItem('psfl_cal', 'list');
    $$('#viewSeg button').forEach(x => x.classList.toggle('on', x.dataset.cal === 'list'));
    setView('calendar');
  });

  /* ── Keyboard ────────────────────────────────────────────── */
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if ($('#drawer').classList.contains('open')) closeDrawer(); $('#dayMenu').hidden = true; return; }
    if ($('#app').hidden || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || $('#drawer').classList.contains('open')) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); $('#newBtn').click(); }
    if (k === 'f') toggleFS();
    if (k === '/') { e.preventDefault(); setView('calendar'); $('#searchInput').focus(); }
    if (S.view === 'calendar') {
      if (k === 't') $('#todayBtn').click();
      if (k === 'arrowleft') shift(-1);
      if (k === 'arrowright') shift(1);
      if (k === 'm') setCal('month'); if (k === 'w') setCal('week'); if (k === 'l') setCal('list');
    }
    if (S.view === 'earnings') {
      if (k === 'arrowleft') $('#ePrev').click();
      if (k === 'arrowright') $('#eNext').click();
    }
  });

  boot();
})();
