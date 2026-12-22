/* map-keys.js: keyboard access to everything a map click does (WCAG 2.1.1).

   The ArcGIS map already moves and zooms from the keyboard once it has focus (arrow keys, plus,
   minus). What it lacks is a way to click. This adds one: while the map has keyboard focus a ring
   marks its center, and Enter acts on whatever is in the ring, exactly as a mouse click there would.
   Escape closes the popup.

   Use, once per page, after the view is made:

     if (window.mapKeys) mapKeys(view, { click: onMapClick });

   click     the page's own click handler (or an array of them). It gets an event shaped like the
             view's click event: x, y, mapPoint, screenPoint, stopPropagation(). Leave it out on a
             page whose map only opens popups.
   popup     false on a page that draws its own cards and has turned the view's popups off.
   describe  optional (event, graphic) => text for the screen reader announcement. Without it the
             popup's title is read, or the graphic's name.
   keys      optional (keydown event) => true when the page handled the key itself. It runs before
             everything else on the map, the ArcGIS tools included, so a page mode (drawing an area)
             can take Enter, Backspace, and the like for as long as it lasts.

   mapKeys returns a small controller: say(text) reads a message out, and hint(text) swaps the hint
   bar and the map's label for a mode's own instructions and keeps the bar up (hint("") restores it).

   Enter looks at the center and at two small rings around it (6 and 12 px), so a thin road or a
   six-pixel culvert does not need a pixel-perfect stop. A marker in the ring wins over a line, and an
   area (a flood zone, a drawn polygon) counts only at the center itself. */
(function () {
  "use strict";
  if (window.mapKeys) return;

  var HINT = "Arrow keys move the map, plus and minus zoom, Enter selects what is in the ring, Escape closes the popup.";
  var CSS =
    // the Connecting Tahoe focus ring drawn inside the map's edge: gold, then a teal band, so it shows on light and dark basemaps
    ".esri-view .esri-view-surface:focus-visible{outline:3px solid #E4CB3F;outline-offset:-3px}" +
    ".esri-view .esri-view-surface:focus-visible::after{content:'';position:absolute;top:0;left:0;width:100%;height:100%;box-sizing:border-box;" +
      "outline:3px solid #E4CB3F;outline-offset:-3px;box-shadow:inset 0 0 0 5px #044554;pointer-events:none;z-index:999}" +
    ".mk-target{position:absolute;left:50%;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;" +
      "border:2px solid #fff;box-shadow:0 0 0 2px #044554,inset 0 0 0 2px #044554;pointer-events:none;display:none;z-index:1}" +
    ".mk-target::after{content:'';position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;" +
      "background:#044554;box-shadow:0 0 0 1.5px #fff}" +
    ".mk-hint{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);max-width:calc(100% - 24px);background:#044554;color:#fff;" +
      "font:600 12px/1.4 'Open Sans',system-ui,sans-serif;padding:5px 10px;border-radius:6px;box-shadow:0 2px 8px rgba(3,50,61,.35);" +
      "pointer-events:none;display:none;z-index:1;text-align:center}" +
    ".mk-on .mk-target,.mk-on .mk-hint{display:block}" +
    ".mk-on.mk-quiet .mk-hint{display:none}" +
    ".mk-on.mk-keep .mk-hint{display:block}" +
    ".mk-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}";

  function addCss() {
    if (document.getElementById("mk-css")) return;
    var s = document.createElement("style"); s.id = "mk-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  function el(tag, cls, text) { var e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; }
  function plain(html) { var d = document.createElement("div"); d.innerHTML = String(html == null ? "" : html); return (d.textContent || "").replace(/\s+/g, " ").trim(); }
  function ring(r) { var out = []; for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; out.push([Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]); } return out; }
  var SPOTS = [[0, 0]].concat(ring(6), ring(12));
  var isMarker = function (g) { var t = g && g.geometry && g.geometry.type; return t === "point" || t === "multipoint"; };
  var isLine = function (g) { return !!(g && g.geometry && g.geometry.type === "polyline"); };
  var hasPopup = function (g) { var l = g && g.layer; return !!(g && (g.popupTemplate || (l && l.popupEnabled !== false && l.popupTemplate))); };
  var nameOf = function (g) { var a = (g && g.attributes) || {}; return a.name || a.Name || a.NAME || a.label || a.title || ""; };

  function attach(view, opts) {
    opts = opts || {};
    var handlers = [].concat(opts.click || []);
    // usable at once: what is asked for before the view is ready is applied when it is
    var pending = { hint: "" };
    var api = { say: function () {}, hint: function (t) { pending.hint = t || ""; } };
    addCss();
    view.when(function () {
      var surface = view.container.querySelector(".esri-view-surface"); if (!surface) return;
      var root = surface.parentElement;
      var live = el("div", "mk-live"); live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite");
      var hintEl = el("div", "mk-hint", HINT);
      root.appendChild(el("div", "mk-target")); root.appendChild(hintEl); root.appendChild(live);
      surface.setAttribute("aria-label", opts.label || ("Map. " + HINT));

      var say = function (t) { live.textContent = ""; setTimeout(function () { live.textContent = t; }, 60); };
      api.say = say;
      api.hint = function (t) {
        t = t || ""; hintEl.textContent = t || HINT; root.classList.toggle("mk-keep", !!t);
        surface.setAttribute("aria-label", t ? "Map. " + t : (opts.label || ("Map. " + HINT)));
      };
      if (pending.hint) api.hint(pending.hint);
      var hintTimer = 0;
      var show = function (on) {
        if (on && !root.classList.contains("mk-on")) { root.classList.remove("mk-quiet"); clearTimeout(hintTimer); hintTimer = setTimeout(function () { root.classList.add("mk-quiet"); }, 8000); }
        root.classList.toggle("mk-on", on);
      };
      surface.addEventListener("focus", function () { var kb = true; try { kb = surface.matches(":focus-visible"); } catch (e) {} show(kb); });
      surface.addEventListener("blur", function () { show(false); });
      surface.addEventListener("pointerdown", function () { show(false); });

      // the graphics a click at this screen point would reach
      var hitsAt = function (x, y) {
        return view.hitTest({ x: x, y: y }).then(function (r) {
          // basemap labels and street casings come back too, with no layer: skip them
          return r.results.filter(function (h) { return h.type === "graphic" && h.graphic && h.graphic.geometry && h.graphic.layer; }).map(function (h) { return h.graphic; });
        }, function () { return []; });
      };
      // One round of hit tests: the center and two small rings around it. A marker (culvert, bridge, hub,
      // note) anywhere in the ring wins, nearest first; then a line, nearest first; an area counts at the
      // center only. So a culvert under a road is picked before the road it sits on.
      var find = function () {
        var cx = view.width / 2, cy = view.height / 2;
        var pts = SPOTS.map(function (o) { return { x: cx + o[0], y: cy + o[1] }; });
        return Promise.all(pts.map(function (p) { return hitsAt(p.x, p.y); })).then(function (all) {
          var pick = function (test) { for (var i = 0; i < all.length; i++) if (all[i].some(test)) return { x: pts[i].x, y: pts[i].y, graphics: all[i], graphic: all[i].filter(test)[0] }; return null; };
          return pick(isMarker) || pick(isLine) || { x: cx, y: cy, graphics: all[0], graphic: all[0][0] || null };
        });
      };
      var popupsOn = function () { return opts.popup !== false && view.popupEnabled !== false; };

      var busy = false;
      var select = function () {
        if (busy) return; busy = true;
        find().then(function (hit) {
          var evt = { type: "click", keyboard: true, x: hit.x, y: hit.y, screenPoint: { x: hit.x, y: hit.y }, mapPoint: view.toMap({ x: hit.x, y: hit.y }),
            button: 0, buttons: 0, native: null, stopPropagation: function () {}, preventDefault: function () {} };
          // a handler may be async (a hit test, a query): the announcement waits for it, four seconds at most
          var done = handlers.map(function (h) { try { return Promise.resolve(h(evt)).catch(function () {}); } catch (e) { console.warn("map-keys click", e); return null; } });
          var settled = Promise.race([Promise.all(done), new Promise(function (r) { setTimeout(r, 4000); })]);
          var g = hit.graphic;
          if (popupsOn()) {
            // the same fetch a mouse click runs: every popup-enabled layer under the point
            if (hit.graphics.some(hasPopup)) view.openPopup({ location: evt.mapPoint, fetchFeatures: true }); else view.closePopup();
          }
          var expectPopup = popupsOn() && hit.graphics.some(hasPopup), tries = 0;
          var report = function () {
            // the popup turns visible before its features arrive, still holding the last title: wait for the new one
            var p = view.popup, vm = p && p.viewModel, loading = !!(vm && (vm.waitingForResult || vm.pendingPromisesCount));
            var title = expectPopup && p && p.visible && !loading && p.selectedFeature ? plain(p.title) : "";
            if (expectPopup && !title && ++tries < 15) { setTimeout(report, 200); return; }
            var t = opts.describe ? opts.describe(evt, g) : "";
            var open = !!(view.popup && view.popup.visible);
            if (!t && (title || (g && hasPopup(g)))) t = (title || nameOf(g) || "Unnamed feature") + (open ? ". Details are in the popup." : " selected.");
            say(t || "Nothing in the ring. Move the map so a road or marker sits in the ring, then press Enter.");
            busy = false;
          };
          settled.then(function () { setTimeout(report, 300); });
        }, function (e) { busy = false; console.warn("map-keys", e); });
      };

      // a page mode gets the key first, on the way down to the map, so the ArcGIS tools never see it
      if (opts.keys) root.addEventListener("keydown", function (e) {
        if (e.target !== surface || e.altKey || e.ctrlKey || e.metaKey) return;
        var took = false; try { took = opts.keys(e) === true; } catch (err) { console.warn("map-keys keys", err); }
        if (took) { show(true); e.preventDefault(); e.stopPropagation(); }
      }, true);
      surface.addEventListener("keydown", function (e) {
        if (e.target !== surface || e.altKey || e.ctrlKey || e.metaKey) return;
        show(true);
        if (e.key === "Enter") { e.preventDefault(); select(); }
        else if (e.key === "Escape" && view.popup && view.popup.visible) { e.preventDefault(); view.closePopup(); say("Popup closed."); }
      });
      attach.views.push(view);
    });
    return api;
  }
  attach.views = [];   // for the console and for tests
  window.mapKeys = attach;
})();
