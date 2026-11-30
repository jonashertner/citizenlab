# Daten und Quellen

Stand der Unterrichtstexte ist der 30. November 2026. `labor.json` enthält 24 für den Unterricht entworfene Fälle sowie die direkten Links und Fundstellen für die rechtlichen und politischen Vergleiche. Alle Zusammenfassungen und Rollenfragen sind redaktionell formuliert. Die Lesespuren enthalten eigene Fragen zu den genannten Werken.

Der Rechercheführer nennt zu jedem Unterrichtsfall die Originaldokumente, zwei weiterführende Aufgaben und die Herkunft der verwendeten Portale. Er verlinkt auch die drei Sammlungen von rnckp mit ihrem geprüften Verzeichnisstand. Für die Regelwerkstatt führt er zu den Trainingsdaten von Apertus und zu SwissLegalEvals. [Quellen für den Unterricht](RECHERCHE.md)

## Gemeinden und Abstimmung

Die 2 110 Gemeinden entsprechen dem BFS-Register vom 29. November 2026. Die Sprachangabe stammt aus der BFS-Klassifikation der Sprachgebiete und beschreibt die Gemeinde statistisch. Die Unterrichtssprache lässt sich unabhängig von der Gemeinde wählen.

Vorlage 369 vom 3. März 1991 betraf die Senkung des eidgenössischen Stimm- und Wahlrechtsalters von 20 auf 18 Jahre. Für alle drei geografischen Ebenen verwendet diese Ausgabe dieselbe Ergebnistabelle des BFS bei Swissvotes. Schweizweit sind darin 981 425 Ja-Stimmen bei 1 349 072 gültigen Stimmen ausgewiesen. Die Anzeige berechnet den Ja-Anteil auf eine Dezimalstelle. Die ausgewiesene Genauigkeit ist wichtig, weil die Erwahrung und die statistische Aufbereitung geringfügig unterschiedliche Zählstände enthalten. [Vorlage, Ergebnistabelle und Erwahrung bei Swissvotes](https://swissvotes.ch/vote/369).

Für den Gemeindevergleich müssen die BFS-Nummer und der historische Identifikator in den beiden Gemeinde-Snapshots übereinstimmen. Zudem muss der Name in der Ergebnistabelle mit dem heutigen Register übereinstimmen und eine positive Zahl gültiger Stimmen vorliegen. Diese konservative Zuordnung ergibt 843 Gemeindewerte. Veränderungen des Gemeindegebiets oder des Namens können deshalb zu einer leeren Anzeige führen. Für die Kantonszeile nimmt das Labor den Kanton, zu dem die Gemeinde laut heutigem Register gehört, und zeigt dessen Ergebnis von 1991. Hat die Gemeinde seither den Kanton gewechselt, ist dies das damalige Ergebnis ihres heutigen Kantons. Die übrigen 23 Dossiers führen keine geografische Vergleichsgrafik zu dieser Abstimmung. Die Quellen im jeweiligen Fall bezeichnen dessen eigenes Thema.

## Reproduzieren

Lege für die vier Originaldateien ein eigenes Verzeichnis ausserhalb von `data/` an und verwende die angegebenen Dateinamen. `python3 tools/import_vote.py QUELLVERZEICHNIS data/municipalities.csv` erzeugt die mitgelieferte CSV-Datei. Der Standardbuild nutzt die lokale CSV und benötigt keine Netzverbindung.

| Lokale Quelldatei | Quelle | SHA-256 der verwendeten Datei |
| --- | --- | --- |
| `municipalities.csv` | [BFS, Gemeindestand 29. November 2026](https://www.agvchapp.bfs.admin.ch/api/communes/snapshot?date=29-11-2026) | `e0748c06c754dbde20f04425a7f58c2a718e77982ea10fb8f969ac9d21a83b7d` |
| `bfs-levels.csv` | [BFS, Raumgliederungen und Sprachgebiete](https://www.agvchapp.bfs.admin.ch/api/communes/levels?date=29-11-2026&labelLanguages=de) | `3eb17ba1810e052dcce41fce55d11af7567cbaf78903492c507fe32d9c7bb1d0` |
| `muni-1991.csv` | [BFS, Gemeindestand am Abstimmungstag](https://www.agvchapp.bfs.admin.ch/api/communes/snapshot?date=03-03-1991) | `fe60157934049513b581d892237139079e947bf03b0da3552df99d9c35f81445` |
| `stimmrechtsalter-1991.xlsx` | [Swissvotes/BFS, Vorlage 369, Blätter «Kantone» und «Gemeinden»](https://swissvotes.ch/vote/369.00/staatsebenen-de.xlsx) | `0ec347d0d4feb803ff37f37ce892e054d1e28051d0018d0676e344a01c82c9ba` |

`swissdd_sample.csv` ist die unveränderte Beispieldatei des Ausgangsprojekts. Ihre nicht belegten Prozentangaben fliessen nicht in das Labor ein.

## Schriften und Bildtafel

Hedvig Letters Serif und DM Sans sind lokal eingebettete Schriften unter der SIL Open Font License. Die Lizenztexte stehen in `ui/fonts` und in der eigenständigen HTML-Datei. Das Winterdorf und die 24 einzeln gemalten Kalenderbilder in `ui/advent-village.webp`, `ui/advent-first.webp` und `ui/advent-stories.webp` wurden für diese Ausgabe mit ImageGen illustriert. In der Webausgabe lassen sich die einzelnen Bilder aus `public/illustrations/` vergrössern. Die gemalten Szenen stellen die Unterrichtsfälle dar. Der Streit um den St. Galler Globus ist historisch belegt. Die Gesprächsrollen dazu sind erfunden. [Kanton Zürich zum Bau des zweiten Globus](https://www.zh.ch/de/news-uebersicht/medienmitteilungen/2009/07/170.html)

Schriftquellen sind das [Projekt Hedvig Letters von Kanon Foundry](https://github.com/KanonFoundry/HedvigLetters) und das [Projekt DM Sans](https://github.com/googlefonts/dm-fonts).


## Weiterverwendung

Die eigenen Falltexte, Fallpaare, Aufgaben und Illustrationen stehen unter CC BY 4.0. Die Schriften behalten die beigefügten OFL-Lizenzen. Gemeindeidentitäten und Zählwerte stammen aus den oben genannten Quellen. Die bearbeitete Tabelle verbindet Registerstände und errechnet Anteile aus den Stimmen. Das Quellenverzeichnis nennt die beteiligten Stellen, Stichtage und Bearbeitungsschritte. Swissvotes bezeichnet seinen Datensatz und sein Codebuch als CC BY 4.0. [Lizenzhinweis von Swissvotes](https://swissvotes.ch/page/dataset). Verlinkte Urteile, Erlasse, politische Dokumente und literarische Werke behalten ihren eigenen Status.

Die verlinkten Fedlex-Sprachfassungen stehen in `fedlex-languages.json`. Die Abgleiche vom 29. und 30. November 2026 erfassten über den [Fedlex-SPARQL-Dienst](https://fedlex.data.admin.ch/sparqlendpoint) für jeden verwendeten Erlass die jüngste an diesem Tag anwendbare Fassung und deren publizierte Sprachfassungen. Der Unterricht verlinkt auf den Artikel. Bei den Rechercheaufträgen bleiben die Originaldokumente mit den im Auftrag genannten Suchwörtern verknüpft.

Für weitere Artikel von Bundesbehörden enthält `source-editions.json` die Sprachfassungen, welche die Herausgeber selbst als Übersetzungen verknüpfen. Die Zielartikel wurden auf gemeinsame Artikelkennung und Sprache geprüft.
