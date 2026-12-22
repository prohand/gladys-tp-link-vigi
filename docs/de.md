# TP-Link VIGI

Steuern Sie Ihre professionellen **TP-Link VIGI**-Kameras aus Gladys, **lokal**: Bilder, Echtzeit-Erkennungen (Bewegung, Person, Fahrzeug, Linienüberquerung…), Sirene, Privatmodus, LED und die Positionen schwenkbarer Kameras. Kein Cloud-Konto nötig: Die Integration spricht direkt mit den Kameras in Ihrem Netzwerk.

## Voraussetzungen

- **VIGI**-Kameras (C-Serie, zum Beispiel C340, C540V, C450) oder InSight im selben Netzwerk wie Gladys.
- Eine **feste IP-Adresse** für jede Kamera (DHCP-Reservierung im Router).
- Das **Passwort des `admin`-Kontos** der Kamera, das ihrer lokalen Weboberfläche (`https://<Kamera-IP>`). Verwenden Sie auf allen Kameras dasselbe Passwort.
- Für die Erkennungen: **ONVIF** auf der Kamera aktiviert (standardmäßig an) und die gewünschte Erkennung (Bewegung, Person, Fahrzeug…) in den Kameraeinstellungen aktiviert.
- Für die Bilder: der **RTSP**-Stream aktiviert (Port 554, standardmäßig an).

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **TP-Link VIGI** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container startet: Die Integration erscheint in der Liste.

## Konfiguration

Im Reiter **Konfiguration** der Integration:

| Feld                                 | Zweck                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Kameraadressen                       | IP-Adressen der Kameras, durch Kommas getrennt (`192.168.1.20, 192.168.1.21`).  |
| Benutzername                         | Lokales Konto der Kameras, `admin` bei VIGI-Kameras.                            |
| Passwort                             | Passwort dieses Kontos.                                                         |
| Echtzeit-Erkennungen (ONVIF)         | Empfängt Bewegungs-, Personen-, Fahrzeugerkennungen… sobald sie auftreten.      |
| Bildaktualisierung (s)               | Abstand zwischen zwei an Gladys gesendeten Bildern (60 s, 0 = nur auf Anfrage). |
| Aktualisierung der Einstellungen (s) | Wie oft die Schalter der Kameras gelesen werden (mindestens eine Minute).       |

Speichern Sie und klicken Sie auf **Kameras testen**: Die Meldung nennt die erreichbaren Kameras (Name, Modell) und den Fehlergrund der anderen. Nach mehreren abgelehnten Passwörtern sperrt die Kamera ihr Konto für einige Minuten: Die Integration wartet dann 5 Minuten bis zum nächsten Versuch.

Öffnen Sie danach den Reiter **Erkennung** und fügen Sie die gefundenen Kameras hinzu.

## Geräte

Jede Kamera wird ein Gladys-Gerät mit den Funktionen, die sie unterstützt:

- **Bild**: das Kamerabild, im Kamera-Widget des Dashboards angezeigt und per Nachricht versendbar.
- **Erkennung**: 1, solange eine Erkennung läuft (Bewegung, Person, Fahrzeug…).
- **Bewegungserkennung**: schaltet die Erkennung der Kamera ein oder aus.
- **Alarm bei Erkennung**: schaltet den akustischen und optischen Alarm bei einer Erkennung ein oder aus.
- **Sirene**: löst den Kameraalarm manuell aus (die Kamera beendet ihn nach einigen Sekunden).
- **Status-LED** und **Privatmodus** (Objektiv abgedeckt).
- **Position** (schwenkbare Kameras): fährt eine in der VIGI-App gespeicherte Position an.

Antwortet eine Kamera nicht mehr, zeigt ihr Abzeichen „nicht erreichbar“; sie wird alle 5 Minuten erneut gesucht.

## Szenen und Dashboards

**Szenenauslöser**:

- **VIGI-Erkennung**: Eine Kamera hat etwas erkannt. Filter: die Kamera, die Erkennungsarten (Bewegung, Person, Fahrzeug, Linienüberquerung, Eindringen, Sabotage, Herumlungern, ungewöhnliches Geräusch, andere intelligente Erkennung). Variablen: `detection_type`, `camera_name`.
- **VIGI-Kamera nicht erreichbar** und **VIGI-Kamera wieder online**: Eine Kamera antwortet nicht mehr oder wieder. Variable: `camera_name`.

**Szenenaktionen**:

- **VIGI-Bild aufnehmen**: nimmt ein aktuelles Bild auf; danach mit der Gladys-Aktion „Kamerabild senden“ verschicken. Ausgabe: `captured` (wahr, wenn das Bild aufgenommen wurde).
- **VIGI-Sirene auslösen** / **VIGI-Sirene stoppen**.
- **VIGI-Position anfahren**: richtet eine schwenkbare Kamera auf eine gespeicherte Position aus (Positionsnummer).

**Widget „VIGI-Kameras“**: das letzte Bild einer Kamera (in den Widget-Einstellungen gewählt, sonst die erste), der Status jeder Kamera mit ihrer letzten Erkennung und die Schnellzugriffe „Neues Bild“, „Sirene“ (mit Bestätigung) und „Sirene aus“.

## Datenschutz

Alles bleibt in Ihrem lokalen Netzwerk: Bilder und Passwort verlassen nie Ihr Zuhause. Das Passwort wird nie in die Protokolle geschrieben.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-tp-link-vigi/issues).
