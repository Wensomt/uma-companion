# Wspólny punkt startowy badań

Migawka dla `v0.1.0` obejmuje 14 872 konfiguracje pomiarów i 2 704 hipotezy z wynikami. Powstała na GlobalSim v77 i Steam Global `26751711`. Próby używają syntetycznych stawek i wspólnego zestawu 16 seedów. Dobór skilli do prób mógł zależeć od kolekcji na komputerze, na którym powstały pomiary.

Archiwa zawierają świeżo zbudowane bazy z pomiarami i wynikami hipotez. Dziennik obejmuje wyłącznie wyniki eksperymentów, a jego daty zachowują kolejność bez użycia czasów aktywności użytkownika. Kolekcja, priorytety, stan kolejki i rekomendacje konta powstają lokalnie po uruchomieniu.

Instalacja do nowego katalogu danych przy zamkniętym Companionie:

```powershell
node tools/research-baseline.mjs install
```

Do odtworzenia migawki po aktualizacji badań użyj `node tools/research-baseline.mjs export <katalog-danych>` i sprawdź zakres wyeksportowanych pól. Nową migawkę zachowaj wraz z odpowiadającą jej wersją Companiona, GlobalSim i buildu gry. Aplikacja dobiera pomiary po sygnaturze silnika i wersji gry.
