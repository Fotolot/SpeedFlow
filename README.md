# SpeedFlow

Gotowe style przyspieszania wideo dla **DaVinci Resolve Studio** (macOS i Windows).
Wtyczka otwiera się w osobnym oknie i nakłada rampę na klip pod głowicą.

## Instalacja

**macOS:** wklej w Terminalu:

```bash
cd ~/Downloads && curl -L -o SpeedFlow.zip https://github.com/Fotolot/SpeedFlow/releases/latest/download/SpeedFlow.zip && unzip -oq SpeedFlow.zip && zsh SpeedFlow/install-mac.sh
```

**Windows:** pobierz [SpeedFlow.zip](https://github.com/Fotolot/SpeedFlow/releases/latest/download/SpeedFlow.zip),
rozpakuj i uruchom `install-windows.bat`.

Potem uruchom Resolve ponownie i wybierz **Workspace → Workflow Integrations → SpeedFlow**.

## Użycie

1. Ustaw głowicę na klipie i wybierz **Prędkość klipu**, np. 600%, żeby pasował długością do muzyki.
2. Wybierz styl i kliknij **Nałóż na klip**.
3. Zmieniaj krzywą i suwaki. Od tej chwili zmiany trafiają do klipu na żywo.

Długość klipu zmienia tylko **Prędkość klipu**. Style zmieniają prędkość w środku.

- **Prędkość klipu:** wymaga Resolve Studio 21.1 lub nowszego. W starszym ustaw ją na stronie Edit (Retime Controls).
- **Najwolniej 100%:** po nałożeniu stylu przyspiesza klip tak, żeby jego najwolniejsza część grała normalnie, a reszta szybciej. Klip robi się przez to krótszy. Domyślnie włączone. Wyłącza się, gdy ustawisz prędkość ręcznie. Nie dotyczy stylów, które stają lub się cofają, ani stylów dopasowanych do markerów.
- **Dosuń resztę:** przesuwa kolejne klipy. Domyślnie wyłączone, bo może rozłączyć ścieżki.
- **Style:** 36 w kategoriach Podstawowe, Zwolnienia, Zrywy, Rytm i Wstecz. Własne trafiają do Moje.
- **Dopasuj do markerów:** najważniejsza chwila stylu trafia na pierwszy marker osi czasu na klipie. Push i Beat Pulse trafiają na każdy marker. Style bez jednej takiej chwili (np. Linear, Montage) nie mają tej opcji.
- **Wiele klipów:** nakłada styl na całą ścieżkę, na klipy od bieżącego do końca albo między In i Out. Klipy z rampą są pomijane, chyba że zaznaczysz „Zastąp istniejące rampy”.
- **Ułóż węzły:** ustawia węzły SpeedFlow w rzędzie między MediaIn a MediaOut. Działa, gdy klip jest otwarty na stronie Fusion.
- **Otwieraj z Resolve:** domyślnie wyłączone, więc SpeedFlow otwiera się tylko z menu Workspace.
- **Presety:** zapis, eksport do pliku i import na innym komputerze.
- **Punkty:** przeciągnij, dwuklik dodaje, prawy klik usuwa. Uchwyt z klawiszem Alt/⌥ rusza się sam.
- **Klatki pośrednie:** Optical Flow dorysowuje klatki, Mieszanie nakłada sąsiednie, Wyłączone daje najszybszy podgląd.
- **Rozmycie ruchu:** uśrednia klatki z czasu otwarcia migawki, więc rośnie z prędkością.
- **Beat Pulse:** dopasowuje zrywy do podanego tempa (BPM), licząc od początku klipu.
- **Pasek pod wykresem:** fioletowy to wolno (do 110%), niebieski normalnie, żółty bardzo szybko (od 1500%), różowy wstecz.

## Aktualizacje

SpeedFlow sprawdza nowe wydania przy starcie. Gdy jakieś jest, w prawym górnym rogu
pojawia się przycisk **Zaktualizuj**. Zapisane presety zostają.

Żeby wydać nową wersję, podnieś numer w `plugin/package.json` i `plugin/manifest.xml`
i scal zmianę do `main`. GitHub sam zrobi testy i wydanie.

## Ograniczenia

- Działa tylko w wersji Studio.
- Dźwięk klipu nie przyspiesza razem z obrazem.
- Gdy klip ma kilka wersji kompozycji Fusion, zmieniana jest pierwsza.

## Dla programistów

`npm test` (wymaga `luajit`) i `npm run build`. Skrypty Fusion są testowane na atrapie
z `test/fusion-mock.lua`, nie w prawdziwym Resolve.

## Podziękowania

Komunikacja z Resolve i edytor krzywej pochodzą z projektu
[Ramp Me](https://github.com/grozoww/ramp-me) (licencja MIT, zob. `plugin/NOTICE.txt`).
