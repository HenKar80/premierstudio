/* Premier Studio FL — soft white light that travels around the Book Now
   button's outline every so often (same effect as the store's Buy button). */
(function () {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate) return;
  var NS = 'http://www.w3.org/2000/svg';
  var st = document.createElement('style');
  st.textContent = '.nav-book{position:relative;}' +
    '.nav-snake{position:absolute;top:-1px;left:-1px;overflow:visible;pointer-events:none;}' +
    '.nav-snake rect{fill:none;stroke:#f2f0eb;stroke-width:1;opacity:0;shape-rendering:crispEdges;vector-effect:non-scaling-stroke;}';
  document.head.appendChild(st);

  document.querySelectorAll('a.nav-book').forEach(function (btn) {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'nav-snake'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    btn.appendChild(svg);
    // Stacked dashes, longest and faintest first, so the light fades out at both ends
    var MAX = 36, rects = [];
    for (var i = 0; i < 14; i++) {
      var len = MAX - i * 2.2, r = document.createElementNS(NS, 'rect');
      r.setAttribute('pathLength', '100');
      r.style.strokeDasharray = len + ' ' + (100 - len);
      r.dataset.shift = (MAX - len) / 2;
      r.dataset.op = 0.09 + i * 0.012;
      svg.appendChild(r); rects.push(r);
    }
    function size() {
      var b = btn.getBoundingClientRect(), w = b.width || btn.offsetWidth, h = b.height || btn.offsetHeight;
      if (!w || !h) return false;
      svg.setAttribute('width', w); svg.setAttribute('height', h);
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.style.width = w + 'px'; svg.style.height = h + 'px';
      rects.forEach(function (r) {
        r.setAttribute('x', 0.5); r.setAttribute('y', 0.5);
        r.setAttribute('width', Math.max(w - 1, 0)); r.setAttribute('height', Math.max(h - 1, 0));
      });
      return true;
    }
    size(); window.addEventListener('resize', size);
    if (window.ResizeObserver) new ResizeObserver(size).observe(btn);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
    function run() {
      if (!document.hidden && size()) {
        var start = Math.random() * 100; // begin somewhere new on the outline each time
        rects.forEach(function (r) {
          var s = -parseFloat(r.dataset.shift) - start, o = parseFloat(r.dataset.op);
          r.animate([
            { strokeDashoffset: s, opacity: 0 },
            { opacity: o, offset: 0.12 },
            { opacity: o, offset: 0.88 },
            { strokeDashoffset: s - 100, opacity: 0 }
          ], { duration: 2600, easing: 'cubic-bezier(0.65,0,0.35,1)' });
        });
      }
      setTimeout(run, 7000 + Math.random() * 5000);
    }
    setTimeout(run, 1500 + Math.random() * 2500);
  });
})();
