/* STQC Admin – zdarzenia z dekodera w pamięci telefonu (IndexedDB „stqc-admin”), wspólne dla strony
 * i service workera: powiadomienie zapisuje zdarzenie, zanim aplikacja zostanie otwarta. */
"use strict";
var ADM = (function () {
  var MAX = 300;
  var MAX_LINES = 150;

  function lineKey(x) { return (x && x.t) + "|" + (x && x.x); }

  /** Jedno zdarzenie do listy: korespondencja dokleja wypowiedzi, reszta – nowsza wersja zastępuje starszą. */
  function mergeOne(list, e) {
    if (!e || typeof e !== "object" || !e.id) return;
    var i = -1;
    for (var j = 0; j < list.length; j++) if (list[j].id === e.id) { i = j; break; }
    if (e.k === "tx") {
      var cur = i >= 0 ? list[i] : { id: e.id, k: "tx", aid: e.aid, title: e.title || "", ts: e.ts || 0, lines: [] };
      var lines = (cur.lines || []).slice(), have = {};
      lines.forEach(function (x) { have[lineKey(x)] = 1; });
      (e.lines || []).concat(e.add || []).forEach(function (x) {
        if (!x || !x.x || have[lineKey(x)]) return;
        have[lineKey(x)] = 1;
        lines.push(x);
      });
      lines.sort(function (a, b) { return (a.t || 0) - (b.t || 0); });
      cur.lines = lines.slice(-MAX_LINES);
      cur.ts = Math.max(cur.ts || 0, e.ts || 0);
      if (e.title) cur.title = e.title;
      if (i >= 0) list[i] = cur; else list.push(cur);
      return;
    }
    if (i >= 0) list[i] = Object.assign({}, list[i], e);
    else list.push(e);
  }

  function merge(list, evs) {
    list = Array.isArray(list) ? list.slice() : [];
    (evs || []).forEach(function (e) { mergeOne(list, e); });
    list.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return list.slice(0, MAX);
  }

  function addEvents(evs) { return STQC.kvUpdate("events", function (list) { return merge(list, evs); }); }
  function events() { return STQC.kvGet("events").then(function (l) { return Array.isArray(l) ? l : []; }); }
  function clearEvents() { return STQC.kvUpdate("events", function () { return []; }); }
  /** Stan dekodera: tylko nowszy zastępuje zapisany (nadrabianie nie cofa stanu). */
  function setStatus(s) {
    return STQC.kvUpdate("st", function (cur) { return cur && (cur.ts || 0) > (s.ts || 0) ? cur : s; });
  }
  function getStatus() { return STQC.kvGet("st"); }

  return { MAX: MAX, merge: merge, addEvents: addEvents, events: events, clearEvents: clearEvents,
    setStatus: setStatus, getStatus: getStatus };
})();
