# Prywatność / Privacy

## PL
- Dokumenty są odczytywane za zgodą użytkownika (uchwyty folderów File System Access API). Analiza, OCR, klasyfikacja, wykrywanie duplikatów i operacje plikowe działają po stronie przeglądarki. Aplikacja nie ma własnego serwera zbierającego dokumenty ani telemetrii w przejrzanym kodzie.
- IndexedDB może przechowywać uprawnione uchwyty katalogów, ścieżki względne, nazwy, metadane, wyniki analizy, historię, ustawienia i statystyki. localStorage przechowuje motyw. Usunięcie danych przeglądarki może skasować dziennik cofania. Eksport CSV i ustawień pozostaje na dysku.
- Wyszukiwanie bibliograficzne jest domyślnie wyłączone. Włączenie opcji, ręczne polecenie wyszukania albo zaimportowanie ustawień z włączoną opcją może wysyłać DOI, ISBN, ISSN, PII, wywnioskowany tytuł i nazwisko autora do Crossref, DataCite, OpenAlex, Open Library i Google Books; nie cały dokument. Usługi widzą adres IP i stosują własne zasady prywatności. Nie ma klucza ani adresu e-mail w zapytaniach aplikacji. Kliknięcie DOI/źródła otwiera zewnętrzną stronę.
- OCR pobiera z jsDelivr przypięte wersje skryptów/rdzenia/danych językowych z kontrolą SHA-384; obraz jest analizowany lokalnie. Wbudowany model wykrywania języka przeglądarki może wymagać osobnego pobrania przez przeglądarkę. OCR i sieć są wyłączone w ustawieniach początkowych.
- Hosting GitHub Pages jest usługą zewnętrzną. Serwer otrzyma zwykłe dane żądania strony (np. IP), nie dokumenty. Inne strony pod tym samym origin (schemat, host i port; różne ścieżki nie izolują) mogą dzielić mechanizmy przechowywania danych; domena dedykowana izoluje lepiej. Dla dokumentów poufnych używaj lokalnego, zaufanego HTML w osobnym profilu; nie nadaj uprawnień przypadkowym stronom. Aktualizacje hostowane mogą zmieniać kod, który ma dostęp do danych aplikacji.
- Przed zgłoszeniem błędu usuń dane osobowe i nazwy plików z logów.

## EN
- Documents are processed in the browser after the user grants folder access. No application-operated upload server or analytics was identified in the reviewed application code.
- IndexedDB may retain directory handles, paths, names, metadata, analysis results, settings, history and feedback. localStorage stores the theme. Clearing browser data may remove undo history. CSV/settings exports stay on disk.
- Online lookup is off by default. Enabling it, requesting it manually or importing settings with it enabled may send DOI, ISBN, ISSN, PII, inferred titles and author surnames to Crossref, DataCite, OpenAlex, Open Library and Google Books, not entire documents. Providers receive ordinary connection metadata such as IP addresses and have their own privacy policies. External DOI links open external websites.
- OCR fetches version-pinned, SHA-384-checked assets from jsDelivr and processes images locally. Browser language detection may require a browser-managed model download.
- GitHub Pages receives ordinary hosting request data. Different paths on the same origin do not isolate browser storage; a dedicated origin is preferable. For sensitive collections use a trusted downloaded HTML file in a dedicated browser profile. Do not grant unrelated sites folder access. Hosted updates can change code with access to application data.
- Redact paths, names and private metadata from bug reports.
