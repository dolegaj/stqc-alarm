/* STQC Admin – panel administratora dekodera STQC na iPhone (aplikacja web z ekranu początkowego).
 * Kod administratora (osobny od kodu drużyny) -> własne tematy ntfy i klucz; ta sama kryptografia co aplikacja
 * drużyny (../common.js). Powiadomienia przychodzą Web Push prosto z dekodera, podgląd na żywo – przez ntfy.
 * Do dekodera pisze przez serwer odpowiedzi albo własny serwer ntfy (STQC.canSend). Gdy nie ma jak (quiet), telefon
 * łączy się kodem (../phonecode.js), stan dekoder wysyła sam co status.beat minut, a ustawienia są w programie. */
"use strict";
(function () {
  // ================================================================== środowisko
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var main = $("#main");
  var APP = "admin-1.2.0";
  var UA = navigator.userAgent;
  var IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var STANDALONE = (window.matchMedia && (matchMedia("(display-mode: standalone)").matches ||
    matchMedia("(display-mode: fullscreen)").matches)) || navigator.standalone === true;
  var IOS_NOT_SAFARI = IOS && /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Telegram/.test(UA);
  var PUSH_OK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  var CRYPTO_OK = !!(window.crypto && crypto.subtle && window.indexedDB);
  var LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round">' +
    '<path d="M20 20a17 17 0 0 0 0 24"/><path d="M44 20a17 17 0 0 1 0 24"/><path d="M12 13a27 27 0 0 0 0 38" opacity=".6"/>' +
    '<path d="M52 13a27 27 0 0 1 0 38" opacity=".6"/></g><circle cx="32" cy="32" r="8.5" fill="#fff"/>' +
    '<circle cx="32" cy="32" r="3.2" fill="#2b66e0"/></svg>';
  var SHARE_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="#4da3ff" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  var ADD_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="#e9edf3" stroke-width="2" stroke-linecap="round">' +
    '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
  var CH = [["zello", "📻", "Zello"], ["telegram", "✈️", "Telegram"], ["discord", "💬", "Discord"], ["webhook", "🔗", "Webhook"]];
  var FILTERS = [["all", "Wszystko"], ["alarms", "Alarmy"], ["tx", "Korespondencja"], ["prob", "Problemy"]];
  var ALARMS = { all: "wszystkie", units: "jednostki z bazy", mine: "tylko moja jednostka", off: "wyłączone" };
  var DEFAULT_PREFS = { alarms: "all", tests: false, tx: true, problems: true, sys: true };

  // ================================================================== stan
  var cfg = {}, events = [], status = null;
  var view = "", filter = "all", hashCode = "", hashServer = "", openId = "";
  var st = { connected: false, lastAct: 0, lastError: "", es: null, gen: 0, backoff: 2000, timer: 0,
    lastHello: 0, lastAsk: 0, lastLive: 0, waitingWelcome: 0, openAt: 0, mute: false };
  var seen = {}, seenQ = [];
  var queue = Promise.resolve();
  var pushState = { checked: false, sub: null, busy: false };
  var expanded = {};

  // ================================================================== pomocnicze
  async function reload() {
    try {
      cfg = await STQC.getCfg();
      events = await ADM.events();
      status = (await ADM.getStatus()) || null;
    } catch (e) { /* zostaw poprzedni stan */ }
  }
  function paired(c) { return !!(c && c.key && c.alarmTopic && c.respTopic && c.dev); }
  function prefs() { return Object.assign({}, DEFAULT_PREFS, cfg.prefs || {}); }
  function maxTs() { return events.reduce(function (m, e) { return Math.max(m, e.ts || 0); }, 0); }
  function msg(t, extra) { return Object.assign({ v: 1, t: t, dev: cfg.dev, n: cfg.name || "", app: APP }, extra || {}); }
  function canSend() { return STQC.canSend(cfg); }
  /** Aplikacja nie ma teraz jak napisać do dekodera: nie ma przez co albo ostatnia próba się nie udała. */
  function quiet() { return !canSend() || st.mute; }
  function mute(on) {
    if (st.mute === on) return;
    st.mute = on;
    renderAll();
  }
  function send(t, extra, ms) {
    return STQC.publish(cfg, msg(t, extra), ms)
      .then(function () { mute(false); }, function (e) { mute(true); throw e; });
  }
  /** Czy nowy stan powinien już być (gdy nie można o niego zapytać): przychodzi co status.beat minut; dekoder starszy
   *  niż 1.9.7 tego nie podaje – najrzadziej co 6 godzin. */
  function late() {
    return quiet() && !!status && Date.now() - (status.at || status.ts) * 1000 > (status.beat || 360) * 90e3 + 120e3;
  }
  function deviceName() {
    if (/iPad/.test(UA)) return "iPad";
    if (IOS) return "iPhone";
    if (/Android/.test(UA)) return "Android";
    return "przeglądarka";
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(ts) { var d = new Date(ts * 1000); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function when(ts) {
    if (!ts) return "";
    var d = new Date(ts * 1000), now = new Date();
    var day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
    if (ts >= day) return hhmm(ts);
    if (ts >= day - 86400) return "wczoraj " + hhmm(ts);
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + " " + hhmm(ts);
  }
  function ago(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 50) return "przed chwilą";
    if (sec < 3600) return Math.round(sec / 60) + " min temu";
    if (sec < 86400) return Math.round(sec / 3600) + " godz. temu";
    var d = Math.round(sec / 86400);
    return d + (d === 1 ? " dzień" : " dni") + " temu";
  }
  function dur(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    if (d) return d + (d === 1 ? " dzień " : " dni ") + h + " godz.";
    if (h) return h + " godz. " + m + " min";
    return m + " min";
  }
  function rel(t) {
    t = Math.max(0, Math.round(Number(t) || 0));
    return "+" + Math.floor(t / 60) + ":" + pad(t % 60);
  }
  function toast(text, bad) {
    var el = $("#toast");
    el.textContent = text;
    el.className = "on" + (bad ? " err" : "");
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { el.className = ""; }, bad ? 5000 : 3200);
  }
  function dialog(title, html, buttons) {
    var d = $("#dlg");
    $("#dlgT").textContent = title;
    $("#dlgB").innerHTML = html;
    var bs = $("#dlgBtns");
    bs.innerHTML = "";
    (buttons || [["OK", null, ""]]).forEach(function (b) {
      var el = document.createElement("button");
      el.className = "btn sm " + (b[2] || "");
      el.textContent = b[0];
      el.onclick = function () { d.close(); if (b[1]) b[1](); };
      bs.appendChild(el);
    });
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
  }
  function setHTML(el, html) { if (el && el.__h !== html) { el.__h = html; el.innerHTML = html; } }
  function header(sub, extra) {
    return '<div class="head"><div class="logo">' + LOGO + '</div><div class="grow"><h1>STQC Admin</h1>' +
      '<div class="sub" id="hSub">' + sub + "</div></div>" + (extra || "") + "</div>";
  }

  // ================================================================== start
  async function boot() {
    if (!CRYPTO_OK) {
      main.innerHTML = header("Panel administratora dekodera") + '<div class="card"><h2>Ta przeglądarka nie obsługuje aplikacji</h2>' +
        '<p class="muted">Otwórz stronę w Safari (iPhone) lub Chrome przez https://. Tryb prywatny może blokować zapis danych.</p></div>';
      return;
    }
    try {
      await reload();
      if (!cfg.dev) cfg = await STQC.patchCfg({ dev: STQC.randomHex(8) });
    } catch (e) {
      main.innerHTML = header("Panel administratora dekodera") + '<div class="card"><h2>Brak dostępu do pamięci</h2>' +
        '<p class="muted">Wyłącz tryb prywatny albo zezwól stronie na zapis danych i otwórz ją ponownie.</p></div>';
      return;
    }
    registerSW();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    var h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
    hashCode = STQC.normalize(h.get("a") || q.get("a") || "");
    hashServer = h.get("s") || "";
    openId = q.get("e") || "";
    if (hashCode && paired(cfg) && STQC.normalize(cfg.code) === hashCode) history.replaceState(null, "", location.pathname);
    route();
    if (paired(cfg)) {
      connect("start");
      syncPush();
    }
    setInterval(tick, 5000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", function (e) { if (e.persisted) onVisible(); });
    window.addEventListener("online", function () { if (paired(cfg)) connect("online"); });
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", onSwMessage);
    clearBadge();
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
      .then(function (r) { r.update().catch(function () {}); })
      .catch(function (e) { console.warn("service worker:", e); });
  }
  function clearBadge() { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(function () {}); }

  function route() {
    if (paired(cfg) && !(hashCode && hashCode !== STQC.normalize(cfg.code))) return showHome();
    var browser = false;
    try { browser = !!sessionStorage.getItem("stqc-admin-browser"); } catch (e) { /* bez sessionStorage */ }
    if (!STANDALONE && !browser && IOS) return showInstall();
    showPair();
  }

  // ================================================================== instalacja (iPhone)
  function codeBox() {
    if (hashCode.length !== 10) return "";
    var f = STQC.format(hashCode);
    return '<div class="codebox"><div style="flex:1"><small class="muted">Kod administratora</small><br><b class="mono">' + f +
      '</b></div><button class="btn sm sec" data-act="copyCode" data-code="' + f + '">📋 Kopiuj</button></div>';
  }
  function showInstall() {
    view = "install";
    main.innerHTML = header("Panel administratora dekodera") +
      '<div class="card"><h2>Zainstaluj STQC Admin na iPhonie</h2>' +
      '<p class="muted">Powiadomienia (alarmy, „Zello nie działa”, błędy, korespondencja AI) przyjdą tylko do aplikacji ' +
      "z ekranu początkowego – także na zablokowanym ekranie:</p>" +
      '<ol class="steps">' +
      "<li><div>Stuknij <b>Udostępnij</b> <span class=\"ico\">" + SHARE_ICO + "</span> na pasku Safari.</div></li>" +
      "<li><div>Wybierz <b>„Do ekranu początkowego”</b> <span class=\"ico\">" + ADD_ICO + "</span> i stuknij <b>Dodaj</b>.</div></li>" +
      "<li><div>Uruchom <b>STQC Admin</b> (niebieska ikona) z ekranu początkowego.</div></li>" +
      "<li><div>Wklej <b>kod administratora</b> i stuknij <b>Włącz powiadomienia</b>.</div></li>" +
      "</ol>" + codeBox() +
      '<p class="hint">Najpierw skopiuj kod – aplikacja na ekranie początkowym ma osobną pamięć i poprosi o niego.</p></div>' +
      (IOS_NOT_SAFARI ? '<div class="note">⚠ Ta strona jest otwarta poza Safari. Otwórz ją w <b>Safari</b> ' +
        "(np. w Telegramie: ⋯ → „Otwórz w Safari”).</div>" : "") +
      '<div class="note blue">Wymagany iOS 16.4 lub nowszy. To osobna aplikacja od „STQC Alarm” drużyny – ' +
      "obie mogą być na jednym telefonie.</div>" +
      '<button class="btn ghost" data-act="browser" style="margin-top:14px">Kontynuuj w przeglądarce (bez powiadomień)</button>';
  }

  // ================================================================== parowanie
  function showPair() {
    view = "pair";
    var code = hashCode.length === 10 ? STQC.format(hashCode) : (cfg.code ? STQC.format(cfg.code) : "");
    var canPaste = !!(navigator.clipboard && navigator.clipboard.readText);
    main.innerHTML = header("Panel administratora dekodera") +
      '<div class="card"><form id="pairForm" autocomplete="off">' +
      '<label class="lbl" for="pCode">1. Kod administratora</label>' +
      '<div class="row"><input id="pCode" class="code" type="text" autocapitalize="characters" autocorrect="off" ' +
      'spellcheck="false" placeholder="np. 7KQ2M-9XA4T" value="' + esc(code) + '">' +
      (canPaste ? '<button type="button" class="btn sm sec" style="flex:none" data-act="paste">📋 Wklej</button>' : "") + "</div>" +
      '<p class="hint">W programie STQC Decoder: <b>Drużyna → Panel administratora</b> (to nie jest kod drużyny).</p>' +
      '<label class="lbl" for="pName">2. Nazwa tego telefonu</label>' +
      '<input id="pName" type="text" autocapitalize="sentences" maxlength="40" placeholder="np. iPhone Kuby" value="' +
      esc(cfg.name || "") + '">' +
      '<p class="hint" data-act="adv" style="cursor:pointer;margin-top:14px">▸ Serwer (zaawansowane)</p>' +
      '<input id="pServer" type="url" placeholder="https://ntfy.sh" hidden value="' +
      esc(hashServer || cfg.server || STQC.DEFAULT_SERVER) + '">' +
      '<button class="btn" type="submit" id="pBtn" style="margin-top:20px">Połącz z dekoderem</button>' +
      '<p id="pStatus" class="muted" style="min-height:1.4em"></p></form></div>' +
      '<p class="hint">Wszystko jest szyfrowane kluczem z kodu administratora – serwer ntfy.sh i druhowie z kodem ' +
      "drużyny nie odczytają treści.</p>";
    $("#pairForm").addEventListener("submit", function (e) { e.preventDefault(); pair(); });
  }

  var UNLINKED = { lastId: "", linkedAt: 0, vapid: "", pushSentAt: 0, pushOkAt: 0, pushEndpoint: "", pushVapid: "", pushMark: "",
    ver: "", bot: "", w: null, heardAt: 0, recode: false, noPush: false, mbox: "" };

  async function pair() {
    var stEl = $("#pStatus"), btn = $("#pBtn");
    var norm = STQC.normalize($("#pCode").value);
    var name = $("#pName").value.trim().replace(/\s+/g, " ").slice(0, 40) || deviceName();
    var server = STQC.base($("#pServer").value);
    if (norm.length !== 10) {
      stEl.textContent = "Kod ma 10 znaków (np. 7KQ2M-9XA4T).";
      return;
    }
    btn.disabled = true;
    stEl.textContent = "Łączę…";
    try {
      var k = await STQC.derive(norm);
      cfg = await STQC.patchCfg(Object.assign({ code: norm, alarmTopic: k.alarmTopic, respTopic: k.respTopic, key: k.key,
        server: server, name: name, pairedAt: Date.now() }, UNLINKED));
      if (cfg.prevCode && cfg.prevCode !== norm) await ADM.clearEvents();
      cfg = await STQC.patchCfg({ prevCode: norm });
      await reload();
      hashCode = "";
      history.replaceState(null, "", location.pathname);
      Object.assign(st, { waitingWelcome: Date.now(), mute: false, lastHello: 0, askedAt: 0 });
      showHome();
      connect("pair");
      syncPush();
    } catch (e) {
      stEl.textContent = "Nie udało się: " + (e && e.message || e);
      btn.disabled = false;
    }
  }

  // ================================================================== ekran główny
  function showHome() {
    view = "home";
    main.innerHTML = header('<span class="dot wait" id="hDot"></span><span id="hConn">łączę…</span>',
      '<button class="iconbtn" data-act="refresh" aria-label="Odśwież">⟳</button>') +
      '<div id="hWarn"></div><div id="hPush"></div><div id="hStatus"></div>' +
      '<div class="chips" id="hChips"></div><div id="hList"></div><div id="hMore"></div>' +
      '<p class="foot" id="hFoot"></p>';
    renderAll();
  }

  function renderAll() {
    if (view !== "home") return;
    renderConn();
    renderWarn();
    renderPush();
    renderStatus();
    renderChips();
    renderList();
    renderMore();
    setHTML($("#hFoot"), "STQC Admin " + esc(APP.replace("admin-", "")) + " · " + esc(cfg.name || deviceName()) +
      (cfg.unit ? " · " + esc(cfg.unit) : "") + (status && status.ver ? " · dekoder " + esc(status.ver) : ""));
    if (openId) {
      var id = openId;
      openId = "";
      setTimeout(function () { focusEvent(id); }, 60);
    }
  }

  function renderConn() {
    var dot = $("#hDot"), c = $("#hConn");
    if (!dot || !c) return;
    if (st.connected) {
      dot.className = "dot ok";
      c.textContent = "na żywo" + (cfg.unit ? " · " + cfg.unit : "");
    } else {
      dot.className = "dot " + (st.es || st.timer ? "wait" : "");
      c.textContent = st.lastError || "łączę…";
    }
  }

  function renderWarn() {
    var html = "", now = Date.now();
    if (quiet()) {
      if (late() && st.connected && now - st.openAt > 5000 && !STQC.needCode(cfg, activeSub())) {
        html = '<div class="note red">Od ' + esc(when(status.at || status.ts)) + " nie ma nowego stanu dekodera" +
          (status.beat ? ", a powinien przychodzić co " + esc(status.beat) + " min" : "") + ". Komputer wyłączony, brak internetu, " +
          "program zamknięty, zmieniony kod administratora albo wyczerpany dzienny limit serwera ntfy.sh.</div>";
      }
    } else if (st.waitingWelcome && !cfg.linkedAt && now - st.waitingWelcome > 25000) {
      html = '<div class="note red">Dekoder nie odpowiada. Sprawdź, czy program STQC Decoder działa i czy w ' +
        "<b>Drużyna → Panel administratora</b> jest włączony panel i ten sam kod.</div>";
    } else if (cfg.linkedAt && st.connected && st.askedAt && now - st.askedAt > 20000 &&
        (!status || st.askedAt - (status.at || status.ts) * 1000 > 60000)) {    // ostatni stan jest sprzed pytania
      html = '<div class="note red">Dekoder nie odpowiada' + (status ? " – ostatni stan " + esc(ago(now / 1000 - status.ts)) : "") +
        ". Komputer wyłączony, brak internetu, program zamknięty albo w programie zmieniono kod administratora " +
        "(wtedy odłącz ten telefon i połącz nowym kodem).</div>";
    }
    var last = events.filter(function (e) { return e.k === "sys"; })[0];
    if (last && last.id && /stop/.test(last.id) && (!status || (status.ts || 0) < (last.ts || 0))) {
      html += '<div class="note red">⏹ Dekoder zamknięty ' + esc(when(last.ts)) + " – alarmy nie są odbierane.</div>";
    }
    setHTML($("#hWarn"), html);
  }

  /** Subskrypcja powiadomień tej aplikacji, o ile telefon na nie pozwala i jest założona na klucz tego dekodera. */
  function activeSub() {
    return PUSH_OK && Notification.permission === "granted" && (!cfg.vapid || !cfg.pushVapid || cfg.pushVapid === cfg.vapid) ?
      pushState.sub : null;
  }
  function pushEnabled() { return STQC.known(cfg, activeSub()); }
  function askCard(title, sub, extra) {
    return '<div class="card bad"><h2>🔔 ' + title + '</h2><p class="muted">' + sub + "</p>" +
      '<button class="btn" data-act="push" style="margin-top:10px"' + (cfg.vapid && !pushState.busy ? "" : " disabled") + ">" +
      (cfg.vapid ? "Włącz powiadomienia" : "Czekam na dekoder…") + "</button>" + (extra || "") + "</div>";
  }
  /** Kod, który przeniesie do dekodera nazwę telefonu, jego ustawienia i adres powiadomień. */
  function codeCard(sub) {
    var o = msg("pair", { prefs: cfg.prefs || undefined });
    if (sub) o.sub = { endpoint: sub.endpoint, keys: sub.toJSON().keys };
    var code = PhoneCode.text(cfg.key, o, renderPush), lost = cfg.linkedAt && !cfg.recode;
    return code && PhoneCode.card({ code: code, bot: cfg.bot, later: cfg.recode,
      title: lost ? "Dekoder nie ma adresu powiadomień tego telefonu" : cfg.recode ? "Przekaż nowy kod do dekodera" :
        (sub ? "Krok 2 z 2: przekaż" : "Przekaż") + " kod do dekodera",
      why: lost ? "Telefon usunięto w programie albo dostał nowy adres. Bez nowego kodu powiadomienia nie przyjdą." :
        cfg.recode ? "Nowa nazwa telefonu dotrze do dekodera razem z tym kodem." :
        "Z tego kodu dekoder dowie się, " + (sub ? "dokąd wysyłać powiadomienia." : "że ma wysyłać stan i zdarzenia na ten telefon."),
      where: "Skopiuj kod i wklej go w programie na komputerze: <b>Drużyna → Panel administratora → „Kod z iPhone'a”</b>. " +
        "Na komputer przeniesiesz go np. mailem albo Messengerem." });
  }
  var ASK_WHY = "Alarmy, „Zello nie działa”, błędy i korespondencja AI przyjdą także przy zamkniętej aplikacji.";
  /** Łączenie, gdy aplikacja nie może nic wysłać: sygnał z dekodera → zgoda na powiadomienia → kod → połączony. */
  function linkHtml(ask) {
    var sub = activeSub();
    if (!cfg.vapid) {
      return PhoneCode.waiting(cfg.pairedAt || 0, ["w <b>Drużyna → Panel administratora</b> jest włączony panel administratora i ten sam kod."]);
    }
    if (PUSH_OK && !pushState.checked) return "";
    if (ask && !cfg.linkedAt && !cfg.noPush) {
      return askCard("Krok 1 z 2: powiadomienia", ASK_WHY,
        '<button class="btn ghost" data-act="noPush">Bez powiadomień – sam podgląd</button>');
    }
    if (STQC.needCode(cfg, sub)) return codeCard(sub);
    if (!canSend() && !cfg.w && !(sub ? STQC.known(cfg, sub) : cfg.linkedAt)) return PhoneCode.oldDecoder(esc(cfg.ver));
    return ask ? askCard("Włącz powiadomienia", ASK_WHY) : "";
  }
  function renderPush() {
    var ask = PUSH_OK && pushState.checked && !activeSub() && Notification.permission !== "denied";
    var html = quiet() ? linkHtml(ask) : ask ? askCard("Włącz powiadomienia", ASK_WHY) : "";
    if (PUSH_OK && Notification.permission === "denied") {
      html += '<div class="note">Powiadomienia są wyłączone w ustawieniach telefonu: <b>Ustawienia → Powiadomienia → ' +
        "STQC Admin</b>.</div>";
    } else if (!PUSH_OK && IOS && !STANDALONE) {
      html += '<div class="card bad"><h2>📲 Zainstaluj na ekranie początkowym</h2>' +
        '<p class="muted">W przeglądarce iPhone nie pokaże powiadomień. Dodaj STQC Admin do ekranu początkowego.</p>' +
        '<button class="btn" data-act="howInstall" style="margin-top:10px">Jak to zrobić?</button></div>';
    }
    setHTML($("#hPush"), html);
  }

  // ------------------------------------------------------------------ stan dekodera
  function row(ic, title, sub, badge, cls) {
    return '<div class="check"><div class="ic">' + ic + '</div><div class="ct"><b>' + title + "</b>" +
      (sub ? "<small>" + sub + "</small>" : "") + "</div>" +
      (badge ? '<span class="st ' + (cls || "") + '">' + badge + "</span>" : "") + "</div>";
  }
  function chRow(s, c) {
    var x = (s.ch || {})[c[0]] || {};
    if (!x.on && !x.i && c[0] !== "zello" && c[0] !== "telegram") return "";
    var sub = [];
    if (c[0] === "zello" && s.zello) {
      var z = s.zello;
      if (z.on) sub.push(z.mode === "bridge" ? "przez Zello Bridge" + (z.dev ? " (" + esc(z.dev) + ")" : "") :
        "własne konto" + (z.dev ? " · kanał " + esc(z.dev) : ""));
      if (z.steps) sub.push('<span class="chain">' + z.steps.map(function (x) {
        return '<i class="' + (x[1] === true ? "ok" : x[1] === false ? "bad" : "") + '"></i><b>' + esc(x[0]) + "</b> " + esc(x[2]);
      }).join("<br>") + "</span>");
      else if (z.on && z.mode === "bridge" && z.br != null) sub.push(z.br ? "program Zello Bridge działa" : "program Zello Bridge NIE odpowiada");
      if (z.on && z.br === false && z.why) sub.push('<span class="bad">' + esc(z.why) + "</span>");
      else if (z.relay) sub.push(z.relay.on ? "radio przekazywane · opóźnienie ok. " + esc(z.relay.ms) + " ms" : "radio NIE jest przekazywane");
    }
    if (x.i) sub.push((x.ok ? "ostatnio: " : "błąd: ") + esc(x.i) + (x.ts ? " · " + esc(when(x.ts)) : ""));
    var on = c[0] === "zello" ? s.zello && s.zello.on : x.on;
    var bad = x.ok === false || (c[0] === "zello" && s.zello && s.zello.br === false) ||
      (c[0] === "zello" && s.zello && s.zello.relay && !s.zello.relay.on);
    var badge = !on ? "wyłączone" : bad ? "nie działa" : "działa";
    return row(c[1], c[2], sub.join("<br>"), badge, !on ? "off" : bad ? "bad" : "ok");
  }
  function renderStatus() {
    var s = status, el = $("#hStatus");
    if (!el) return;
    if (!s) {
      setHTML(el, paired(cfg) && (!quiet() || cfg.linkedAt) ?
        '<div class="card"><p class="muted">Czekam na stan dekodera…</p></div>' : "");
      return;
    }
    var html = "";
    var pr = s.pr || [];
    if (pr.length) {
      html += '<div class="card bad"><h2>Problemy (' + pr.length + ")</h2>" + pr.map(function (p) {
        return '<div class="pr-row"><span>' + (p.lvl === "error" ? "🔴" : "⚠️") + "</span><div><b>" + esc(p.title) +
          "</b><small>" + esc(p.msg) + " · od " + esc(when(p.since)) + "</small></div></div>";
      }).join("") + "</div>";
    }
    var at = s.at || s.ts || 0, age = Date.now() / 1000 - at, fresh = quiet() ? !late() : age < 7200;
    var src = s.src || {}, ph = s.ph || {}, ai = s.ai || {};
    var rows = "";
    rows += row("🖥", "Dekoder", "wersja " + esc(s.ver) + " · działa od " + esc(dur(s.up)) +
      (s.calls != null ? " · selekty (24 h): " + esc(s.calls) : "") +
      (s.last && s.last.title ? "<br>ostatni: " + esc(s.last.title) + " · " + esc(when(s.last.ts)) : ""),
      fresh ? "działa" : "?", fresh ? "ok" : "");
    rows += row("🎙", "Wejście audio (radio)", (src.err ? esc(src.err) : esc(src.name || "")) +
      (s.rx != null ? "<br>ostatnio na kanale: " + esc(ago(s.rx)) : "") +
      (src.noise != null ? " · szum " + esc(src.noise) + " dB" : ""), src.ok ? "działa" : "nie działa", src.ok ? "ok" : "bad");
    CH.forEach(function (c) { rows += chRow(s, c); });
    rows += row("📱", "Telefony drużyny", ph.on ? (ph.n || 0) + " z aplikacją" + (ph.err ? "<br>błąd: " + esc(ph.err) : "") : "",
      ph.on ? (ph.err ? "nie działa" : "działa") : "wyłączone", ph.on ? (ph.err ? "bad" : "ok") : "off");
    var aiBad = ai.on && (ai.lib === false || !!ai.err);
    rows += row("🤖", "AI – korespondencja", ai.on ? (ai.lib === false ? "brak biblioteki faster-whisper – zainstaluj dekoder ponownie" :
      (ai.model ? "model " + esc(ai.model) : "model wczyta się przy pierwszym nagraniu") +
      (ai.q ? " · w kolejce: " + esc(ai.q) : "") + (ai.err ? "<br>błąd: " + esc(ai.err) : "")) : "",
      !ai.on ? "wyłączone" : aiBad ? "nie działa" : "działa", !ai.on ? "off" : aiBad ? "bad" : "ok");
    if (s.q) rows += row("📨", "Serwer ntfy.sh – wiadomości dziś", esc(s.q.all) + " z ok. 250 na dobę · panel: " + esc(s.q.adm), "", "");
    html += '<div class="card">' + rows + '<div class="age">Stan z ' + esc(when(at)) + " (" + esc(ago(age)) + ")" +
      (quiet() && !late() && s.beat ? " · następny najpóźniej o " + esc(hhmm(at + s.beat * 60)) : "") + "</div></div>";
    setHTML(el, html);
  }

  // ------------------------------------------------------------------ oś czasu
  function inFilter(e, f) {
    if (f === "alarms") return e.k === "call" || e.k === "inc";
    if (f === "tx") return e.k === "tx";
    if (f === "prob") return e.k === "prob" || e.k === "ok" || e.k === "err" || e.k === "sys";
    return true;
  }
  function renderChips() {
    setHTML($("#hChips"), FILTERS.map(function (f) {
      var n = f[0] === "all" ? 0 : events.filter(function (e) { return inFilter(e, f[0]); }).length;
      return '<button class="chip' + (filter === f[0] ? " on" : "") + '" data-act="filter" data-f="' + f[0] + '">' + f[1] +
        (n ? '<span class="n">' + n + "</span>" : "") + "</button>";
    }).join(""));
  }
  function callIcon(e) {
    if (e.cat === "test" || e.cat === "test_mine") return "🧪";
    if (e.cat === "unclear" || e.cat === "uncertain" || e.st === "uncertain") return "❓";
    if (e.cat === "unknown") return "❔";
    if (e.cat === "response") return "↩️";
    return "🚨";
  }
  function lineHtml(x) {
    var who = x.f || x.to ? esc(x.f || "?") + " → " + esc(x.to || "?") : x.sp === "psk" ? "dyspozytor" : "";
    return '<div class="line' + (x.sp === "psk" ? " psk" : "") + '"><span class="lt">' + esc(rel(x.t)) + '</span><span class="lx">' +
      (who ? '<span class="who">' + (x.sp === "psk" ? "📡 " : x.sp === "unit" ? "🚒 " : "") + who + "</span>" : "") +
      esc(x.x) + "</span></div>";
  }
  function evHtml(e) {
    var top = function (t, extra) {
      return '<div class="top"><span class="t">' + t + '</span><span class="when">' + esc(when(e.ts)) + "</span></div>" + (extra || "");
    };
    var id = ' id="ev-' + esc(e.id) + '"';
    if (e.k === "call") {
      var tags = (e.pre ? '<span class="tag pre">🔊 ' + esc(e.pre) + "</span>" : "") + (e.sent || []).map(function (x) {
        var label = { zello: "Zello", telegram: "Telegram", discord: "Discord", webhook: "Webhook" }[x.c] || x.c;
        return '<span class="tag ' + (x.ok ? "ok" : "bad") + '" title="' + esc(x.i) + '">' + (x.ok ? "✓ " : "✗ ") + esc(label) + "</span>";
      }).join("");
      var cls = e.cat === "test" || e.cat === "test_mine" ? " test" : e.cat === "unknown" || e.cat === "unclear" ? " unk" : "";
      return '<div class="ev call' + cls + '"' + id + ">" + top(callIcon(e) + " " + esc(e.title || e.key)) +
        '<div class="meta">' + esc(e.catl || "") + (e.key ? " · kod " + esc(String(e.key).replace(/-/g, " ")) : "") +
        (e.st === "uncertain" ? " · niepewny odbiór" : "") + "</div>" + (tags ? '<div class="tags">' + tags + "</div>" : "") + "</div>";
    }
    if (e.k === "tx") {
      var lines = e.lines || [], all = expanded[e.id], shown = all ? lines : lines.slice(-6);
      return '<div class="ev tx"' + id + ">" + top("📝 " + esc(e.title || "Korespondencja")) +
        '<div class="lines">' + shown.map(lineHtml).join("") + "</div>" +
        (lines.length > 6 ? '<button class="more" data-act="expand" data-id="' + esc(e.id) + '">' +
          (all ? "Pokaż mniej" : "Pokaż wszystko (" + lines.length + ")") + "</button>" : "") + "</div>";
    }
    if (e.k === "inc") {
      var map = e.lat != null && e.lon != null ? '<a class="btn sm sec navb" target="_blank" rel="noopener" href="https://maps.apple.com/?ll=' +
        encodeURIComponent(e.lat + "," + e.lon) + "&q=" + encodeURIComponent(e.loc || "Zdarzenie") + '">🗺 Mapa</a>' : "";
      return '<div class="ev inc"' + id + ">" + top("📍 " + esc(e.loc || e.ty || "Zdarzenie")) +
        '<div class="meta">' + esc(e.u || "") + (e.ty ? " · " + esc((e.ic || "") + " " + e.ty) : "") +
        (e.stl ? " · " + esc(e.stl) : "") + "</div>" +
        (e.crew ? '<div class="msg">Załoga: ' + esc(e.crew) + "</div>" : "") +
        ((e.det || []).length ? '<div class="msg">' + (e.det || []).map(esc).join(" · ") + "</div>" : "") +
        (e.q ? '<div class="msg">„' + esc(e.q) + "”</div>" : "") + map + "</div>";
    }
    if (e.k === "prob") {
      return '<div class="ev prob' + (e.lvl === "error" ? "" : " warn") + '"' + id + ">" +
        top((e.lvl === "error" ? "🔴 " : "⚠️ ") + esc(e.title)) + (e.msg ? '<div class="msg">' + esc(e.msg) + "</div>" : "") + "</div>";
    }
    if (e.k === "ok") {
      return '<div class="ev ok"' + id + ">" + top("✅ " + esc(e.title)) +
        '<div class="msg">' + esc(e.mins ? "Problem trwał ok. " + e.mins + " min" : "") + (e.msg ? (e.mins ? " · " : "") + esc(e.msg) : "") +
        "</div></div>";
    }
    if (e.k === "err") {
      return '<div class="ev err"' + id + ">" + top("⚠️ Błąd w dekoderze") + '<div class="msg">' + esc(e.msg) + "</div></div>";
    }
    if (e.k === "sys") {
      var ic = e.ic || (/stop/.test(e.id) ? "⏹" : e.lvl === "warn" ? "⚠️" : "▶️");
      return '<div class="ev sys"' + id + ">" + top(ic + " " + esc(e.msg)) + "</div>";
    }
    return "";
  }
  function renderList() {
    var el = $("#hList");
    if (!el) return;
    var list = events.filter(function (e) { return inFilter(e, filter); });
    if (!list.length) {
      setHTML(el, '<div class="empty">' + (paired(cfg) ? (filter === "all" ? "Jeszcze nic się nie wydarzyło – tu pojawią się " +
        "selekty, korespondencja AI i problemy." : "Brak zdarzeń w tym widoku.") : "") + "</div>");
      return;
    }
    setHTML(el, list.slice(0, 150).map(evHtml).join(""));
  }
  function focusEvent(id) {
    var el = document.getElementById("ev-" + id);
    if (!el && filter !== "all") {
      filter = "all";
      renderChips();
      renderList();
      el = document.getElementById("ev-" + id);
    }
    if (!el) return;
    if (el.classList.contains("tx")) expanded[id] = true;
    renderList();
    el = document.getElementById("ev-" + id);
    el.scrollIntoView({ block: "start", behavior: "smooth" });
    el.classList.remove("hl");
    void el.offsetWidth;
    el.classList.add("hl");
  }

  // ------------------------------------------------------------------ ustawienia powiadomień i telefonu
  function renderMore() {
    var el = $("#hMore");
    var p = prefs(), rev = JSON.stringify([p, cfg.name, canSend(), !!cfg.linkedAt]);
    if (!el || el.__rev === rev) return;
    el.__rev = rev;
    var phone = '<button class="btn sec" data-act="rename">✏️ Nazwa telefonu: ' + esc(cfg.name || deviceName()) + "</button>" +
      '<button class="btn ghost" data-act="clear">Wyczyść historię na tym telefonie</button>' +
      '<button class="btn danger" data-act="unpair">Odłącz ten telefon</button></div></div>';
    if (!canSend()) {
      var yes = function (k) { return "<b>" + (p[k] ? "tak" : "nie") + "</b>"; };
      el.innerHTML = (cfg.linkedAt ? '<div class="card" style="margin-top:22px"><h2>Powiadomienia na tym telefonie</h2>' +
        '<p class="muted">Selekty: <b>' + ALARMS[p.alarms] + "</b><br>Testy selektu: " + yes("tests") + "<br>Korespondencja AI: " +
        yes("tx") + "<br>Problemy i powrót do normy: " + yes("problems") + "<br>Start i zamknięcie dekodera: " + yes("sys") + "</p>" +
        '<p class="hint">Zmienisz to w programie dekodera: <b>Drużyna → Panel administratora</b> → „Co przychodzi” przy tym ' +
        "telefonie. Tam jest też przycisk „Testowe powiadomienie”. Korespondencja AI trafia do aplikacji razem z powiadomieniami " +
        "o niej.</p></div>" : "") + '<div class="card" style="margin-top:22px"><div class="stack">' + phone;
      return;
    }
    var opt = function (v, t) {
      return '<label><input type="radio" name="pAl" value="' + v + '"' + (p.alarms === v ? " checked" : "") + "><span>" + t + "</span></label>";
    };
    var chk = function (k, t, sub) {
      return '<label class="chk"><input type="checkbox" data-pref="' + k + '"' + (p[k] ? " checked" : "") + "><span>" + t +
        (sub ? "<small>" + sub + "</small>" : "") + "</span></label>";
    };
    el.innerHTML = '<div class="card" style="margin-top:22px"><h2>Powiadomienia na tym telefonie</h2>' +
      '<label class="lbl">Selekty</label><div class="seg">' + opt("all", "Wszystkie") + opt("units", "Jednostki z bazy") +
      opt("mine", "Tylko moja") + opt("off", "Wyłączone") + "</div>" +
      '<div style="margin-top:10px">' + chk("tests", "Testy selektu", "codzienne próby syren") +
      chk("tx", "Korespondencja AI", "tekst rozmów po alarmie i miejsce zdarzenia") +
      chk("problems", "Problemy", "Zello / Telegram nie działa, wejście audio, błędy – i powrót do normy") +
      chk("sys", "Start i zamknięcie dekodera", "") + "</div>" +
      '<p class="hint">Podgląd w aplikacji pokazuje zawsze wszystko – to ustawienie dotyczy tylko powiadomień.</p></div>' +
      '<div class="card"><div class="stack">' +
      '<button class="btn sec" data-act="testPush">🔔 Wyślij powiadomienie testowe</button>' + phone;
    $$('input[name="pAl"], input[data-pref]', el).forEach(function (i) { i.addEventListener("change", savePrefs); });
  }
  async function savePrefs() {
    var p = prefs();
    var al = $('input[name="pAl"]:checked');
    if (al) p.alarms = al.value;
    $$("input[data-pref]").forEach(function (i) { p[i.getAttribute("data-pref")] = i.checked; });
    try {
      await send("prefs", { prefs: p });
      cfg = await STQC.patchCfg({ prefs: p });
      toast("Zapisano – dekoder wie, o czym powiadamiać");
    } catch (e) {
      toast("Nie zapisano – " + (e && e.message || e), true);
      $("#hMore").__rev = "";                           // na ekranie zostaje to, co wie dekoder
      renderMore();
    }
  }

  // ================================================================== połączenie z serwerem ntfy (SSE)
  function setConnected(on) {
    if (st.connected !== on) {
      st.connected = on;
      if (on) st.lastError = "";
      renderConn();
    }
  }
  function connect(why) {
    if (!paired(cfg)) return;
    clearTimeout(st.timer);
    st.timer = 0;
    if (st.es) { try { st.es.close(); } catch (e) { /* zamknięte */ } st.es = null; }
    var gen = ++st.gen;
    var since = cfg.lastId || "12h";
    var es;
    try {
      es = new EventSource(STQC.base(cfg.server) + "/" + cfg.alarmTopic + "/sse?since=" + encodeURIComponent(since));
    } catch (e) {
      st.lastError = String(e && e.message || e);
      scheduleReconnect(gen);
      return;
    }
    st.es = es;
    es.addEventListener("open", function (ev) {
      if (gen !== st.gen) return;
      st.lastAct = Date.now();
      if (!ev.data) return; // otwarcie po stronie przeglądarki; czekamy na „open” z serwera (wtedy już słucha)
      st.backoff = 2000;
      st.openAt = Date.now();
      setConnected(true);
      setTimeout(function () { if (gen === st.gen) catchUp(since); }, 2500);
      greet(true);
    });
    es.addEventListener("keepalive", function () {
      if (gen !== st.gen) return;
      st.lastAct = Date.now();
      setConnected(true);
    });
    es.onmessage = function (ev) {
      if (gen !== st.gen) return;
      st.lastAct = Date.now();
      setConnected(true);
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      enqueue(m, true);
    };
    es.onerror = function () {
      if (gen !== st.gen) return;
      st.lastError = navigator.onLine === false ? "brak internetu" : "serwer niedostępny – ponawiam";
      try { es.close(); } catch (e) { /* zamknięte */ }
      if (st.es === es) st.es = null;
      setConnected(false);
      scheduleReconnect(gen);
    };
  }
  function scheduleReconnect(gen) {
    clearTimeout(st.timer);
    st.timer = setTimeout(function () { st.timer = 0; if (gen === st.gen) connect("retry"); }, st.backoff);
    st.backoff = Math.min(st.backoff * 2, 60000);
  }
  async function catchUp(since) {
    try {
      var r = await fetch(STQC.base(cfg.server) + "/" + cfg.alarmTopic + "/json?poll=1&since=" + encodeURIComponent(since),
        { cache: "no-store" });
      if (!r.ok) return;
      (await r.text()).split("\n").forEach(function (line) {
        if (!line.trim()) return;
        try { enqueue(JSON.parse(line), false); } catch (e) { /* zła linia */ }
      });
    } catch (e) { /* przy następnym połączeniu */ }
  }
  function enqueue(m, live) {
    queue = queue.then(function () { return handleEvent(m, live); }).catch(function (e) { console.warn("wiadomość:", e); });
  }
  async function handleEvent(m, live) {
    if (!m || m.event !== "message" || (m.topic && m.topic !== cfg.alarmTopic)) return;
    var id = m.id || "";
    if (id) {
      if (live && id !== cfg.lastId) cfg = await STQC.patchCfg({ lastId: id });
      if (seen[id]) return;
      seen[id] = 1;
      seenQ.push(id);
      if (seenQ.length > 400) delete seen[seenQ.shift()];
    }
    var o = await STQC.decrypt(cfg.key, m.message || "");
    if (!o || typeof o !== "object") return;
    await onMessage(o, m.time || Math.floor(Date.now() / 1000));
  }
  var renderTimer = 0;
  function renderSoon() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () { renderTimer = 0; renderAll(); }, 120);
  }
  async function setStatus(s, srv) {
    if (status && (s.ts || 0) < (status.ts || 0)) return;
    s.at = srv;                                         // czas serwera ntfy – zegar komputera z radiem może się mylić
    status = s;
    await ADM.setStatus(s);
  }
  async function onMessage(o, srv) {
    var t = o.t;
    if (t === "beacon" || t === "st" || (t === "welcome" && o.dev === cfg.dev)) {
      var linked = cfg.linkedAt, recode = cfg.recode, key = cfg.vapid, could = canSend();
      cfg = await STQC.updateCfg(function (c) {
        STQC.heard(c, o, srv);
        if (t === "welcome") Object.assign(c, { linkedAt: Date.now(), recode: false, prefs: o.prefs || c.prefs });
        return c;
      });
      if (t === "st") await setStatus(o, srv);
      var opened = canSend() && !could;                 // jest już przez co pisać
      if (t === "welcome") {
        st.waitingWelcome = 0;
        if (!linked) toast("✅ Połączono z dekoderem" + (o.unit ? ": " + o.unit : ""));
        else if (recode) toast("✅ Dekoder ma nową nazwę telefonu");
      } else if (opened) {
        st.lastHello = 0;
        greet(true);
      } else if (owes()) greet(false);
      renderSoon();
      if (t === "welcome" || cfg.vapid !== key || opened) syncPush(o.push === false);
    } else if (t === "ev" && o.e) {
      if (o.st) await setStatus(o.st, srv);
      events = await ADM.addEvents([o.e]);
      renderSoon();
    } else if (t === "evs" && Array.isArray(o.list)) {
      events = await ADM.addEvents(o.list);
      renderSoon();
    }
  }

  /** Dekoder czegoś o telefonie nie wie albo ostatnia wiadomość do niego nie wyszła. */
  function owes() {
    var sub = activeSub();
    return !cfg.linkedAt || cfg.recode || st.mute || (!!sub && !STQC.known(cfg, sub));
  }
  /** Po połączeniu: „hello” (parowanie, nowe dane, co kilka godzin) albo prośba o stan; potem „live” co 2,5 min. */
  function greet(justConnected) {
    if (!canSend()) return;                             // dekoder sam mówi, co trzeba
    var now = Date.now();
    if (owes() || now - (cfg.helloAt || 0) > 6 * 3600e3) {
      if (now - st.lastHello > (justConnected ? 4000 : 120000)) hello().catch(function () {});
    } else if (now - st.lastAsk > 30000) ask().catch(function () {});
  }
  async function hello() {
    st.lastHello = st.lastAsk = st.lastLive = Date.now();
    await send("hello", { since: maxTs(), prefs: cfg.prefs || undefined });
    if (cfg.linkedAt) st.askedAt = Date.now();
    cfg = await STQC.patchCfg({ helloAt: Date.now() });
  }
  async function ask() {
    st.lastAsk = st.lastLive = Date.now();
    await send("st?", { since: maxTs() });
    st.askedAt = Date.now();
  }

  function tick() {
    if (!paired(cfg)) return;
    if (document.visibilityState === "visible") {
      if (st.es && st.lastAct && Date.now() - st.lastAct > 75000) connect("watchdog"); // ntfy: keepalive co 45 s
      else if (!st.es && !st.timer) connect("watchdog");
      if (canSend() && st.connected && cfg.linkedAt && Date.now() - st.lastLive > 150000) {
        st.lastLive = Date.now();
        send("live").catch(function () {}); // aplikacja otwarta – dekoder wysyła korespondencję na bieżąco
      }
      if (st.connected && owes()) greet(false);
    }
    renderConn();
    renderWarn();
    renderPush();
  }

  async function onVisible() {
    if (document.visibilityState !== "visible") return;
    await reload();
    clearBadge();
    if (!paired(cfg)) { if (view === "home") route(); return; }
    if (view !== "home") route();
    if (!st.connected || Date.now() - st.lastAct > 40000) connect("visible");
    else {
      catchUp(cfg.lastId || "10m");
      greet(false);
    }
    syncPush();
    renderAll();
  }

  async function onSwMessage(e) {
    var d = e.data || {};
    await reload();
    renderAll();
    if (d.type === "open" && d.id) focusEvent(d.id);
  }

  // ================================================================== powiadomienia (Web Push)
  function sameKey(buf, b64) {
    if (!buf) return true;
    var a = new Uint8Array(buf), b = STQC.b64uDecode(b64);
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  async function swReg() {
    if (!("serviceWorker" in navigator)) return null;
    try {
      return await Promise.race([navigator.serviceWorker.ready, sleep(10000).then(function () { return null; })]);
    } catch (e) { return null; }
  }
  /** Z dotknięcia przycisku (iPhone pyta o zgodę tylko w geście użytkownika). */
  function enablePush() {
    if (!PUSH_OK) { howInstall(); return; }
    if (!cfg.vapid) { toast("Czekam na klucz z dekodera – sprawdź, czy dekoder działa", true); return; }
    pushState.busy = true;
    renderPush();
    var p;
    try { p = Notification.requestPermission(); } catch (e) { p = null; }
    Promise.resolve(p || Notification.permission).then(async function (perm) {
      if (perm !== "granted") {
        pushState.busy = false;
        renderAll();
        dialog("Powiadomienia wyłączone", IOS ? "<p>Włącz je w <b>Ustawienia → Powiadomienia → STQC Admin</b>, a potem wróć do aplikacji.</p>" :
          "<p>Zezwól stronie na powiadomienia (ikona kłódki obok adresu → Powiadomienia).</p>");
        return;
      }
      try {
        await subscribePush(true);
      } catch (e) {                                     // jest zgoda i adres, a nie wyszedł do dekodera – pokaże się kod
        if (!activeSub()) toast("Nie udało się włączyć powiadomień: " + (e && e.message || e), true);
      }
      pushState.busy = false;
      renderAll();
    });
  }
  async function subscribePush(confirm) {
    var reg = await swReg();
    if (!reg) throw new Error("brak service workera");
    var sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options && sub.options.applicationServerKey, cfg.vapid)) {
      await sub.unsubscribe().catch(function () {});
      sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: STQC.b64uDecode(cfg.vapid) });
    await keepSub(sub, true);
    await sendSub(sub, confirm);
  }
  async function keepSub(sub, fresh) {
    if (sub) cfg = await STQC.setSub(sub, fresh);
    pushState.sub = sub;
    pushState.checked = true;
  }
  async function sendSub(sub, confirm) {
    if (!canSend()) return;                             // adres pojedzie w kodzie
    var j = sub.toJSON();
    await send("push", { sub: { endpoint: j.endpoint, keys: j.keys }, confirm: !!confirm });
    cfg = await STQC.subSent();
    if (confirm) toast("🔔 Włączone – za chwilę przyjdzie potwierdzenie z dekodera");
    renderAll();
  }
  /** lost – dekoder mówi, że nie ma adresu powiadomień tego telefonu. */
  async function syncPush(lost) {
    if (!PUSH_OK || !paired(cfg) || pushState.busy) return;
    var reg = await swReg();
    if (!reg) { pushState.checked = true; renderAll(); return; }
    var sub = null;
    try { sub = await reg.pushManager.getSubscription(); } catch (e) { sub = null; }
    try {
      await keepSub(sub);
      if (Notification.permission === "granted" && cfg.vapid) {
        var confirm = !cfg.pushOkAt;
        if (!sub || (cfg.pushVapid && cfg.pushVapid !== cfg.vapid) || !sameKey(sub.options && sub.options.applicationServerKey, cfg.vapid)) {
          await subscribePush(confirm);
        } else if (lost || !STQC.known(cfg, sub) || Date.now() - (cfg.pushSentAt || 0) > 24 * 3600e3) {
          await sendSub(sub, confirm);
        }
      }
    } catch (e) { /* użytkownik włączy przyciskiem */ }
    renderAll();
  }
  function howInstall() {
    dialog("Instalacja na iPhonie", '<ol class="steps">' +
      "<li><div>Otwórz <b>" + esc(location.origin + location.pathname) + "</b> w <b>Safari</b>.</div></li>" +
      "<li><div>Stuknij <b>Udostępnij</b> <span class=\"ico\">" + SHARE_ICO + "</span>.</div></li>" +
      "<li><div>Wybierz <b>„Do ekranu początkowego”</b> <span class=\"ico\">" + ADD_ICO + "</span> → <b>Dodaj</b>.</div></li>" +
      "<li><div>Uruchom <b>STQC Admin</b> z ekranu początkowego i połącz go kodem administratora.</div></li></ol>" +
      '<p class="hint">Wymagany iOS 16.4 lub nowszy.</p>');
  }

  // ================================================================== akcje
  async function unpair() {
    dialog("Odłączyć ten telefon?", "<p>Przestaną przychodzić powiadomienia z dekodera. Możesz połączyć się ponownie " +
      "tym samym kodem.</p>" + (canSend() ? "" : "<p>Potem usuń go z listy w programie dekodera: <b>Drużyna → Panel administratora</b>.</p>"),
      [["Anuluj", null, "sec"], ["Odłącz", async function () {
        try { await send("bye", null, 4000); } catch (e) { /* dekoder i tak usunie nieaktualną subskrypcję */ }
        try {
          var reg = await swReg();
          var sub = reg && await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe();
        } catch (e) { /* bez subskrypcji */ }
        if (st.es) { try { st.es.close(); } catch (e) { /* zamknięte */ } st.es = null; }
        st.gen++;
        st.connected = false;
        pushState = { checked: false, sub: null, busy: false };
        cfg = await STQC.patchCfg(Object.assign({ key: "", alarmTopic: "", respTopic: "" }, UNLINKED));
        await ADM.clearEvents();
        await STQC.kvUpdate("st", function () { return null; });
        await reload();
        route();
      }, ""]]);
  }

  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act");
    if (PhoneCode.act(act, toast)) return;
    if (act === "push") enablePush();
    else if (act === "noPush" || act === "pairLater") {
      STQC.patchCfg(act === "noPush" ? { noPush: true } : { recode: false }).then(function (c) { cfg = c; renderAll(); });
    }
    else if (act === "howInstall") howInstall();
    else if (act === "browser") {
      try { sessionStorage.setItem("stqc-admin-browser", "1"); } catch (err) { /* bez sessionStorage */ }
      showPair();
    } else if (act === "copyCode") {
      var code = el.getAttribute("data-code");
      (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject(new Error("brak schowka")))
        .then(function () { toast("Skopiowano kod " + code); })
        .catch(function () { dialog("Kod administratora", '<p class="mono" style="font-size:22px">' + esc(code) + "</p>"); });
    } else if (act === "paste") {
      navigator.clipboard.readText().then(function (t) { $("#pCode").value = STQC.format(STQC.normalize(t)); })
        .catch(function () { toast("Nie można odczytać schowka – wklej kod ręcznie", true); });
    } else if (act === "adv") {
      $("#pServer").hidden = !$("#pServer").hidden;
    } else if (act === "filter") {
      filter = el.getAttribute("data-f");
      renderChips();
      renderList();
    } else if (act === "expand") {
      var id = el.getAttribute("data-id");
      expanded[id] = !expanded[id];
      renderList();
    } else if (act === "refresh") {
      if (!st.connected || !canSend()) connect("manual");
      else ask().catch(function (err) { toast("Nie zapytano dekodera: " + (err && err.message || err), true); });
      toast(canSend() ? "Odświeżam stan dekodera…" : "Pobieram najnowsze wiadomości…");
    } else if (act === "testPush") {
      if (!pushEnabled()) { toast("Najpierw włącz powiadomienia", true); return; }
      send("test", { d: 10 }).then(function () { toast("Za 10 s przyjdzie powiadomienie – możesz zablokować telefon 🔒"); })
        .catch(function (err) { toast("Nie wysłano: " + (err && err.message || err), true); });
    } else if (act === "rename") {
      var n = prompt("Nazwa tego telefonu (widać ją w programie dekodera):", cfg.name || deviceName());
      if (n == null) return;
      n = n.trim().replace(/\s+/g, " ").slice(0, 40);
      if (!n) return;
      STQC.patchCfg({ name: n, recode: !!cfg.linkedAt }).then(function (c) {
        cfg = c;
        renderAll();
        return hello();
      }).then(function () { toast("Zapisano"); }, function (err) {
        if (canSend()) toast("Zapisano, ale nie wysłano do dekodera: " + (err && err.message || err), true);
        window.scrollTo(0, 0);                          // karta z nowym kodem
      });
    } else if (act === "clear") {
      ADM.clearEvents().then(function () { events = []; renderAll(); toast("Historia wyczyszczona"); });
    } else if (act === "unpair") unpair();
  });

  // stan dla testów automatycznych (tests/test_admin_web.py)
  window.__adm = { state: function () {
    return { view: view, filter: filter, cfg: cfg, events: events, status: status, connected: st.connected,
      known: STQC.known(cfg, activeSub()), needCode: STQC.needCode(cfg, activeSub()),
      push: { checked: pushState.checked, enabled: pushEnabled() } };
  } };

  boot();
})();
