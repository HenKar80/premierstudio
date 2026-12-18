/*
  Premier Studio FL: tour helper
  ------------------------------
  Lets the portfolio showcase page trigger the Palmar hover (and smooth scrolls)
  on this site while it is shown inside a frame.

  It does nothing when the site is opened normally, only when it is framed.
  It only reacts to messages named "tour", and the only things it can do are
  hover an element, un-hover it, and scroll the page. It cannot read or send any data.

  Add this one line just before </body> in BOTH index.html and store.html:
      <script src="js/tour-helper.js"></script>
*/
(function () {
  if (window.top === window) return; // normal visit: do nothing

  function fire(el, types, fx) {
    var r = el.getBoundingClientRect();
    var x = r.left + r.width * (fx == null ? 0.35 : fx);
    var y = r.top + r.height / 2;
    types.forEach(function (t) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window }));
    });
  }

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d || d.psfl !== 'tour') return;
    var el = d.sel ? document.querySelector(d.sel) : null;
    if (!el) return;

    if (d.action === 'hover') {
      fire(el, ['mouseover', 'mouseenter', 'mousemove']);
      setTimeout(function () { fire(el, ['mousemove'], 0.45); }, 350);
      setTimeout(function () { fire(el, ['mousemove'], 0.55); }, 800);
    } else if (d.action === 'unhover') {
      fire(el, ['mousemove'], 0.9);
      fire(el, ['mouseout', 'mouseleave']);
    } else if (d.action === 'slide') {
      var inp = el.querySelector('input[type=range]');
      if (!inp) return;
      var path = [50, 12, 88, 30, 50], seg = 0, v = 50, goal = path[1];
      (function step() {
        var dir = goal > v ? 1 : -1;
        v += dir * 1.6;
        if ((dir > 0 && v >= goal) || (dir < 0 && v <= goal)) { v = goal; seg++; goal = path[seg + 1]; }
        inp.value = v;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        if (goal != null) requestAnimationFrame(step);
      })();
    } else if (d.action === 'scroll') {
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + (d.offset || 0), behavior: 'smooth' });
    }
  });

  try { parent.postMessage({ psfl: 'ready' }, '*'); } catch (err) {}
})();
