/* STQC Admin – service worker: powiadomienia z dekodera (Web Push) i praca bez sieci. Każde powiadomienie
 * jest widoczne (iPhone nie pozwala na ciche) i od razu trafia do historii w aplikacji. */
"use strict";
self.STQC_DB = "stqc-admin";               // osobna pamięć – nie miesza się z aplikacją drużyny
importScripts("../common.js", "store.js");

var CACHE = "stqc-admin-" + STQC.VERSION + "-1";
var SHARED = ["../common.js", "../phonecode.js"];
var FILES = SHARED.concat(["./", "index.html", "admin.css", "admin.js", "store.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/apple-touch-icon.png", "icons/badge-72.png"]);
var SCOPE = new URL("./", self.registration.scope).pathname;
SHARED = SHARED.map(function (f) { return new URL(f, self.registration.scope).pathname; });

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("stqc-admin-") === 0 && k !== CACHE; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Najpierw sieć (zawsze najnowsza wersja), bez sieci – kopia z pamięci (historia działa offline). */
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf(SCOPE) !== 0 && SHARED.indexOf(url.pathname) < 0) return;
  e.respondWith(fetch(req, { cache: "no-cache" }).then(function (res) {
    if (res && res.ok && res.type === "basic") {
      var copy = res.clone();
      var key = req.mode === "navigate" ? "./" : req;
      caches.open(CACHE).then(function (c) { return c.put(key, copy); }).catch(function () {});
    }
    return res;
  }).catch(function () {
    return caches.match(req.mode === "navigate" ? "./" : req, { ignoreSearch: req.mode === "navigate" })
      .then(function (r) { return r || caches.match("./"); });
  }));
});

function tell(msg) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    list.forEach(function (c) { try { c.postMessage(msg); } catch (e) { /* zamknięte okno */ } });
  });
}

self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: "STQC Admin", body: e.data ? e.data.text() : "" }; }
  var ev = d.e && typeof d.e === "object" ? d.e : null;
  var bad = ev && (ev.k === "prob" || ev.k === "err" || (ev.k === "sys" && ev.lvl === "warn"));
  var alarm = ev && ev.k === "call" && !ev.test;
  var opts = {
    body: d.body || "", tag: d.tag || "adm-" + Date.now(), data: { id: (ev && ev.id) || d.id || "" },
    icon: "icons/icon-192.png", badge: "icons/badge-72.png", timestamp: Date.now(), renotify: true,
    vibrate: alarm ? [600, 250, 600] : bad ? [300, 150, 300] : [150]
  };
  var jobs = [self.registration.showNotification(d.title || "STQC Admin", opts)];
  if (ev) jobs.push(ADM.addEvents([ev]));
  if ((bad || alarm) && self.navigator.setAppBadge) jobs.push(self.navigator.setAppBadge(1));
  jobs.push(STQC.gotPush(d.tag));
  e.waitUntil(Promise.all(jobs.map(function (p) { return Promise.resolve(p).catch(function () {}); }))
    .then(function () { return tell({ type: "push", id: opts.data.id, tag: opts.tag }); }));
});

self.addEventListener("notificationclick", function (e) {
  var id = ((e.notification && e.notification.data) || {}).id || "";
  e.notification.close();
  var url = new URL(id ? "./?e=" + encodeURIComponent(id) : "./", self.registration.scope).href;
  e.waitUntil((async function () {
    var wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (var i = 0; i < wins.length; i++) {
      try {
        wins[i].postMessage({ type: "open", id: id });
        await wins[i].focus();
        return;
      } catch (err) { /* spróbuj otworzyć nowe okno */ }
    }
    if (self.clients.openWindow) await self.clients.openWindow(url);
  })());
});

self.addEventListener("message", function (e) {
  if (e.data && e.data.type === "skipWaiting") self.skipWaiting();
});
