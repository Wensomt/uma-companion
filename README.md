# Uma Companion

Lokalny companion dla **Umamusume: Pretty Derby Global / Steam**. Interfejs PL/EN zachowuje angielskie nazwy z gry.

Pierwsze wydanie to **v0.1.0**. Sklonuj repozytorium w GitHub Desktop lub rozpakuj ZIP tej wersji.

## Szybki start

Zainstaluj [Node.js 24 LTS](https://nodejs.org/), uruchom **Start Uma Companion.cmd** i kliknij **Demo** w górnym pasku. Na danych przykładowych od razu sprawdzisz planer, kolekcję, rodowody i wyjaśnienia. Do tego trybu wystarczy Node.js.

## Pełna instalacja z AI i własną kolekcją

Na Windows x64 potrzebujesz też PowerShell 7, Steam z zainstalowaną grą Global oraz uruchomionego Docker Desktop z kontenerami Linux. W folderze projektu otwórz PowerShell i wykonaj:

```powershell
pwsh -File tools/setup-windows.ps1 -ResearchBaseline
```

Skrypt instaluje Live Collection, buduje GlobalSim v77, pobiera llama.cpp b13007 i oficjalny Qwen2.5 1.5B Instruct Q4_K_M (około 1,12 GB) oraz kopiuje wspólne wyniki badań do świeżego katalogu danych. Wagi są sprawdzane sumą SHA-256. Po instalacji do działania wystarczają lokalne pliki, a Docker można zamknąć. Parametr `-Vulkan` pobiera dodatkowy backend GPU. Bez `-ResearchBaseline` badania zaczynają z pustą bazą przy pierwszym uruchomieniu.

Uruchom grę i **Start Uma Companion.cmd**. W **Import → Live Collection** poczekaj na własnych veteranów, supporty i postacie. Po załadowaniu katalogu otwórz **Konsola AI**. Model na CPU może potrzebować chwili na pierwszy wniosek. Do dekodowania grafik z lokalnego klienta możesz dodatkowo zainstalować UnityPy poleceniem `py -3.14 -m pip install --only-binary=:all: --target .uma-local/asset-tools/python-packages UnityPy==1.23.0`, jeśli masz pełny Python 3.14 x64 z pip. Repozytorium zawiera kod odczytu grafik i korzysta z assetów zainstalowanych przez grę.

## Porównanie dwóch kont

1. Na obu komputerach użyj tego samego tagu, buildu Steam, backendu Qwena i [migawki badań](research/README.md). Zapisz wersję katalogu pokazaną w aplikacji.
2. Najpierw otwórzcie **Demo** i wybierzcie ten sam cel. To kontrola działania planera na identycznych danych. Qwen analizuje konto w trybie **Moje konto**.
3. Na każdym koncie poczekaj na własny import i aktualną poradę Qwena. Porównajcie cel, trainee, parentów, talię i liczbę karier oraz uzasadnienie. Użyjcie tego samego **Własnego celu**, jeśli chcecie porównać setup na tym samym torze i stylu.
4. W **Konsola AI** użyjcie **Pause** po uzyskaniu pierwszych porad, żeby dalsze badania nie zmieniały materiału w trakcie zapisywania wyników. Inna kolekcja może dać inną trasę. Wnioskowanie Qwena może się różnić również między powtórzeniami, dlatego warto zapisać osobno plan silnika i wybór modelu.

Do drugiej próby na tym samym komputerze ustaw w PowerShellu osobny absolutny `UMA_DATA_DIR` i `UMA_PORT`, a następnie użyj tych samych ustawień podczas instalacji i uruchamiania. Kod oraz polecenia weryfikacji są opisane w [AGENTS.md](AGENTS.md).

## Windows

Uruchom **Start Uma Companion.cmd** i zostaw otwarte jego okno. Przeglądarka powinna otworzyć `http://127.0.0.1:4149`. Wymagany jest Node.js 24. Instalator zależności npm jest zbędny. Jeśli Node działa spoza `PATH`, ustaw `UMA_NODE` na pełną ścieżkę do `node.exe` lub zapisz tę ścieżkę w ignorowanym pliku `.uma-local/node-path.txt`.

**Zamknij Companion** w górnym pasku bezpiecznie kończy lokalny serwer i proces modelu uruchomiony przez aplikację. Można też użyć **Ctrl+C** w oknie startowym. Zamknięcie karty pozostawia aplikację uruchomioną. Ponowne użycie launchera przy działającym hoście otwiera jego stronę.

**Import → Live Collection** sam odświeża veteranów, supporty i postacie z uruchomionej gry. Na nowej instalacji Windows uruchom raz `pwsh -File tools/install-live-collection.ps1`, a potem standardowy launcher. Companion używa modułów umadump v2.14.0 i standardowego odczytu Windows. Sprawdza grę cyklicznie i pokazuje źródło oraz czas ostatniego importu dla każdego zbioru. Przy odmowie dostępu automatyczne próby zatrzymują się. Przy zmianach struktur gry czytnik zachowuje ostatni udany odczyt do czasu otrzymania zweryfikowanych danych.

Import plików `trained_chara_data.json`, `support_card_data.json` i `card_data.json` działa również ręcznie i przez obserwację folderu. Domyślny folder to **Downloads**. Dane konta, katalog, portrety i preferencje są zapisywane lokalnie w `.uma-local/` lub w folderze `UMA_DATA_DIR`. Zapisane dane są dostępne po wyłączeniu gry.

Pełna migawka Live Collection oznacza dostępne veterany jako aktualne. Runy pominięte w pełnym odczycie zostają w historii i nadal można je symulować. Fragmentaryczny eksport zachowuje ostatni znany status rosteru. Obserwacja folderu chroni nowsze dane Live Collection przed zastąpieniem starszym plikiem.

Katalog Global automatycznie reaguje na nowy build Steam, zmianę lokalnego `master.mdb` i nowe identyfikatory konta. Angielskie nazwy posiadanych postaci, supportów i skilli są uzupełniane z tabel klienta Steam w trybie tylko do odczytu. Publiczne dane GameTora wzbogacają katalog o dostępność Global, scenariusze i reguły. Zapytania do GameTora dotyczą katalogu publicznego. Folder gry jest wykrywany w bibliotekach Steam. W razie problemu aplikacja zachowuje ostatni katalog i ponawia próbę. Można nadal wczytać własny `catalog-global.json`. Tryb **Demo** używa danych syntetycznych.

**Import → Grafiki z gry** pokazuje osobno liczbę pakietów znalezionych na dysku, gotowych obrazów i błędy dekodera. Companion sprawdza aktualny lokalny manifest po zmianie buildu lub listy ID w katalogu. Zapisuje czytelne tekstury do własnego cache według buildu i dokładnego wariantu. W buildzie Steam `26751711` standardowy UnityPy zgłaszał błąd LZ4 w pakietach portretów, kart i ikon. Rodowody pokazują w takim przypadku czytelny identyfikator stroju, wynik runu i sparki.

Jeżeli tekstura Steam jest niedostępna, Companion automatycznie ładuje publiczny obraz GameTora po ID stroju, karty lub ikony. Zapisuje pobrane obrazy w `.uma-local/public-art/` i sprawdza ich ważność, kiedy są ponownie potrzebne. Katalog aktualizuje listę ID po zmianie daty lub buildu. Do tego źródła grafik wystarcza Node.js, a UnityPy jest opcjonalny. [GameTora](https://gametora.com/umamusume)

Do weryfikacji uruchom `node --test`. Test HTTP wymaga dostępu do lokalnego loopbacku. Standardowy port można zmienić przez `UMA_PORT`.

## Tryby planera

**Co teraz na koncie** to tryb domyślny. Sam wybiera cel z dostępnych wariantów. Bierze pod uwagę potwierdzone Champions Meeting z najbliższych 14 dni oraz przybliżony skład Team Trials z zapisanych veteranów. Ocenę rosteru opiera o aptitudes, staty, znane skille i próg orientacyjny SS. Aktywny skład w grze oraz wyniki niezapisanych karier nie są częścią eksportu.

Ekran wyświetla jeden aktualny run z parentami, deckiem i agendą. Pasujący do bieżących danych wybór Qwen może przełączyć plan na przebudowę parenta lub ścieżkę od GGP. Pod planem można ręcznie wybrać alternatywę i obejrzeć odpowiadający jej setup. Prognoza fanów sumuje dostępne dane o nagrodach za wygrane i bonus talii. Nieznana nagroda jest oznaczona osobno.

**Własny cel** pozwala wybrać trainee, dystans, nawierzchnię, styl i tor. Plan porównuje gotową parę z przebudową parenta, nowym dziadkiem i trasą od pradziadka, jeśli ten etap otwiera aptitude albo wpisy G1 w agendzie dziadka. **Parent Farming** może sam wybrać posiadaną trainee, wskazać komu przyda się planowany roll i przejść do planu dla wybranej finalnej Umy. Ręczny wybór trainee nadal jest dostępny.

**Independent Training** ocenia startowe staty, bonusy treningu, SP, Race Bonus i karty powiązane ze scenariuszem. Manual nadaje większą wagę dostępności skilli i treningom specjalizacji. Domyślna pożyczka przeszukuje wydane karty Global i może zaproponować jedną na MLB, z potwierdzeniem dostępności w grze po stronie użytkownika. Można wskazać dostępną kartę z poziomem i LB albo wyłączyć pożyczkę. [Independent Training](https://uma.guide/guides/independent-training)

**Policzalne efekty talii** używają wartości z `master.mdb` dla kart, limitów LB, stałych efektów unique, wzrostu trainee i bazowego treningu scenariusza. Przykład liczy jedną turę Manual w pokazanych warunkach, w tym proste efekty zależne od bond i składu talii. Estymacja całego Independent Training nadal ma osobny model. Katalog publiczny uzupełnia informacje o eventach. [Wzór treningu](https://uma.guide/guides/career-mechanics#formula-for-calculating-training-gain)

W **Rodowodach** kliknij slot A lub B, aby wyszukać run po nazwie, stroju, wyniku albo nazwie sparka. Wybór można zawęzić do wskazanego różowego sparka. Lista pokazuje G1 i zielony spark obok konkretnego runu oraz ukrywa niedostępne i konfliktowe postacie.

**Kalendarz i JP** odróżnia datowane zapowiedzi Global od archiwum JP oraz przewidywanych dat Global. Przy prognozowanym CM można ręcznie użyć kursu JP w planerze. Prognozy poza potwierdzonymi danymi nie wpływają na tryb automatyczny ani pulę wyboru kart lub trainee. [Archiwum i kursy](https://gametora.com/umamusume/events/champions-meeting)

**Tier lista kart** porównuje jeden typ, np. Wit, w wybranej puli, roli i profilu trasy. Dla kolekcji używa aktualnych poziomów i LB. Dla Global oraz JP można ustawić wspólny LB, domyślnie MLB. Wynik jest względną heurystyką efektów treningu, dopasowanych hintów/eventów i premii wyścigowych. Katalog JP zawiera wydane warianty, supporty, skille powiązane ze źródłami i scenariusze. W **Wyjaśnieniach** wpisz np. „tier lista Wit JP pod Front Runner Medium”.

## Co liczy silnik

- Deduplikacja odróżnia niezależne runy. Posiadanie kart pochodzi z kolekcji. Potwierdzoną pożyczkę można wskazać w ustawieniach celu. Każdy preset dopuszcza jedną pożyczkę i blokuje wsparcie o tożsamości trainee niezależnie od stroju.
- Ranking sprawdza aktualne pary oraz sześć slotów Inspiration. Pokazuje osobno bazowe affinity, znane wspólne G1 na właściwych powiązaniach i użyteczność sparków. Punkty rekomendacji oraz modelowe **+3** za wspólny nominalny G1 służą porównaniu. Klient może rozróżniać specjalne wersje tego samego wyścigu i stosować własne reguły dla danego buildu. Wspólne wygrane liczone są raz na powiązanie. Biały race spark, pojedynczy wpis o zwycięstwie i nieznany wpis są odrębnymi dowodami. [Badanie affinity w wersji Global](https://uma.moe/research/affinity)
- Startowe niebieskie sparki dziadków mają inne wartości niż sparki parentów. Różowe sparki podnoszą startowe aptitude maksymalnie do A. Zielony spark bezpośredniego parenta daje hint do kupienia. Pozostałe skille w drzewie zależą od Inspiration, a przyszły veteran musi wylosować własny spark. [Sparks & Inheritance](https://uma.guide/guides/sparks)
- Planer porównuje gotowe pary, kandydatów na GP i dawców pod wcześniejsze pokolenie. Ścieżki projekcji są ograniczone do krótkich wariantów z najwyżej ocenionymi dawcami. Próg planera to startowe A/S dla stylu, dystansu i nawierzchni oraz co najmniej 3★ docelowego dystansu. Wygrane i sparki z przyszłej kariery wymagają kolejnego importu.
- Kalendarz karier odczytuje cele trainee dla obsługiwanych scenariuszy. Wybierz **SS i statystyki**, aby ograniczyć opcjonalne starty, albo **Wspólne wygrane G1**, aby porównać liczbę pożądanych startów w dostępnych agendach. Próg SS pochodzi z `single_mode_rank`. Historia pokazuje odsetek SS+ tylko w zapisanych runach ze wszystkich trybów. Obliczenia SP, hintów i event chainów są estymacjami. Trackblazer jest widoczny w historii i porównaniu scenariuszy, z osobnym progiem Grade Points wymagającym weryfikacji agendy. [Sparki scenariuszy](https://uma.guide/guides/race-sparks) · [Trackblazer](https://gametora.com/umamusume/trackblazer)
- `succession_initial_factor` ustala bonusy startowe i poziomy podniesienia aptitudes. `succession_relation_rank` daje progi 0–50, 51–150 i 151+. Mechanika rolla Inspiration i pełna zgodność symbolu z klientem wymagają obserwacji w grze. Patent opisuje architekturę losowania, a badania publiczne podają pomiary. [Patent Cygames](https://patents.google.com/patent/JP2022128455A/en) · [Pomiary Inspiration](https://uma.moe/research/sparks/)
- Live Collection używa kontraktu i modułów źródłowych umadump. Surowe kolekcje są przekazywane w pamięci, a Companion zapisuje znormalizowane rekordy. [Licencja i zgodność](./THIRD-PARTY.md)

## AI lokalne

**Konsola AI** uruchamia automatyczną pętlę badawczą, gdy Companion działa. Qwen wybiera prawidłowy eksperyment, GlobalSim mierzy wynik, a Qwen wybiera wniosek oparty na dostępnych pomiarach. Bazy `.uma-local/ai-study.sqlite` i `.uma-local/skill-research.sqlite` zachowują przebieg, wyniki i ustawienia po restarcie. Kartę przeglądarki można zamknąć podczas pracy serwera. **Pause** zatrzymuje uruchamianie kolejnych zadań, a **Send Priority** przekazuje modelowi preferencje do następnych decyzji. Odczyt klienta w konsoli pokazuje osobno rozmiar lokalnej bazy Steam, katalog Global i pokrycie silnika.

**Plan konta na 90 dni** analizuje potwierdzone CM, najważniejsze luki Team Trials oraz przygotowane ścieżki Parent, GP i GGP. Qwen wybiera temat do zbadania. Planer przelicza go w tle na podstawie bieżącego rosteru i zapisuje pełne etapy, warunki rolla, potrzebną pożyczkę i policzalne zyski z podnoszenia poziomów supportów. Daty z JP pozostają prognozami. Nowy import, katalog lub priorytet przełącza analizę na aktualny kontekst.

Konsola pozwala filtrować zapisane próby, rozwijać wyniki per skill i ustawić liczbę hipotez od teraz do automatycznej pauzy. Licznik pomiarów oznacza konfiguracje. Unikalne tory i skille mają osobne liczniki. Nowe wyniki mają metadane wersji, a zapisane aktywacje są przypisane po identyfikatorze skilla. Zmiana pomiarów wykorzystywanych przez ranking odświeża plan bez resetowania rozmowy ani replayu.

Model porównuje gotowe strategie konta, w tym Final, przebudowę parenta pod GP i dłuższą ścieżkę GGP. Obliczone wymogi legalności, koszty, staty i wyniki pozostają przypisane do konkretnych ścieżek. Badania poszerzają lokalne pomiary dostępne modelowi. Plik wag Qwen jest używany do wnioskowania.

Widok **Wyjaśnienia** lokalnie wyszukuje dane z katalogu, builda Steam, rosteru i wyników planera. Pod ręką ma m.in. skille, warunki aktywacji, źródła hintów na kartach, pokrycie Team Trials, agendę i liczbę zapisanych SS+. Pytanie „co teraz?” może uruchomić rekomendację całego konta bez wyboru celu.

Jeśli w `.uma-local/ai/llama-cpu/` jest `llama-server.exe`, a w `.uma-local/ai/` oficjalny `qwen2.5-1.5b-instruct-q4_k_m.gguf`, Companion uruchomi model przy pierwszym pytaniu. Pakiet Vulkan w `llama-vulkan/` można aktywować plikiem `enable-vulkan` z identyfikatorem konkretnego urządzenia z wyniku `--list-devices`. Model nasłuchuje na adresie lokalnym tylko przez czas działania Companion. Można też wskazać własny [llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) i plik [Qwen2.5 1.5B Instruct GGUF Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF). Profil CPU używa `-ngl 0`.

```powershell
llama-server.exe -m C:\models\qwen2.5-1.5b-instruct-q4_k_m.gguf --host 127.0.0.1 --port 8081 -c 4096 -ngl 0
```

W osobnym PowerShellu uruchom Companion z `$env:UMA_LLAMA_URL = 'http://127.0.0.1:8081'`. Model rozpoznaje temat pytania z zamkniętej listy. Companion składa odpowiedź w wybranym języku z wersjonowanych źródeł, wyników obliczeń i dopasowań katalogu. Liczby, nazwy, rekomendacja oraz wybór cytowanych źródeł pochodzą z silnika. Awaria modelu uruchamia lokalny wybór tematu.

## Race Lab i symulacja A/B

[GlobalSim v77](https://github.com/daftuyda/GlobalSim/tree/80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1) rozgrywa wyścigi lokalnie. Otwórz **Ocena i symulacja**, wybierz veterana, tor i styl, a następnie użyj **Run Race Lab**. **Roster** wybiera rywalki z lokalnych veteranów i uzupełnia wolne sloty syntetycznymi postaciami. **Casual**, **Standard** i **Strong** używają syntetycznych stawek o stałych profilach statystyk. Race Lab pokazuje pozycje na mapie toru, tempo, HP, blokowanie i aktywacje skilli wybranej Umy.

**Oś aktywacji** pozwala prześledzić skille wybranej zawodniczki albo całej stawki. Kliknięcie wpisu zatrzymuje replay w chwili aktywacji, a wpis pokazuje pozycję na torze oraz czas efektu, jeśli silnik go zwrócił. **Portret stroju → Import Portrait** przyjmuje lokalny PNG, JPEG lub WebP do 2 MB. Companion przypisuje obraz do wariantu stroju i wyświetla go w replayu.

**Zbliżenie stawki** rozdziela zawodniczki na osobne wiersze z rzeczywistym odstępem od liderki. Pasek nad trasą trzyma ostatnie aktywacje, także przy szybszym odtwarzaniu. Raport porównuje pary seedów osobno przy naturalnym odpaleniu i braku odpalenia skilla. Zmiana listy skilli może zmienić dalszy przebieg RNG.

Badania synergii uruchamiają cztery warianty na wspólnych seedach i liczą różnicę między wynikiem obu skilli razem a sumą ich indywidualnych zysków. W próbach z tłem green skilli jest ono wspólne dla wariantów. Rankingi parentów wykorzystują pomiary odziedziczonego unique dla zgodnego toru i stylu, gdy próba zawiera dość zaobserwowanych aktywacji. Przy małym pokryciu korzystają z warunków skilla i geometrii.

Raport porównuje każdy obsługiwany skill z wariantem builda bez niego, parami na tych samych seedach. Próby obejmują wybrany tor, drugi tor o tej samej nawierzchni i klasie dystansu, jeśli jest dostępny, oraz alternatywną porę roku i stan nawierzchni. Wynik zależy od stawki i konfiguracji. UI podaje również skille poza tabelą silnika. Opcjonalny Qwen wskazuje przykład w obliczonym raporcie. [Zakres walidacji upstream](https://github.com/daftuyda/GlobalSim/blob/80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1/docs/ACCURACY.md)

Na nowej instalacji Windows uruchom `pwsh -File tools/install-globalsim.ps1` z Docker Desktop ustawionym na kontenery Linux. Instalator kompiluje samodzielny EXE w `.uma-local/globalsim`. Po kompilacji standardowy launcher automatycznie wykrywa silnik. Do samych symulacji potrzebny jest tylko lokalny EXE i pasujący pakiet danych.

Zaawansowana opcja **Race Simulation A/B · JSON** akceptuje pojedynczy wyścig według [protokołu GlobalSim](https://github.com/daftuyda/GlobalSim/blob/80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1/docs/INTERFACE.md). Podaj indeks zawodnika od zera i dwa ID skilli. Własny worker można wskazać przez `UMA_GLOBALSIM` i katalog odpowiadających mu danych przez `UMA_GLOBALSIM_SOURCE`.

Bez pliku JSON porównasz skille w formularzu **Porównaj dwa skille** pod gotowym raportem Race Lab. A/B używa buildu veterana, stawki i warunków z tego raportu oraz wspólnego zestawu seedów. Edycja formularza wyścigu oznacza poprzedni raport jako pochodzący z innej konfiguracji.
