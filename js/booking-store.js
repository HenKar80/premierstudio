/* ─────────────────────────────────────────────────────────────
   Premier Studio FL — booking data layer
   Uses Supabase when configured, otherwise a browser-only demo store.
   Requires js/booking-config.js (and the supabase-js CDN script for live mode).
   ───────────────────────────────────────────────────────────── */
(function () {
  const cfg = window.PSFL_CONFIG || {};
  const live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  // Remember if we arrived from an invite or password-reset email link,
  // before supabase-js reads and clears the address bar.
  const needsPassword = /type=(invite|recovery)/.test(location.hash);
  const sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;

  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function fail(error) {
    if (error) throw new Error(error.message || String(error));
  }

  /* ── Demo store (localStorage) ─────────────────────────────── */
  const KEY_B = 'psfl_demo_bookings', KEY_X = 'psfl_demo_blocked', KEY_G = 'psfl_demo_galleries';
  const demoPhotos = {};
  const mem = {};
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return k in mem ? mem[k] : null; } };
  const lsSet = (k, v) => { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) { /* storage blocked: keep in memory */ } };
  const read = k => { try { return JSON.parse(lsGet(k)) || []; } catch (e) { return []; } };
  const write = (k, v) => { lsSet(k, JSON.stringify(v)); emit(); };
  const listeners = new Set();
  function emit() { listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }
  window.addEventListener('storage', e => { if (e.key === KEY_B || e.key === KEY_X) emit(); });
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

  function seedDemo() {
    if (lsGet(KEY_B)) return;
    const t = new Date(); const d = o => { const x = new Date(t); x.setDate(x.getDate() + o); return iso(x); };
    const now = new Date().toISOString();
    write(KEY_B, [
      { id: uuid(), status: 'confirmed', source: 'studio', date: d(2), start_time: '09:30', end_time: '11:00', title: 'Palmar Elite U14 — League game', client_name: 'Maria Lopez', client_email: 'maria@example.com', sport: 'Soccer', team: 'Palmar Elite U14', location: 'Premier Sports Campus, Field 7', services: [{ id: 'individual', qty: 2 }], players: [{ name: 'Diego #10', amount: 100, paid: true }, { name: 'Sofia #4', amount: 100, paid: false }], amount: 200, paid: false, photographer: 'Henrik', created_at: now },
      { id: uuid(), status: 'confirmed', source: 'studio', date: d(5), start_time: '17:00', end_time: '18:00', title: 'Speed & agility session', client_name: 'Coach Ryan', client_email: 'ryan@example.com', sport: 'Football', location: 'Lakewood Ranch HS', services: [{ id: 'trainer', qty: 1 }], players: [], amount: 200, paid: true, photographer: 'Son', created_at: now },
      { id: uuid(), status: 'completed', source: 'studio', date: d(-6), start_time: '10:00', title: 'Lacrosse team day', client_name: 'Braden River Lax', sport: 'Lacrosse', team: 'Braden River U16', services: [{ id: 'team-game', qty: 1 }], players: [], amount: 400, paid: true, photographer: 'Henrik', created_at: now },
      { id: uuid(), status: 'completed', source: 'studio', date: d(-20), start_time: '08:00', title: 'Tournament Saturday', client_name: 'Jenna Park', sport: 'Soccer', services: [{ id: 'group-game', qty: 4 }], players: [{ name: 'Ava', amount: 35, paid: true }, { name: 'Mila', amount: 35, paid: true }, { name: 'Zoe', amount: 35, paid: true }, { name: 'Lily', amount: 35, paid: true }], amount: 140, paid: true, photographer: 'Son', created_at: now },
      { id: uuid(), status: 'completed', source: 'studio', date: d(-45), start_time: '18:30', title: 'Friday night lights', client_name: 'Tom Hale', sport: 'Football', services: [{ id: 'individual', qty: 1 }], players: [{ name: 'Jordan #22', amount: 100, paid: true }], amount: 100, paid: true, photographer: 'Henrik', created_at: now },
      { id: uuid(), status: 'pending', source: 'website', date: d(9), start_time: '11:00', client_name: 'Chris Dunn', client_email: 'chris@example.com', client_phone: '(941) 555-0142', sport: 'Soccer', team: 'Sarasota FC U12', location: 'Twin Rivers Park', services: [{ id: 'individual', qty: 1 }], players: [{ name: 'Leo Dunn #7' }], client_message: 'First game of the spring season, would love action shots!', created_at: now }
    ]);
  }

  function sortBookings(list) {
    return list.slice().sort((a, b) => (a.date + (a.start_time || '99')).localeCompare(b.date + (b.start_time || '99')));
  }

  /* ── Public API ────────────────────────────────────────────── */
  const store = {
    mode: live ? 'live' : 'demo',
    needsPassword: live && needsPassword,
    iso,

    async getUser() {
      if (!live) return { email: 'demo@premierstudiofl.com', demo: true };
      const { data, error } = await sb.auth.getSession();
      if (data.session) return data.session.user;
      if (!navigator.onLine || (error && !/session|token|jwt/i.test(error.message || ''))) throw new Error('offline');
      return null;
    },
    async signIn(email, password) {
      if (!live) return { email };
      const { data, error } = await sb.auth.signInWithPassword({ email, password }); fail(error);
      return data.user;
    },
    async sendReset(email) {
      if (!live) return;
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      fail(error);
    },
    async updatePassword(password) {
      if (!live) return;
      const { error } = await sb.auth.updateUser({ password }); fail(error);
    },
    onAuthEvent(fn) { if (live) sb.auth.onAuthStateChange((evt, session) => fn(evt, session)); },
    async signOut() { if (live) await sb.auth.signOut(); },
    // Makes sure the sign-in is still fresh (renews it if the phone slept). Returns false if signed out.
    async ensureSession() {
      if (!live) return true;
      if (!navigator.onLine) throw new Error('offline');
      const { data, error } = await sb.auth.getSession();
      if (data.session) return true;
      if (error && !/session|token|jwt/i.test(error.message || '')) throw error; // no connection: not the same as signed out
      return false;
    },
    async isStaff() {
      if (!live) return true;
      const { data, error } = await sb.rpc('is_staff'); fail(error); return !!data;
    },

    async listBookings() {
      if (!live) { seedDemo(); return sortBookings(read(KEY_B)); }
      const { data, error } = await sb.from('bookings').select('*').order('date').order('start_time', { nullsFirst: false });
      fail(error); return data;
    },
    async saveBooking(b) {
      const row = Object.assign({}, b);
      ['start_time', 'end_time', 'client_email', 'client_phone', 'title', 'team', 'location', 'sport', 'notes', 'photographer']
        .forEach(k => { if (row[k] === '') row[k] = null; });
      if (!live) {
        const all = read(KEY_B);
        if (!row.id) { row.id = uuid(); row.created_at = new Date().toISOString(); all.push(row); }
        else { const i = all.findIndex(x => x.id === row.id); if (i >= 0) all[i] = Object.assign(all[i], row); else all.push(row); }
        write(KEY_B, all); return row;
      }
      delete row.created_at; delete row.updated_at;
      if (!row.id) delete row.id;
      const { data, error } = await sb.from('bookings').upsert(row).select().single(); fail(error);
      return data;
    },
    async deleteBooking(id) {
      if (!live) { write(KEY_B, read(KEY_B).filter(x => x.id !== id)); return; }
      const { error } = await sb.from('bookings').delete().eq('id', id); fail(error);
    },

    async listBlocked() {
      if (!live) return read(KEY_X);
      const { data, error } = await sb.from('blocked_days').select('*').order('date'); fail(error); return data;
    },
    async blockDay(date, reason) {
      if (!live) { write(KEY_X, read(KEY_X).filter(x => x.date !== date).concat([{ date, reason }])); return; }
      const { error } = await sb.from('blocked_days').upsert({ date, reason: reason || null }); fail(error);
    },
    async blockDays(dates, reason) {
      if (!dates.length) return;
      if (!live) { write(KEY_X, read(KEY_X).filter(x => !dates.includes(x.date)).concat(dates.map(date => ({ date, reason })))); return; }
      const { error } = await sb.from('blocked_days').upsert(dates.map(date => ({ date, reason: reason || null }))); fail(error);
    },
    async unblockDays(dates) {
      if (!dates.length) return;
      if (!live) { write(KEY_X, read(KEY_X).filter(x => !dates.includes(x.date))); return; }
      const { error } = await sb.from('blocked_days').delete().in('date', dates); fail(error);
    },
    async unblockDay(date) {
      if (!live) { write(KEY_X, read(KEY_X).filter(x => x.date !== date)); return; }
      const { error } = await sb.from('blocked_days').delete().eq('date', date); fail(error);
    },

    subscribe(fn) {
      listeners.add(fn);
      if (live) {
        sb.channel('psfl-studio')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => fn())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'blocked_days' }, () => fn())
          .subscribe();
      }
    },

    /* ── Galleries ─────────────────────────────────────────── */
    // Demo mode keeps photos in memory only (they vanish on reload).
    photoUrl(path) {
      if (!path) return '';
      if (/^(data|blob):/.test(path)) return path;
      if (!live) return demoPhotos[path] || '';
      return `${cfg.supabaseUrl}/storage/v1/object/public/galleries/${path.split('/').map(encodeURIComponent).join('/')}`;
    },
    async galleryForBooking(bookingId) {
      if (!live) return read(KEY_G).find(g => g.booking_id === bookingId) || null;
      const { data, error } = await sb.from('galleries').select('*').eq('booking_id', bookingId).order('created_at').limit(1);
      fail(error); return (data && data[0]) || null;
    },
    async saveGallery(g) {
      const row = Object.assign({}, g);
      if (!live) {
        const all = read(KEY_G);
        if (!row.id) { row.id = uuid(); all.push(row); }
        else { const i = all.findIndex(x => x.id === row.id); if (i >= 0) all[i] = row; else all.push(row); }
        lsSet(KEY_G, JSON.stringify(all)); return row;
      }
      delete row.created_at; delete row.updated_at;
      if (!row.id) delete row.id;
      const { data, error } = await sb.from('galleries').upsert(row).select().single(); fail(error);
      return data;
    },
    async uploadPhoto(path, blob) {
      if (!live) { demoPhotos[path] = URL.createObjectURL(blob); return path; }
      const { error } = await sb.storage.from('galleries').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: true });
      fail(error); return path;
    },
    async removePhotos(paths) {
      if (!paths.length) return;
      if (!live) { paths.forEach(p => { delete demoPhotos[p]; }); return; }
      const { error } = await sb.storage.from('galleries').remove(paths); fail(error);
    },
    async deleteGallery(g) {
      await store.removePhotos((g.photos || []).map(p => p.path));
      if (!live) { lsSet(KEY_G, JSON.stringify(read(KEY_G).filter(x => x.id !== g.id))); return; }
      const { error } = await sb.from('galleries').delete().eq('id', g.id); fail(error);
    },
    // Previews are removed 30 days after a gallery is paid (full-size photos stay in Dropbox).
    async cleanupGalleries(days) {
      const cutoff = new Date(Date.now() - (days || 30) * 864e5).toISOString();
      let old;
      if (!live) old = read(KEY_G).filter(g => g.paid_at && g.paid_at < cutoff && (g.photos || []).length);
      else {
        const { data, error } = await sb.from('galleries').select('id,photos,paid_at').lt('paid_at', cutoff); fail(error);
        old = (data || []).filter(g => (g.photos || []).length);
      }
      for (const g of old) {
        await store.removePhotos(g.photos.map(p => p.path));
        if (!live) { const all = read(KEY_G); const x = all.find(y => y.id === g.id); if (x) x.photos = []; lsSet(KEY_G, JSON.stringify(all)); }
        else { const { error } = await sb.from('galleries').update({ photos: [] }).eq('id', g.id); fail(error); }
      }
      return old.length;
    },
    async publicGallery(slug) {
      if (!live) { const g = read(KEY_G).find(x => x.slug === slug); return g ? Object.assign({}, g, { payable: !!(g.download_url && g.price > 0) }) : null; }
      const { data, error } = await sb.rpc('public_gallery', { gallery_slug: slug }); fail(error);
      return (data && data[0]) || null;
    },

    // Payments run through the gallery-pay Edge Function (it holds the Stripe key).
    async galleryPay(body) {
      if (!live) {
        const g = read(KEY_G).find(x => x.slug === body.slug);
        if (body.action === 'checkout') return { url: `${location.pathname}?g=${encodeURIComponent(body.slug)}&session_id=cs_demo` };
        return { download_url: (g && g.download_url) || 'https://www.dropbox.com/' };
      }
      const { data, error } = await sb.functions.invoke('gallery-pay', { body });
      if (error) {
        let msg = 'Something went wrong. Please try again.';
        try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep default */ }
        throw new Error(msg);
      }
      return data;
    },

    /* Visitor-facing */
    async unavailableDays(from, to) {
      if (!live) {
        const out = read(KEY_X).filter(x => x.date >= from && x.date <= to).map(x => ({ date: x.date, reason: 'blocked' }));
        const counts = {};
        read(KEY_B).forEach(b => { if (b.status === 'confirmed') counts[b.date] = (counts[b.date] || 0) + 1; });
        Object.keys(counts).forEach(d => { if (counts[d] >= 4 && d >= from && d <= to) out.push({ date: d, reason: 'full' }); });
        return out;
      }
      const { data, error } = await sb.rpc('public_unavailable_days', { from_date: from, to_date: to });
      fail(error); return data || [];
    },
    // Yes/no only: does this time clash with a confirmed booking? Never throws.
    async timeClash(date, time) {
      if (!time) return false;
      if (!live) {
        const m = t => { const [h, x] = String(t).split(':').map(Number); return h * 60 + (x || 0); };
        const a = m(time);
        return read(KEY_B).some(b => b.status === 'confirmed' && b.date === date && b.start_time &&
          a < (b.end_time && m(b.end_time) > m(b.start_time) ? m(b.end_time) : m(b.start_time) + 120) + 30 && m(b.start_time) < a + 150);
      }
      try { const { data, error } = await sb.rpc('public_time_clash', { on_date: date, at_time: time }); return !error && !!data; }
      catch (e) { return false; }
    },
    async requestBooking(payload) {
      if (!live) {
        seedDemo();
        const all = read(KEY_B);
        all.push({
          id: uuid(), status: 'pending', source: 'website', date: payload.date, start_time: payload.start_time || null,
          client_name: payload.client_name, client_email: payload.client_email, client_phone: payload.client_phone,
          sport: payload.sport, team: payload.team, location: payload.location, title: payload.title,
          services: payload.services, players: (payload.players || []).map(n => ({ name: n })),
          client_message: payload.message, created_at: new Date().toISOString()
        });
        write(KEY_B, all); return 'demo';
      }
      const { data, error } = await sb.rpc('request_booking', { payload }); fail(error); return data;
    }
  };

  window.PSFL = window.PSFL || {};
  window.PSFL.store = store;
})();
