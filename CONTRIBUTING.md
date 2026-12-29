# Współtworzenie / Contributing

PL: Dziękujemy za pomoc. Zgłoś problem w Issues, najlepiej z wersją, przeglądarką, krokami i syntetycznym dokumentem. Nie przesyłaj dokumentów z własnej biblioteki, ścieżek, logów z danymi osobowymi ani sekretów.

EN: Open an issue with version, browser, reproduction steps and a synthetic sample. Never attach personal documents, private paths, credentials or sensitive logs.

## Workflow
1. Fork → branch → small change → pull request. / Fork, osobna gałąź, mała zmiana, pull request.
2. Run `npm run verify` and `npm run test:browser`. / Uruchom oba testy.
3. Describe risks and behavior changes; cover collisions, cancellation, failure, original-file preservation and undo for file-operation changes. / Opisz ryzyko, zabezpiecz kolizje, anulowanie, błędy i cofanie.
4. Preserve UI and classification unless explicitly discussed; use the existing template and module layout. / Zachowaj UI i klasyfikację, chyba że uzgodniono zmianę.
5. For vendor updates, record exact upstream versions, hashes, source, build recipe, patches and licenses. / Zapisz wersje, skróty, źródła, sposób budowania, modyfikacje i licencje.
6. Contributions to original code must be MIT-compatible; never relicense third-party work or remove notices. / Kod własny musi być zgodny z MIT, biblioteki zachowują licencje.

Use synthetic documents for tests. Maintenance review does not authorize public release of a blocked candidate.
