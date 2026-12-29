# Sortownik 5.20.0 RC2 — audyt przed publicznym wydaniem

**Data:** 28.12.2026 · **Status:** kandydat prywatny (RC2), publiczna publikacja wstrzymana do zgody właściciela.
**Źródło bazowe:** sortownik-src-5.19.zip, SHA-256 `88c08f76e9131039565331fa4f27283d2d6cf2434c594c2ee7072409af66227b`.
**HTML RC2:** 3190535 B, SHA-256 `4afac41f032bc9d7e4a2f7890556692f27f97b276d49efc4f06cb015ca8be10a`.
Wynik stanowi audyt techniczny i weryfikację dokumentów licencyjnych, nie certyfikat bezpieczeństwa ani opinię prawną.

## I. Bezpieczeństwo oraz licencje

### Zmiany bezpieczeństwa z 5.19 do 5.20
| ID | Ustalenie | Wynik |
|---|---|---|
| S1 | Automatyczne potwierdzenia i wewnętrzne API testowe widoczne w produkcji | Budowanie oddzielnych wersji testowej i produkcyjnej; produkcyjny HTML nie zawiera tych haków. |
| S2 | CSP dopuszczał inline JS | Hashe SHA-256 wykonywalnych skryptów inline, bez unsafe-inline/unsafe-eval w script-src, ograniczenie do blob workers i wasm-unsafe-eval; PDF z isEvalSupported:false i enableScripting:false. |
| S3 | Podtytuły dialogów jako HTML | Odbudowa dozwolonego formatowania: tekst, b, br, span.sub. Próba XSS w E2E nie wykonała kodu; dwa oczekiwane komunikaty CSP wydzielone od błędów normalnej pracy. |
| S4 | Eksport CSV i formuły, CR | Walidacja także po białych znakach, cytowanie CR; test jednostkowy. |
| S5 | Puste pliki mogły ominąć kontrolę rozmiaru/czasu | Porównanie również dla 0 B. |
| S6 | Obsługa plików i cofanie | Testy porównania bajtów, uszkodzonej kopii, kolizji, przeniesienia i cofnięcia na syntetycznych plikach. **Nie obiecywać braku ryzyka utraty danych**; szybkie przenoszenie i trwałe usunięcie nie mają standardowego cofania. |
| S7 | Prywatność | Brak domyślnego OCR/lookup i ruchu zewnętrznego w smoke testach; brak typowych wzorców sekretów w kodzie własnym, narzędziach i workflow. Opcjonalne zapytania przekazują metadane, nie dokumenty. |
| S8 | Zależności i kod dostarczany użytkownikom | Wersje i skróty z rejestru npm, dokładne audyty lockfile. Przy nieufnych dokumentach wciąż możliwe nowe podatności, błędy dekoderów i nadmierne zużycie pamięci/CPU. |

### Zweryfikowany model licencji
Właściciel zatwierdził **MIT dla kodu własnego, GPLv3 dla kompletnej dystrybucji**. Użyto SPDX GPL-3.0-only dla produktu. LICENSE i COPYING zawierają GPLv3; LICENSE-MIT jest dokładnie dotychczasową licencją własnego kodu; LICENSE_SCOPE.md wyjaśnia zakres PL/EN. Licencje poszczególnych bibliotek nie są zastępowane. Pełne teksty dostępne także w oknie Licencje.

- **DjVu.js 0.5.4:** wszystkie 33 pliki źródłowe biblioteki mają identyczne Git blob SHA-1 w historycznym tagu oraz commit `eca3e69c966f3b7fcf0453f39029bc1e409fea8a`. W tym późniejszym commicie deklaracja upstream wprost GPL v2 lub późniejsza. Skopiowano pełny kod biblioteki, oryginalne notices, GPLv2 oraz nowszą deklarację. Odtworzono jawny adapter i stub PNG, a nie próbowano deklarować niezweryfikowanego dopasowania starego minifikatu. Test renderuje rzeczywistą syntetyczną stronę 64×64.
- **PDF.js 6.3.289:** identyczne npm legacy module, kontrolowany patch workera (dwa import.meta.url oraz końcowy export), oba WASM odpowiadają dokładnym Git blobom oficjalnego wydania. Mapy 260/260 i 319/319 sourcesContent, pełne licencje PDF/OpenJPEG/JBIG2/qcms, dodatkowe notices core-js, Brotli i Webpack. Przypięte źródła C/C++ i wrappery z Dockerfile; weryfikacja rewizji, bez ponownej kompilacji samych dekoderów.
- **Foliate / zip.js / fflate:** odtworzono z npm w wersjach 1.0.1 / 2.7.57 / 0.8.3. Poprzedniej dokładnej wersji zip.js nie dało się jednoznacznie ustalić, więc zastąpiono ją przypiętą wersją tej samej gałęzi z klasycznym inflate; testy EPUB i DOCX poprawne.
- **Tesseract.js 7.0.0:** zidentyfikowano oficjalny minifikat z lokalnym nagłówkiem i usuniętym sourcemap URL, mapę 25/25, licencję regenerator-runtime 0.13.11; pięć hashy SHA-384 zasobów OCR zgadza się z pakietami npm. Test rozpoznania EN i PL korzystał z tych rzeczywistych zasobów, podanych lokalnie zamiast realnego ruchu do CDN.
- **Dodatkowe notices:** Webpack 5.109.2 / 5.98.0 (MIT), esbuild 0.27.0 (MIT), biblioteki i dane zewnętrzne opisane osobno; Playwright jako zależność deweloperska.
- Manifest npm zawiera nazwę paczki, wersję, SHA-512 SRI i SHA-1; SHA-512 potwierdzono z pobranych tarballi. Dla DjVu zachowano manifest SHA-1 i SHA-256 źródeł. Szczegóły: `vendor-source/README.md`, `vendor-source/npm-artifacts.json`, `THIRD_PARTY_NOTICES.md`.

**Ograniczenia źródłowe:** JavaScript/vendor wejścia do HTML zostały odtworzone bajtowo (6/6). PDF native WASM nie został skompilowany z C/C++ od zera; zweryfikowano blob, aktualizację, wskazany projekt, przypięty C/C++ commit i recepturę. Rewizja OpenJPEG wrapper wynika z historii aktualizacji tego samego dnia, nie z atestacji kompilacji; upstream używa emscripten/emsdk:latest. Pełne C/C++ i Rust repozytoria wskazane są przez niezmienne referencje upstream, nie są kopiowane całe do ZIP-a. Przed publiczną dystrybucją potwierdzić dostępność archiwów i utrzymywać równoważny dostęp do odpowiadających źródeł zgodnie z GPLv3 §6(d), także jeśli upstream zniknie. Ten pakiet nie nadaje ponownie licencji utworom innych autorów.

Źródła odniesienia:
- https://www.gnu.org/licenses/gpl-3.0.html#section6
- https://apache.org/licenses/GPL-compatibility.html
- https://github.com/RussCoder/djvujs/blob/eca3e69c966f3b7fcf0453f39029bc1e409fea8a/LICENSE.md
- https://github.com/mozilla/pdf.js/tree/1c8020a7d4e43668ac287a3ecf9a8dbea17e4c56
- https://github.com/naptha/tesseract.js/tree/42eae669e4b3a66429d8516f078912cc747a89df
- Dalsze przypięte źródła i dowody w vendor-source/README.md.

## II. Dokumentacja i zachowanie UI
README PL/EN, CONTRIBUTING, SECURITY, PRIVACY PL/EN, CHANGELOG, LICENSE_SCOPE PL/EN, THIRD_PARTY_NOTICES, instrukcja wydania, szablony issues/PR. Root LICENSE GPLv3 zamiast mylącej ogólnej etykiety MIT; kod własny MIT osobno. Nie zmieniano kategorii, zasad klasyfikacji, ENGINE_VERSION ani schematu IndexedDB. UI v5.19 pozostaje: wersja 5.20, licencje, bezpieczeństwo dialogów oraz jednopikselowa korekta ukrytego panelu szczegółów przy 2880×1800. Świadoma zmiana implementacyjna: odtworzenie bibliotek DjVu i e-booków; przetestowane scenariusze nie stanowią dowodu dla wszystkich rzadkich formatów.

## III. Wyniki rzeczywiście wykonanych testów
| Kontrola | Rezultat |
|---|---|
| Bazowa v5.19 | 20/20 jednostkowych PASS (wcześniejszy pomiar bazowy) |
| v5.20 RC2 check | PASS, 18 modułów interfejsu |
| Testy Node | **28/28 PASS** |
| Odtworzenie danych/bibliotek do HTML | **6/6 identycznych plików** + 33/33 hashy źródeł DjVu |
| Chromium 158, rzeczywiste E2E | **21/21 asercji PASS**, łącznie z kopiowaniem/przenoszeniem/cofaniem, duplikatami dwóch źródeł, ochroną Enter i XSS |
| Produkcyjny smoke | **4/4 PASS**: 1440×900, 1646×1029, 2880×1800 i lokalny file://, bez zewnętrznych żądań i błędów konsoli |
| Testy formatów i autotest | **17 PASS** w tym PDF, EPUB, DOCX, DjVu render, EN/PL OCR (wybrane dane syntetyczne), nazwy, Unicode, ISBN/ISSN; wbudowany model językowy niedostępny, działa heurystyka |
| OCR EN/PL | Rozpoznano `SORTOWNIK TEST 123`, `MUZYKA I DŹWIĘK`, sprawdzone zasoby z npm zamiast CDN |
| npm audit | 0 zgłoszonych podatności w głównym lockfile (30 zależności rozliczanych przez npm) oraz 0 w odrębnym lockfile audytu vendor (31); nie certyfikuje bezpieczeństwa kodu vendored ani dekoderów native |
| CI/GitHub Pages | Workflow przygotowane, ręczna bramka działa (PUBLIC RELEASE BLOCKED: owner_approval, pages_origin). **Nie uruchamiano zdalnego CI**. |
| Fizyczne dyski Windows / Edge / ustawienia 13-calowego ekranu / rzeczywista sieć | NIEURUCHOMIONE tutaj; dwa źródła testowano przez odrębne katalogi OPFS, nie dwa fizyczne dyski; aktualne Chromium nie zastępuje testu użytkownika. |
| Pełny korpus rzeczywistych MOBI, AZW3, CBZ, ODT, PDF skanowanych, itp. | Nie testowano wszystkich wariantów. Testy syntetyczne są regresją, nie pełną macierzą zgodności. |

## IV. Publikacja
Repozytorium powidlawegierkowe-hue/Sortownik: publiczne, main. **Nie wykonano żadnego publicznego wgrania, commitu, tagu, release ani wdrożenia Pages.** CI na push/pull request z przypiętymi pełnymi SHA akcji, audytami, odtworzeniem vendorów i testami Chromium oraz OCR. Pages wyłącznie ręcznie po zatwierdzeniu: oferuje HTML, licencje, archiwum odpowiadających źródeł i SHA256. Wspólny origin GitHub Pages może dzielić storage z innymi ścieżkami tego samego hosta; zalecenie: dedykowana domena lub otwieranie pobranego HTML w osobnym profilu dla danych poufnych.

**Pozostałe warunki przed publikacją:** 
1. Wyraźne ostateczne zatwierdzenie publicznego wydania przez właściciela.
2. Przed wgraniem potwierdzić dostępność przypiętych źródeł upstream; zabezpieczyć ich równoważny dostęp.
3. Zdalne CI po zatwierdzonym wgraniu musi przejść, przed oznaczeniem wydania i Pages.
4. Decyzja o origin dla Pages. Rekomendacja: wydanie publiczne kodu/HTML najpierw, Pages osobno po rozwiązaniu origin. Test na kopiach rzeczywistych plików na Windows zalecany przed pracą na własnej bibliotece.

Bramka `release-status.json` pozostaje zamknięta; nie należy jej zmieniać bez zatwierdzenia.

## Aktualizacja statusu wydania — 28.12.2026
Właściciel wyraźnie zatwierdził publiczne wydanie Sortownika 5.20 na GitHubie. GitHub Pages zostało odłożone do osobnej weryfikacji. Przed publikacją potwierdzono dostępność 10 przypiętych rewizji GitHub źródeł upstream; nie wykonywano rekompilacji natywnych dekoderów. Powyższy audyt opisuje stan RC2 przed zatwierdzeniem. Wydanie z plikami pobrania jest uzależnione od zaliczenia zdalnego CI.
