/* ─────────────────────────────────────────────────────────────
   Premier Studio FL — location suggestions while typing.
   Favorites from booking-config.js first, then nearby places from
   Photon (free OpenStreetMap search, no key needed).
   Usage: PSFL.placeSuggest(inputElement)
   ───────────────────────────────────────────────────────────── */
(function () {
  const cfg = window.PSFL_CONFIG || {};
  const near = cfg.placesNear || { lat: 27.40, lon: -82.40 };
  const favs = cfg.favoritePlaces || [];
  const SPORTY = ['sports_centre', 'pitch', 'stadium', 'park', 'school', 'college', 'university', 'recreation_ground', 'sports_hall', 'track', 'playground'];
  const cache = new Map();

  let css = false;
  function addStyle() {
    if (css) return; css = true;
    const s = document.createElement('style');
    s.textContent = `.ps-wrap{position:relative;}
.ps-list{position:absolute;left:0;right:0;top:100%;margin-top:6px;background:#161616;border:1px solid rgba(255,255,255,0.12);border-radius:14px;padding:6px;z-index:90;box-shadow:0 20px 50px rgba(0,0,0,0.55);max-height:300px;overflow-y:auto;text-align:left;}
.ps-item{display:block;width:100%;text-align:left;padding:10px 12px;border-radius:10px;cursor:pointer;background:none;border:none;color:#f2f0eb;font:inherit;font-size:15px;line-height:1.35;}
.ps-item small{display:block;color:#8a8a8a;font-size:13px;margin-top:1px;}
.ps-item.on,.ps-item:hover{background:#262626;}
.ps-star{color:#8a8a8a;font-size:12px;margin-left:6px;}`;
    document.head.appendChild(s);
  }

  function fmt(f) {
    const p = f.properties || {};
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ');
    const where = [p.name && p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : '', p.city || p.district || p.county, p.state === 'Florida' ? 'FL' : p.state]
      .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
    return { title: name, sub: where.join(', '), value: [name, ...where].join(', '), sporty: SPORTY.includes(p.osm_value) };
  }

  async function search(q) {
    const key = q.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${near.lat}&lon=${near.lon}&limit=10&lang=en&bbox=-87.7,24.4,-79.9,31.1`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('search failed');
    const j = await r.json();
    const seen = new Set();
    const out = (j.features || []).map(fmt).filter(x => x.title && !seen.has(x.value) && seen.add(x.value));
    out.sort((a, b) => (b.sporty - a.sporty));
    cache.set(key, out.slice(0, 6));
    return cache.get(key);
  }

  function placeSuggest(input) {
    if (!input || input.dataset.ps) return;
    input.dataset.ps = '1';
    addStyle();
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    const wrap = document.createElement('div'); wrap.className = 'ps-wrap';
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    const list = document.createElement('div'); list.className = 'ps-list'; list.hidden = true; list.setAttribute('role', 'listbox');
    wrap.appendChild(list);
    let items = [], on = -1, timer = null, seq = 0;

    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function show() {
      if (!items.length) { list.hidden = true; return; }
      list.innerHTML = items.map((x, i) => `<button type="button" class="ps-item${i === on ? ' on' : ''}" data-i="${i}" role="option">${esc(x.title)}${x.fav ? '<span class="ps-star">Favorite</span>' : ''}${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button>`).join('');
      list.hidden = false;
    }
    function hide() { list.hidden = true; on = -1; }
    function pick(i) {
      const x = items[i]; if (!x) return;
      input.value = x.value; input.dataset.picked = x.value; seq++; clearTimeout(timer); hide();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    input.addEventListener('input', () => {
      if (input.dataset.picked === input.value) return;
      delete input.dataset.picked;
      const q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 2) { items = []; hide(); return; }
      const lq = q.toLowerCase();
      const favHits = favs.filter(f => f.toLowerCase().includes(lq)).map(f => { const [t, ...rest] = f.split(','); return { title: t.trim(), sub: rest.join(',').trim(), value: f, fav: true }; });
      items = favHits; on = -1; show();
      if (q.length < 3) return;
      const my = ++seq;
      timer = setTimeout(async () => {
        try {
          const res = await search(q);
          if (my !== seq) return;
          const favVals = new Set(favHits.map(f => f.title.toLowerCase()));
          items = favHits.concat(res.filter(r => !favVals.has(r.title.toLowerCase()))).slice(0, 6);
          if (document.activeElement === input) show();
        } catch (e) { /* offline or blocked: keep typing freely */ }
      }, 250);
    });
    input.addEventListener('keydown', e => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); on = (on + 1) % items.length; show(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); on = (on - 1 + items.length) % items.length; show(); }
      else if (e.key === 'Enter' && on >= 0) { e.preventDefault(); pick(on); }
      else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
    });
    list.addEventListener('mousedown', e => e.preventDefault());
    list.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); });
    input.addEventListener('blur', () => setTimeout(hide, 120));
  }

  window.PSFL = window.PSFL || {};
  window.PSFL.placeSuggest = placeSuggest;
})();
