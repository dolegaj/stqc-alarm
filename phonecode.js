/* Kod dla dekodera – karty „połącz telefon” wspólne dla STQC Alarm i STQC Admin. Przez ntfy.sh strona nie może nic
 * wysłać (common.js, canSend), więc kto i pod jaki adres ma dostawać powiadomienia, przenosi człowiek: wysyła kod
 * botowi na Telegramie albo wkleja go w programie dekodera. Kod jest zaszyfrowany kluczem z kodu dekodera. */
"use strict";
var PhoneCode = (function () {
  var WAIT_MS = 25000;                      // tyle czekamy na pierwszy sygnał, zanim podpowiemy, co sprawdzić
  var cur = { src: "", text: "" };

  /** Kod z danymi telefonu – liczony od nowa tylko po zmianie danych; ready() – gdy można go pokazać. */
  function text(key, obj, ready) {
    var src = key + JSON.stringify(obj);
    if (cur.src !== src) {
      var c = cur = { src: src, text: "" };
      STQC.pairCode(key, obj).then(function (t) { c.text = t; ready(); });
    }
    return cur.text;
  }

  /** Czekanie na dekoder: najpierw spokojnie, po chwili – co sprawdzić (check: punkty listy). */
  function waiting(since, check) {
    if (Date.now() - since < WAIT_MS) {
      return '<div class="card"><h2>Łączę z dekoderem</h2><p class="muted">Czekam na sygnał z dekodera…</p></div>';
    }
    return '<div class="card bad"><h2>Nie ma sygnału z dekodera</h2><p class="muted">Sprawdź na komputerze z radiem:</p>' +
      '<ul class="todo"><li>program STQC Decoder działa i komputer ma internet,</li>' +
      "<li>program jest w wersji 1.9.7 lub nowszej (Ustawienia → Aktualizacja programu),</li>" +
      check.map(function (x) { return "<li>" + x + "</li>"; }).join("") +
      '</ul><p class="hint">Gdy dekoder się odezwie, ten ekran zmieni się sam.</p></div>';
  }

  function oldDecoder(ver) {
    return '<div class="card bad"><h2>Zaktualizuj program dekodera</h2><p class="muted">Dekoder w wersji <b>' + ver +
      "</b> nie przyjmie jeszcze kodu z tego telefonu. W programie na komputerze: <b>Ustawienia → Aktualizacja programu</b>, " +
      'wersja 1.9.7 lub nowsza.</p><p class="hint">Po aktualizacji ten ekran zmieni się sam.</p></div>';
  }

  /** o: title, why, code, bot (nazwa albo ""), where – co zrobić z kodem bez bota, later – przycisk „Nie teraz”. */
  function card(o) {
    return '<div class="card bad"><h2>' + o.title + '</h2><p class="muted">' + o.why + "</p>" +
      (o.bot ? '<a class="btn" data-act="pairBot" target="_blank" rel="noopener" href="https://t.me/' + o.bot + "?text=" +
        encodeURIComponent(o.code) + '" style="margin-top:12px">✈️ Wyślij botowi na Telegramie</a>' +
        '<p class="hint">Otworzy się rozmowa z <b>@' + o.bot + "</b> z gotowym kodem – stuknij wyślij. Jeśli najpierw widać " +
        "START, stuknij go. Gdyby pole wiadomości było puste, wklej kod – jest już w schowku.</p>" +
        '<p class="muted" style="margin-top:14px">Albo bez Telegrama:</p>' : "") +
      '<p class="muted">' + o.where + "</p>" +
      '<div class="row" style="margin-top:10px"><button class="btn sec" data-act="pairCopy">📋 Kopiuj kod</button>' +
      (navigator.share ? '<button class="btn sec" data-act="pairShare">📤 Udostępnij</button>' : "") + "</div>" +
      '<textarea class="pcode" readonly rows="3" aria-label="Kod dla dekodera">' + o.code + "</textarea>" +
      '<p class="hint">Gdy dekoder przyjmie kod, ten ekran zmieni się sam. Kod jest potrzebny, bo serwer ntfy.sh od ' +
      "17 grudnia 2026 nie przyjmuje wiadomości z aplikacji takich jak ta. Jest zaszyfrowany – odczyta go tylko Twój dekoder.</p>" +
      (o.later ? '<button class="btn ghost" data-act="pairLater">Nie teraz</button>' : "") + "</div>";
  }

  function copy() {
    var ta = document.querySelector(".pcode");
    var old = function () {
      ta.select();
      if (!document.execCommand("copy")) throw new Error("brak schowka");
    };
    return navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(cur.text).catch(old) :
      new Promise(function (r) { r(old()); });
  }

  /** Przyciski karty z kodem; true – dotknięcie obsłużone. */
  function act(name, toast) {
    if (name === "pairCopy") {
      copy().then(function () { toast("Skopiowano kod"); }, function () { toast("Zaznacz kod w polu i skopiuj go ręcznie", true); });
    } else if (name === "pairBot") {
      copy().catch(function () {});           // link otwiera przeglądarka; kod w schowku, gdyby pole w Telegramie było puste
    } else if (name === "pairShare") {
      navigator.share({ text: cur.text }).catch(function () {});       // anulowane w oknie udostępniania
    } else return false;
    return true;
  }

  document.addEventListener("focusin", function (e) {
    if (e.target.classList.contains("pcode")) e.target.select();
  });

  return { text: text, waiting: waiting, oldDecoder: oldDecoder, card: card, act: act };
})();
