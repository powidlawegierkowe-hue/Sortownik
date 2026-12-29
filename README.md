# Sortownik

[English](README.en.md) · [Prywatność / Privacy](docs/PRIVACY.md) · [Współtworzenie](CONTRIBUTING.md)

Sortownik pomaga uporządkować lokalną bibliotekę dokumentów, w szczególności muzycznych i muzykologicznych. Działa w przeglądarce; nie wymaga instalacji serwera ani konta. Interfejs jest polskojęzyczny, przeznaczony przede wszystkim do pracy na komputerze.

> **5.20.0 — zatwierdzona do publicznego wydania.** Pliki wydania w [Releases](https://github.com/powidlawegierkowe-hue/Sortownik/releases) zostaną opublikowane po pomyślnym CI. GitHub Pages pozostaje wyłączone. **Kod własny: [MIT](LICENSE-MIT). Kompletna dystrybucja: [GPLv3](LICENSE).** Zasady: [zakres licencji](LICENSE_SCOPE.md), [licencje bibliotek](THIRD_PARTY_NOTICES.md), [źródła](vendor-source/README.md).

## Funkcje

- Klasyfikacja plików, podgląd, ręczne decyzje, proponowanie nazw na podstawie metadanych i tekstu.
- Wiele folderów źródłowych, również na różnych dyskach; niezależne wykrywanie kopii bajtowych oraz kandydatów na tę samą publikację.
- Kopiowanie i przenoszenie według kategorii, bez nadpisywania zajętych nazw w normalnych warunkach; dziennik, raport CSV, cofanie operacji objętych dziennikiem.
- Kosz Sortownika w źródle; wybór zachowywanego egzemplarza m.in. według priorytetu źródła, nazw albo dat.
- Opcjonalne OCR PL/EN i wyszukiwanie danych bibliograficznych online.

PDF, DjVu, EPUB, MOBI, AZW/AZW3, FB2, CBZ, DOCX, ODT, RTF, TXT i HTML (oraz warianty obsługiwane przez parsery). Niektóre rzadkie formaty są rozpoznawane tylko po rozszerzeniu. Klasyfikacja jest heurystyczna: sprawdzaj propozycje.

## Użycie

1. Użyj aktualnego Chrome lub Edge na komputerze. Aplikacja potrzebuje File System Access API; inne przeglądarki mogą nie pozwalać na wybór folderów.
2. Pobierz HTML z [Releases](https://github.com/powidlawegierkowe-hue/Sortownik/releases) lub zbuduj go lokalnie. Otwórz `dist/sortownik.html` bezpośrednio w przeglądarce.
3. Zacznij od kopii testowych, wybierz foldery źródłowe i folder docelowy. Wybierz **Kopiuj**.
4. Sprawdź propozycje, duplikaty oraz plan. Dopiero potem zatwierdzaj operację.

Nigdy nie testuj przenoszenia lub trwałego usuwania na jedynych egzemplarzach dokumentów. Cofanie nie zastępuje kopii zapasowej: historia może zostać wyczyszczona, a szybkie przenoszenie i trwałe usuwanie nie należą do standardowego dziennika cofania.

## Tryb offline i prywatność

Przetwarzanie dokumentów jest lokalne; wyszukiwanie online i OCR są domyślnie wyłączone. Włączenie lub ręczne wywołanie wyszukiwania może udostępnić zewnętrznym usługom DOI, ISBN, ISSN, PII, tytuł lub nazwisko autora. Pierwsze użycie OCR pobiera sprawdzane kryptograficznie zasoby. Szczegóły: [PRIVACY](docs/PRIVACY.md).

Wersja GitHub Pages będzie dostępna dopiero po osobnej publikacji. Pobrany HTML działa bez hostingu. Dla poufnych zbiorów zalecamy lokalny plik w oddzielnym profilu przeglądarki.

## Rozwój

Node.js 22+ (CI: 24). Budowanie i testy jednostkowe nie potrzebują instalacji pakietów.
```sh
npm run verify
npm ci --ignore-scripts
npm run vendor:check
npx --no-install playwright install chromium
npm run ocr:test:prepare
OCR_FIXTURES_DIR=.ocr-test npm run test:browser
```
Na Linuksie CI instaluje dodatkowo zależności Chromium za pomocą `--with-deps`. Testy przeglądarkowe pracują na syntetycznych plikach i folderach OPFS, nie na Twojej bibliotece. Polecenie z OCR_FIXTURES_DIR (składnia Bash; w PowerShell: $env:OCR_FIXTURES_DIR=".ocr-test") dodatkowo uruchamia OCR na zasobach z rejestru npm po kontroli ich skrótów. Bez tej zmiennej test OCR jest pomijany. Wersja testowa powstaje w `dist-test/`; nigdy jej nie rozpowszechniaj.

- `src/js/app/NN-*.js`: moduły interfejsu w kolejności nazw, jeden wspólny zakres IIFE.
- `src/js/`: silnik, formaty, OCR, nazewnictwo, kalibracja.
- `src/vendor/`: osadzone biblioteki; `vendor-source/`: źródła, pełne licencje, adaptery, dokładne wersje i instrukcje rekonstrukcji.
- `src/css/`, `src/sortownik.template.html`: dotychczasowe UI.
- `tools/`, `test/`, `.github/`: build, testy, CI i publikacja.

Zmieniaj `package.json` i lockfile przy zmianie wersji. `ENGINE_VERSION` podnoś tylko po zmianie wyników analizy. Nie edytuj wygenerowanego HTML ręcznie. Zgłoszenia i pull requesty opisuje [CONTRIBUTING.md](CONTRIBUTING.md).
