# STQC Alarm 🚨

Alarmy jednostki OSP na telefonie i wspólna lista „kto jedzie” — na iPhonie i na Androidzie, w jednej zbiórce.
Na Androidzie są też przyciski **✅ Jadę · ⏱ 5 min · ⏱ 10 min · ❌ Nie jadę**.

**Aplikacja:** https://dolegaj.github.io/stqc-alarm/

## iPhone (iOS 16.4 lub nowszy)

1. Otwórz link powyżej w **Safari** (albo zeskanuj kod QR z programu STQC Decoder aparatem iPhone'a).
2. **Udostępnij** → **„Do ekranu początkowego”** → **Dodaj**.
3. Uruchom **STQC Alarm** z ekranu początkowego, wpisz **kod drużyny** i swoje imię.
4. Stuknij **Włącz powiadomienia** → **Pozwalaj**.
5. Aplikacja pokaże **kod z iPhone'a** — wyślij go przyciskiem botowi drużyny na Telegramie albo osobie, która obsługuje
   dekoder (wkleja go w programie, w zakładce *Drużyna*). Po chwili przyjdzie powiadomienie potwierdzające.
   Potrzebny STQC Decoder 1.9.7 lub nowszy.
6. *Ustawienia → Skupienie → Nie przeszkadzać → Aplikacje* → dodaj **STQC Alarm**.

**Odpowiedź na alarm z iPhone'a:** przyciskami pod alarmem **na Telegramie** albo w darmowej aplikacji **ntfy** z App Store.
Serwer ntfy.sh od 17 grudnia 2026 nie przyjmuje wiadomości ze stron internetowych, a ta aplikacja jest stroną — alarmy
i lista „kto jedzie” działają, ale odpowiedź stąd by nie wyszła. Z własnym serwerem ntfy przyciski są też w aplikacji.

## Android

Pobierz **[STQC-Alarm.apk](https://dolegaj.github.io/stqc-alarm/STQC-Alarm.apk)** i zainstaluj (Android 8+).
Na Androidzie alarm dzwoni jak budzik — na pełnym ekranie, także przy wyciszonym telefonie.

## Karta zdarzenia i nawigacja

Gdy po alarmie stanowisko poda przez radio miejsce i rodzaj zdarzenia, dekoder (AI z korespondencji) dosyła
kartę: **🔥 rodzaj · 📍 adres · NAWIGUJ** (Google Maps / Mapy Apple / Waze). To wynik AI — może się mylić,
dlatego karta pokazuje też cytat z korespondencji.

**Aktualizacja na Androidzie (od 1.2):** w aplikacji *Aktualizacja aplikacji → Zaktualizuj* — pobiera nową wersję,
sprawdza sumę kontrolną i certyfikat (ten sam co zainstalowana aplikacja) i otwiera systemowe okno instalacji.
Za pierwszym razem Android zapyta o zgodę na instalowanie z tej aplikacji — włącz *„Zezwalaj z tego źródła”*,
wróć przyciskiem Wstecz, a aktualizacja ruszy sama. Po instalacji nasłuch alarmów wraca sam (powiadomienie
*„STQC Alarm … zainstalowana”*). Wersję 1.1 aktualizujesz raz ręcznie:
pobierz nowy plik APK i zainstaluj na starej aplikacji — kod drużyny i historia zostają.

## STQC Admin — panel administratora (iPhone)

Dla osoby, która prowadzi dekoder: **https://dolegaj.github.io/stqc-alarm/admin/** — osobna aplikacja z ekranu
początkowego (niebieska ikona). Przychodzą do niej powiadomienia o każdym selekcie (z wynikiem wysyłki), o problemach
(*„Zello nie działa”*, *„Zello Bridge nie działa”*, wejście audio, Telegram, błędy programu) i o powrocie do normy,
o starcie i zamknięciu dekodera, a po alarmie **korespondencja AI do czytania**. Na żywo widać stan dekodera i historię.

Włączasz w programie: *Drużyna → 🛡 Panel administratora → Włącz* i skanujesz kod QR aparatem iPhone'a. Po stuknięciu
*Włącz powiadomienia* aplikacja pokaże **kod z iPhone'a** — wyślij go swojemu botowi na Telegramie albo wklej w programie
pod kodem QR. Kod administratora jest osobny — druhowie z kodem drużyny nic z tego nie widzą. Wymagany STQC Decoder 1.9.7
i iOS 16.4+.

## Aktualizacje programu STQC Decoder

Program na komputerze sprawdza `update.json` z tego repozytorium (podpisany cyfrowo przez autora programu) i z
*Ustawień → Aktualizacja programu* sam instaluje nowszą wersję. Paczki instalatora w *Releases* są zaszyfrowane —
używa ich tylko zainstalowany STQC Decoder.

## Jak to działa

Alarmy wysyła program **STQC Decoder** na komputerze z radiem. Wiadomości idą przez serwer ntfy.sh
zaszyfrowane AES-256-GCM kluczem z kodu drużyny — bez kodu nikt ich nie odczyta. Powiadomienia na iPhone'a
dekoder wysyła standardem Web Push (szyfrowanie kluczem telefonu). Ta strona nie zbiera żadnych danych:
kod drużyny i historia alarmów są zapisane tylko na telefonie.
