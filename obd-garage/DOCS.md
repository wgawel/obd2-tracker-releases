# OBD Tracker – wspólne auto

Dodatek dla jednego samochodu i zaufanych kierowców. Wymaga Home Assistant z obsługą aplikacji (dodatków) na amd64 lub aarch64. Każdy połączony telefon ma taki sam dostęp do danych auta, w tym do edycji i usuwania.

## Aktualizacja do 1.3.0

Zaktualizuj dodatek. Niczego nie trzeba łączyć od nowa. Wersja 1.3.0 dodaje główny telefon i przejmowanie adaptera OBD między telefonami. Starsze aplikacje działają dalej, ale nie czekają na główny telefon.

## Aktualizacja do 1.2.0

Zrób kopię dodatku i zaktualizuj go. Niczego nie trzeba łączyć od nowa: telefony z kluczami `driver_a_key` i `driver_b_key` działają dalej, starsza aplikacja też. Nowe telefony łączy się kodem QR. Książka serwisowa i logi przez serwer wymagają nowej aplikacji na telefonie.

## Instalacja

1. W Home Assistant otwórz **Ustawienia → Aplikacje (Dodatki) → Sklep → ⋮ → Repozytoria**. Dodaj `https://github.com/wgawel/obd2-tracker-releases`, a potem zainstaluj **OBD Tracker – wspólne auto**. Pierwsze budowanie obrazu może potrwać kilka minut.
2. W **Konfiguracji** wpisz w `public_url` adres, pod którym telefony znajdą serwer, np. `https://auto.example.com`. Bez ścieżki, koniecznie HTTPS.
3. W [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) dodaj trasę typu **Published application** z tego adresu na `http://192.168.1.20:8091`. Zastąp adres adresem LAN Home Assistant. Trasę głównego panelu HA zostaw bez zmian.
4. Portu 8091 nie przekierowuj na routerze. Osobny host musi przepuszczać żądania aplikacji bez logowania w przeglądarce i bez interaktywnego wyzwania. Nie buforuj odpowiedzi API.
5. Uruchom dodatek. `https://auto.example.com/health` powinno zwrócić `{"ok":true}`.

## Dodawanie telefonu

1. Otwórz **OBD Tracker** w menu Home Assistant i wybierz **Pokaż kod**. Kod możesz też pokazać na połączonym już telefonie: **Ustawienia → Kierowcy i serwer → Dodaj telefon**.
2. Na nowym telefonie zeskanuj kod aparatem albo wpisz go w aplikacji. Kod działa 10 minut i tylko raz.
3. Potwierdź adres serwera i wybierz **Połącz**.

Lista telefonów jest na tym samym ekranie. Po zgubieniu telefonu wybierz przy nim **Odłącz**. Pozostałe działają dalej.

Ekran dodatku w menu jest dostępny dla administratorów Home Assistant. Serwer trzyma tylko skróty kluczy, więc klucza nie da się odczytać z bazy.

## Konfiguracja

| Pole | Znaczenie |
| --- | --- |
| `public_url` | Adres HTTPS używany w kodach QR |
| `logs_token` | Opcjonalny token GitHub do przekazywania logów OBD do prywatnego repozytorium. Puste pole oznacza, że logi zostają na serwerze |
| `driver_a_key`, `driver_b_key` | Klucze starszych połączeń. Nowe telefony ich nie potrzebują |

Po każdej zmianie zapisz konfigurację i uruchom dodatek ponownie. Przy błędnej konfiguracji serwer odpowiada HTTP 503 i nie otwiera bazy. Dziennik wskazuje problem bez podawania kluczy.

## Statystyki w przeglądarce

W aplikacji wybierz **Kierowcy i serwer → Statystyki w przeglądarce**. Panel otworzy się od razu zalogowany, na 30 minut, tylko do odczytu. Pod głównym adresem serwera można też zalogować się dawnym kluczem kierowcy.

- Wybierz miesiąc, kierowcę i próg postoju. W **Podróże** wybierz podróż, nagranie i parametr wykresu. Przy nakładających się nagraniach wspólny czas jest liczony raz.
- Ślad GPS pojawia się bez zewnętrznych map. **Wczytaj mapę OSM** pobiera kafelki z tile.openstreetmap.org i może ujawnić obszar podróży. Dane mapy © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- **Pełne baki** porównują zużycie od pełnego do pełnego baku z OBD, dla przejazdów i dolewek wszystkich kierowców.
- Panel działa, kiedy telefony są wyłączone. Pokazuje stan z ostatniej synchronizacji.

## Dane i utrzymanie

- **Zawsze wspólne:** tankowania (ze stacją i licznikiem), nazwy kierowców, czas jazdy, dystans, paliwo i pokrycie odczytami w przedziałach około minuty.
- **Wspólna od nowej aplikacji, można wyłączyć na telefonie:** książka serwisowa z kosztami, warsztatami i terminami.
- **Po włączeniu na telefonie:** całe trasy (dokładny GPS, czasy, czujniki, kody usterek), zdjęcia faktur i logi OBD. Zdjęcia faktur zwykle zawierają nazwisko, adres i VIN. Dodatek przechowuje 100 ostatnich logów.
- Operator tunelu obsługuje ruch HTTPS.
- Bez sieci telefon zapisuje zmiany lokalnie. Wygrywa ostatnia edycja według zegara telefonu, dlatego włącz automatyczną datę i godzinę. Usunięcia też się synchronizują, więc wspólny rejestr nie zastępuje kopii zapasowej.
- Wszystko leży w katalogu `/data` dodatku: baza `garage.db`, `files` ze zdjęciami i `logs`. Obejmij dodatek regularnymi, zaszyfrowanymi kopiami HA i chroń je jak klucze. Po odtworzeniu starszej kopii połącz telefony ponownie, żeby pobrały historię od początku.

## Gdy coś nie działa

- **HTTP 502:** dodatek nie działa albo tunel wskazuje zły adres. Sprawdź dziennik dodatku i port 8091.
- **HTTP 503:** błąd konfiguracji. Popraw pole wskazane w dzienniku i uruchom dodatek ponownie. Klucze, jeśli je wpisujesz, mają 32–128 znaków (litery ASCII, cyfry, podkreślenie, łącznik) i muszą być różne.
- **HTTP 401 na telefonie:** telefon został odłączony albo zmienił się klucz. Połącz go nowym kodem. Dane na telefonie i serwerze zostają.
- **Kod nie działa:** wygasł, został już użyty albo wydano pięć nowszych. Pokaż nowy.
- Nie odinstalowuj dodatku, żeby coś naprawić. Usunęłoby to bazę.
