# GERECHT?

Ein Schweizer Demokratielabor für eine Lektion von 45 Minuten. Schülerinnen und Schüler entscheiden über einen von zehn Fällen, übernehmen eine Rolle und halten fest, ob ein Gegenargument ihre Regel verändert. Der eigene Entscheid und die Quellen stehen am Schluss auf einem A4-Blatt.

[Webausgabe auf citizenlab.ch](https://citizenlab.ch) · [Projekt und Downloads](https://github.com/jonashertner/citizenlab/releases)

## Auf dem Mac öffnen

Entpacke das ZIP und doppelklicke auf **GERECHT starten.command**. Das mitgelieferte Programm für Apple Silicon und Intel startet auf einer freien lokalen Adresse und öffnet den Browser. Solange das Terminalfenster offen ist, läuft das Labor. Mit Ctrl+C beendest du es.

Du kannst auch `public/index.html` direkt öffnen. Fallauswahl, Lernprofil, Rollentausch, schriftlicher Coach und Arbeitsblatt funktionieren vollständig offline. Für ein Live-Gespräch brauchst du eine Internetverbindung und ein Mikrofon. Der Sprachcoach läuft in der öffentlichen Webausgabe oder über den lokalen Server.

## Die zehn Fälle

| Fall | Frage |
| --- | --- |
| Pausenplatz | Wem gehört der Abend? |
| Stimmalter | Wann zählt deine Stimme? |
| Geldstrafe | Was wiegen hundert Franken? |
| Protest | Wer bekommt den Platz? |
| Teamfoto | Wer sieht das Teamfoto? |
| Haltestelle | Wo beginnt der Zugang? |
| Ferienjob | Wie lang ist ein Arbeitstag? |
| Einbürgerung | Wer erfährt die Gründe? |
| Restwasser | Was bleibt im Bach? |
| Quartierbudget | Wofür reicht unser Geld? |

Öffne **Alle 10 Fälle**, um eine Frage zu wählen. Mit den Pfeilen neben dem Fallnamen blätterst du durch die Sammlung.

## Dein OpenAI-Schlüssel

1. Öffne in der Webausgabe oder im lokalen Labor **Sprachcoach**.
2. Gib deinen eigenen OpenAI-API-Schlüssel in das verdeckte Feld ein. Bestätige, dass du als erwachsene Person mit deiner eigenen Stimme sprichst.
3. Wähle **Gespräch starten** und erlaube den Mikrofonzugriff. Mit **Gespräch beenden** oder beim Schliessen des Dialogs endet die Verbindung.

In der Webausgabe übermittelt der Browser den Schlüssel über HTTPS an den GERECHT?-Sprachdienst auf Cloudflare. In der Mac-Ausgabe übernimmt diesen Schritt der Server auf deinem Rechner. Beide tauschen den Schlüssel bei OpenAI gegen eine kurzlebige Realtime-Berechtigung ein. Nur mit dieser Berechtigung baut der Browser die WebRTC-Verbindung zu OpenAI auf. Die Anwendung schreibt den Schlüssel weder in Dateien noch in Browser-Speicher, URLs oder Protokolle. Die Stimme wird an OpenAI übertragen. Die Kosten laufen über das verwendete API-Projekt. Im Unterricht kann eine Lehrperson das Gespräch selbst vorführen. Der schriftliche Coach arbeitet für alle Altersstufen lokal.

Falls beim Serverstart `OPENAI_API_KEY` gesetzt ist, kannst du das Feld leer lassen. Ein eingegebener Schlüssel hat für dieses Gespräch Vorrang. Technische Grundlage sind [OpenAI Realtime](https://developers.openai.com/api/docs/guides/realtime) und die [Hinweise für Anwendungen mit Minderjährigen](https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance).

## Eine Lektion durchführen

- **10 Minuten einzeln.** Wähle Alter und Gemeinde. Lies den Fall und lege deine erste Regel fest. Beim ersten Rollenzug oder Einreichen der Begründung merkt sich das Labor diesen Wert.
- **15 Minuten zu dritt.** Zieht die Rollen, begründet eure Regeln und besprecht die Gegenfrage. Regler und Auswahlfelder lassen sich jederzeit ändern.
- **20 Minuten in der Klasse.** Vergleicht die Argumente mit der historischen Abstimmung, einem parlamentarischen Geschäft oder dem Gerichtsentscheid im jeweiligen Dossier. Druckt das Arbeitsblatt mit eurer Begründung und dem aktuellen Vorschlag aus.

Notizen bleiben im Sitzungsspeicher dieses Browser-Tabs. Jeder Fall behält seine eigenen Einträge. Der Browser kann Tabs bei einer Sitzungswiederherstellung wiederherstellen. Das Labor führt keine gemeinsame Klassendatenbank. Lokales Diktat und Vorlesen erscheinen nur mit verfügbarer deutscher Gerätesprache. Für externe Quellenlinks ist Internetzugang nötig.

Die zehn leeren Vorlagen für das Lernprofil Basel, 11 Jahre, gibt es gemeinsam als [A4-Klassensatz](public/arbeitsblaetter.pdf).

## Im Gedankenexperiment urteilen

Unter **Rollentausch** öffnet ihr das Gedankenexperiment. Haltet in Situation A einen Grundsatz fest. Deckt Situation B auf, formuliert den stärksten Einwand und erklärt, ob ihr eure Regel beibehaltet, ändert oder eine Tatsache klären müsst. Das Arbeitsblatt übernimmt eure Überlegungen. Die zehn Fallpaare sind für dieses Labor verfasst. Die Unterrichtsmethode greift den Wechsel zwischen konkretem Urteil und begründendem Prinzip auf, den Michael Sandel in *Justice* beschreibt. [Harvard-Kurs](https://sandel.scholars.harvard.edu/justice), [Kapitel 1, S. 27–29](https://courses.edx.org/c4x/HarvardX/ER22x/asset/Chapter_1_-_Doing_the_Right_Thing__21-30_.pdf).

## Eine eigene Regel-App bauen

In der **Regelwerkstatt** werden die Entscheidungen zu kleinen JavaScript-Programmen. Wählt einen Startpunkt, verändert eine Bedingung und probiert Eingaben aus. Sagt in der **Gegenprobe** drei Antworten voraus und diskutiert die Folgen. Über **Mini-App herunterladen** erhaltet ihr euer Programm als eigenständige HTML-Datei. Sie enthält euren Code und erfundene Beispiele. Alle Rechenschritte, die schriftliche Diskussion und der Export funktionieren offline.

## Aus dem Quellcode bauen

Vorausgesetzt werden Clang, Make, Python 3.8 oder neuer, `xxd` und libcurl mit Entwicklungskopfdateien. Unter Linux wird zusätzlich `lld` für den LTO-Build verwendet. Python dient dem Bauen und den Tests. Das laufende C11-Programm benötigt nur seine Datenbank und die Systembibliotheken.

```sh
make all
make test
make run
```

Die Standardadresse ist `http://127.0.0.1:8080/`. Ein anderer Port ist mit `make run PORT=8090` möglich. Für einen freien Port verwende `./build/gerecht build/gerecht.mmap 0`. Der Server gibt die gewählte Adresse aus. Das Programm bindet ausschliesslich an die lokale IPv4-Loopbackadresse.

```sh
curl 'http://127.0.0.1:8080/api/state?bfs=2701&age=11&dossier=0'
```

`GET /api/municipalities` liefert das Register. `GET /api/state` gibt den gewählten Fall, den altersgerechten Text und die Gemeindedaten aus. In den neun anderen Dossiers bleiben die Felder für diese Abstimmungszahlen leer. Nur das Stimmalter-Dossier zeigt Ergebnisse der genau bezeichneten eidgenössischen Abstimmung von 1991. Zum Abgleich der Daten siehe [Quellen und Zuordnung](data/SOURCES.md).

Der Server verwendet `kqueue` auf macOS und `epoll` auf Linux. Er verarbeitet Teilanfragen und Teilausgaben, prüft das mmap-Abbild beim Start und liest Gemeinden über einen direkten BFS-Index. Drei begrenzte libcurl-Arbeiter bearbeiten Sprachanfragen ausserhalb der Ereignisschleife. `make test` prüft auch die Schlüsselübergabe gegen einen lokalen Testdienst mit fiktiven Schlüsseln.

Alte mmap-Abbilder lassen sich aus den Quelldaten mit `make all` neu bauen. Der Compiler akzeptiert weiterhin `--swissdd-csv DATEI AUSGABE`. Bei der alten zwölfspaltigen Beispieldatei übernimmt er die Gemeindeidentitäten. Für historische Resultate erwartet er die acht Spalten in `data/municipalities.csv` mit den ausgezählten Ja- und gültigen Stimmen.


## Öffentlicher Betrieb und Lizenzen

GitHub Pages veröffentlicht den Inhalt von `public/`. Der schriftliche Unterrichtsteil ist vollständig in der HTML-Datei enthalten. Der optionale Cloudflare Worker unter `cloud/` tauscht den von einer erwachsenen Person eingegebenen Schlüssel gegen eine kurzlebige Sprachberechtigung. Er hat keinen eigenen OpenAI-Schlüssel und keine Datenbank. `node --test tests/worker.mjs` überprüft den Austausch mit einem lokalen Testdoppel. Der Worker lässt sich mit `npx wrangler deploy --config cloud/wrangler.jsonc` veröffentlichen.

Für die optionale Prüfung im Browser werden Playwright für Python, dessen Chromium und pypdf benötigt. `python3 tests/classroom.py` prüft alle zehn Gedankenexperimente, die drei Vorhersagen pro Fall, die exportierten Apps und die vollständigen A4-Blätter.

Der Programmcode steht unter der [MIT-Lizenz](LICENSE). Die für GERECHT? verfassten Unterrichtstexte, Arbeitsblätter und Illustrationen dürfen unter [CC BY 4.0](LICENSES/CC-BY-4.0.txt) verwendet und bearbeitet werden. Als Quellenangabe eignet sich **GERECHT? Schweizer Demokratielabor, Jonas Hertner und Mitwirkende, citizenlab.ch**. Bearbeitungen bitte kennzeichnen. Die mitgelieferten Schriften behalten die SIL Open Font License. Für die Daten und verlinkten Werke gelten ihre jeweiligen Bedingungen. [Herkunft, Bearbeitungen und Quellen](data/SOURCES.md).
