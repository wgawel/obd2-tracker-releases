# OBD Tracker – wspólne auto

Dodatek dla jednego samochodu i dwóch zaufanych kierowców. Wymaga Home Assistant z obsługą aplikacji (dodatków) na amd64 lub aarch64. Oba klucze dają taki sam dostęp do danych auta, w tym do edycji i usuwania. Możesz wymienić jeden klucz bez zmiany drugiego.

## Gdy dodatek uruchamia się w pętli

W wersjach 1.0.0 i 1.1.0 komunikat „Ustaw dwa różne klucze kierowców” zatrzymuje start przed otwarciem portu 8091. Może wtedy wystąpić błąd HTTP 502 w tunelu. Zrób kopię dodatku, odśwież repozytoria w sklepie HA i zaktualizuj go do **1.1.1**. Zachowaj istniejące dane i poprawne klucze. Nie odinstalowuj dodatku.

- W **Konfiguracji** dodatku wypełnij co najmniej jedno pole. Dla pierwszego kierowcy wklej klucz do `driver_a_key`. Pole `driver_b_key` może być puste aż do skonfigurowania drugiego telefonu. Jeśli wklejasz klucz w formularzu, pomiń cudzysłowy i przedrostek Bearer.
- Jeśli oba pola są wypełnione, klucze muszą być poprawne i różne. Przy błędnej konfiguracji dodatek nie otwiera bazy. Dziennik HA wskazuje problem bez podawania kluczy. Panel i API odpowiadają wtedy HTTP 503. Konfigurację można zmienić tylko w HA.
- **Zapisz i uruchom dodatek ponownie** po każdej zmianie kluczy. Sprawdź `/health`. Jeśli nie masz już klucza przypisanego do telefonu, wygeneruj nowy i zmień tylko odpowiednie pole. Na telefonie wpisz ten sam klucz. Baza podróży pozostaje bez zmian.
- Jeśli zostajesz przy 1.1.0, ustaw dwa różne klucze nawet wtedy, gdy używasz jednego telefonu.

## Instalacja i połączenie

1. W Home Assistant otwórz **Ustawienia → Aplikacje (Dodatki) → Sklep → ⋮ → Repozytoria**. Dodaj `https://github.com/wgawel/obd2-tracker-releases`. Odszukaj **OBD Tracker – wspólne auto** i zainstaluj. Pierwsze budowanie obrazu może potrwać kilka minut.
2. W OBD Tracker na każdym telefonie wejdź w **Opcje → Wspólne auto · Home Assistant**. Ustaw różne nazwy kierowców. Na każdym urządzeniu użyj **Wygeneruj klucz i skopiuj**. Klucz będzie też w polu aplikacji do momentu zamknięcia ekranu. Zachowaj go w menedżerze haseł. W konfiguracji dodatku wklej pierwszy do `driver_a_key`, drugi do `driver_b_key`. Od 1.1.1 drugi klucz jest opcjonalny. Użyj różnych losowych kluczy o długości 32–128 znaków z liter ASCII, cyfr, podkreślenia lub łącznika. Nie używaj tokenów HA ani GitHub. Zapisz i uruchom dodatek.
3. W [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) dodaj do istniejącego tunelu osobną trasę typu **Published application**. Przykładowy host `auto.example.com` skieruj na usługę HTTP `http://192.168.1.20:8091`. Zastąp adres adresem LAN Home Assistant dostępnym z kontenera tunelu. Pozostaw istniejącą trasę głównego panelu HA bez zmian. Portu 8091 nie przekierowuj na routerze. Wewnętrzny odcinek HTTP z kluczem musi pozostać w zaufanej sieci. Ogranicz dostęp sieciowy do portu do tunelu, jeśli to możliwe.
4. Adres publiczny wymaga HTTPS. Telefon uwierzytelnia się nagłówkiem Authorization Bearer. Osobny host API musi obsługiwać żądania aplikacji bez przekierowania do logowania w przeglądarce ani interaktywnego wyzwania. Zachowaj ochronę panelu HA. Nie buforuj odpowiedzi API. Test `https://auto.example.com/health` zwraca `{"ok":true}`. Wejście na `/v1/me` bez klucza powinno zwrócić HTTP 401.
5. Na obu telefonach podaj ten sam adres, np. `https://auto.example.com`, bez ścieżki. Na każdym użyj przypisanego mu klucza i wybierz **Sprawdź i połącz telefony**. Potwierdź oznaczenia A i B. Po dodaniu tankowania na jednym telefonie wybierz **Synchronizuj teraz** najpierw tam, potem na drugim. Otwórz ponownie rejestr na drugim urządzeniu. W czasie wspólnej jazdy włącz tryb pasażera na telefonie, który nie ma łączyć się z adapterem. Po zamianie kierowców zmień tryb.

## Aktualizacja z 1.0.0 i pełne trasy

1. Zrób kopię dodatku z danymi. W sklepie aplikacji HA odśwież repozytoria, zaktualizuj **OBD Tracker – wspólne auto** do wersji 1.1.1 lub nowszej i uruchom go. Zachowaj istniejący port, tunel, klucze i bazę. Stare aplikacje nadal synchronizują podstawowe wpisy.
2. Zainstaluj OBD Tracker od 1.0.6-test.1 na obu telefonach. W **Opcje → Wspólne auto · Home Assistant** włącz **Pełna synchronizacja tras GPS, wykresów i błędów** i potwierdź zakres. Włącz ją na każdym telefonie, z którego chcesz wysyłać i pobierać szczegóły. Połącz telefony, jeśli robisz to pierwszy raz.
3. Na pierwszym, potem na drugim telefonie wybierz **Synchronizuj teraz**. Ponów na pierwszym, aby od razu pobrać trasy z drugiego. Przy większej historii wybierz Wi-Fi. Synchronizacja może działać także przez sieć komórkową. Na karcie **Trasy** pojawią się nagrania z obu telefonów. Dla wcześniejszych nagrań bez zapisanej nazwy kierowcy przyjmowana jest nazwa skonfigurowana w momencie pierwszego udostępnienia.
4. Archiwum zawiera wszystkie zakończone etapy dostępne lokalnie na telefonach. Nagranie trafia na serwer po zakończeniu etapu, a po przerwaniu transmisji urządzenie wznawia transfer od zapisanej części. Jeśli dysponujesz tylko dawnym podsumowaniem, wykresów i GPS nie da się z niego odtworzyć. Do pierwszego przesłania potrzebny jest telefon z oryginalnym nagraniem. Podgląd nie pokazuje pozycji na żywo.

## Statystyki w przeglądarce

Otwórz główny adres HTTPS dodatku, np. `https://auto.example.com/`, na komputerze lub telefonie. Wpisz jeden z kluczy dodatku. Kod panelu pobierany jest z własnego serwera. Klucz służy wyłącznie do uzyskania 30-minutowej sesji odczytu. Panel nie zapisuje go w lokalnej pamięci przeglądarki. Po skorzystaniu wybierz **Wyloguj**. Nie przekazuj klucza osobom postronnym, sam klucz daje też dostęp do zapisu przez API.

- Wybierz miesiąc, kierowcę i próg postoju. W **Podróże** wybierz podróż, nagranie oraz parametr wykresu. Kliknięcie wykresu lub przesunięcie suwaka przesuwa punkt na trasie. Przy nakładających się nagraniach obejrzyj każde z osobna. W sumach wspólny czas jest liczony raz.
- Ślad GPS pojawia się bez pobierania zewnętrznych map. **Wczytaj mapę OSM** pobiera kafelki z tile.openstreetmap.org i może ujawnić obszar podróży. Dane mapy © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- **Tankowania** zawierają zestawienie kosztów. **Pełne baki** porównują zużycie od pełnego do pełnego baku z OBD. Filtr dotyczy końcowego tankowania, a obliczenia uwzględniają przejazdy i dolewki obu osób w całym okresie.
- Panel działa, kiedy telefony są wyłączone. Wyświetla stan ostatniej synchronizacji z serwerem. Jeśli widzisz jedynie podsumowania, sprawdź wersję dodatku oraz ustawienie pełnej synchronizacji na telefonie nagrywającym.

## Dane i utrzymanie

- Wspólne są tankowania (w tym nazwa stacji i stan licznika), nazwy kierowców, czas jazdy, dystans, paliwo i pokrycie odczytami w przedziałach około minuty. Pełna synchronizacja dodatkowo przesyła dokładne ślady GPS, czasy, prędkość, odczyty czujników, surowy przebieg i historię kodów usterek z nagrań. Nie przesyła zdjęć paragonów, VIN ani plików komunikacji z adapterem. Nazwy stacji i czasy mogą ujawniać miejsca pobytu. Operator tunelu obsługuje ruch HTTPS.
- Bez sieci telefon zapisuje zmiany lokalnie. Ostatnia edycja według zegara telefonu wygrywa, dlatego włącz automatyczną datę i godzinę. Usunięcia też się synchronizują. Usunięcie podróży usuwa pomiary z serwera i pozostałych połączonych telefonów po synchronizacji, również po wstrzymaniu wymiany szczegółów. Rejestr jest wspólną bazą, a nie niezależną kopią zapasową. Wyłączenie synchronizacji pozostawia istniejące kopie. W razie utraty telefonu wymień odpowiedni klucz w dodatku i uruchom go ponownie.
- Baza SQLite mieści się w katalogu danych dodatku `/data/garage.db`. Obejmij dodatek regularnymi, zaszyfrowanymi kopiami HA wraz z konfiguracją. Chroń kopie jak klucze. Po odtworzeniu starszej bazy sprawdź stan wpisów na obu telefonach i połącz ponownie, żeby pobrać historię serwera od początku. Zmiany po dacie kopii mogą wymagać ponownego wpisania.
- Gdy połączenie nie działa, sprawdź dziennik dodatku, klucze aktywnych kierowców, lokalny port, publiczny test /health i reguły tunelu. Dodatek nie wymaga uprawnień administratora do API Home Assistant.
