# Erkenntnisse: Software bauen mit KI

Was sich in diesem Repo bewährt hat und in ein grosses Firmenprojekt gehört
(viele Teams, mehrsprachig, barrierefrei, sensible Daten). Neueste Einträge
jeweils am Ende ihres Abschnitts, mit Datum.

## 1. Kontext: was Claude in jeder Session weiss

- **`CLAUDE.md` im Repo** wird beim Start jeder Session einmal ganz geladen
  und gilt die ganze Session. Kurz halten: jede Zeile kostet in jeder Session
  Platz. Gepflegt wie Code, mit Review. Macht Claude einen Fehler zweimal,
  kommt eine Zeile dazu. (2026-12-12)
- **Drei Ebenen** (2026-12-12):

  | Datei                         | Für wen               | In git |
  | ----------------------------- | --------------------- | ------ |
  | `CLAUDE.md`                   | alle im Team          | ja     |
  | `CLAUDE.local.md`             | eine Person, ein Repo | nein   |
  | Memory (`~/.claude/projects`) | was Claude sich merkt | nein   |

- **Projektregeln gehören ins Repo, nicht ins Memory.** Memory ist lokal, pro
  Rechner und pro Projekt; ein Kollege sieht es nie. Das Memory von Claude
  Code ist getrennt vom Memory im Claude-Chat (Desktop/Web). (2026-12-13)
- `CLAUDE.md` in **Unterordnern** (z. B. `apps/api/CLAUDE.md`) wird erst
  geladen, wenn dort gearbeitet wird: gut für grosse Monorepos mit vielen
  Teams. (2026-12-12)
- Beim Übertragen alter Regeln aufräumen: Regeln altern mit dem Framework
  (z. B. „OnPush überall setzen“ ist ab Angular 22 Standard). (2026-12-12)

## 2. Einstellungen und Leitplanken

- **Bitten vs. Garantien:** `CLAUDE.md` und Skills sind Bitten, Hooks und CI
  sind Garantien. Was nie passieren darf, gehört in Hooks/CI/Rechte.
  (2026-12-12)
- **Ebenen der Settings**, die oberste gewinnt (2026-12-13):

  | Ebene                         | Inhalt                                                     |
  | ----------------------------- | ---------------------------------------------------------- |
  | Managed Settings (IT)         | Secrets sperren, Force-Push verbieten, erlaubte MCP-Server |
  | `.claude/settings.local.json` | persönlich, ein Repo                                       |
  | `.claude/settings.json`       | Team: erlaubte Befehle, Hooks                              |
  | `~/.claude/settings.json`     | persönlich, alle Projekte                                  |

  Managed Settings liegen **nicht im Repo**, sondern an einem Systempfad
  (verteilt per Intune/Jamf/GPO) oder kommen über die Admin-Konsole. Eine
  Repo-Datei kann sie nicht aufheben.

- **Hooks**: in `.claude/settings.json` angemeldet (Ereignis + `matcher`), das
  Skript liegt irgendwo im Repo (hier `tools/claude/`). Das Skript bekommt JSON
  auf stdin; Exit 0 = weiter, Exit 2 = blockieren bzw. Rückmeldung an Claude
  (Text auf stderr). (2026-12-12)
- **Hooks, die Text nach Mustern prüfen, sind grob:** Der Secrets-Guard hat
  auch Befehle geblockt, in denen `.env` nur als Wort vorkam. Gut als Netz,
  kein Ersatz für echte Rechte (Secrets gar nicht lesbar machen). (2026-12-12)
- **Hooks und CI mit denselben Konfigurationsdateien** (`eslint.config.mjs`,
  `.prettierrc`), sonst „lokal grün, CI rot“. (2026-12-12)
- **Schichten:** Hook pro Edit → lokale Tests vor Commit → CI nach Push →
  Branch-Schutz vor Merge. Die CI ist die eigentliche Qualitätsgrenze, Hooks
  sind Komfort. (2026-12-13)
- **Windows:** `CLAUDE_PROJECT_DIR` kann in Git Bash als `/d/...` ankommen;
  Hook-Skripte bestimmen den Repo-Pfad besser selbst. (2026-12-12)
- **Ein Hook läuft mit den Rechten des Benutzers.** Für Windows ist er ein
  ganz normales Programm; was er darf, begrenzt nur sein eigener Code. Unser
  Format-Hook hat deshalb eine Datei ausserhalb des Repos formatiert (die
  Plan-Datei auf `C:`), weil seine Pfadprüfung falsch war. (2026-12-13)
- **`path.relative()` über Windows-Laufwerke** gibt einen absoluten Pfad
  zurück (`C:\...`), nicht einen mit `..`. Eine Prüfung „beginnt mit `..`“
  lässt Dateien auf anderen Laufwerken durch. Richtig: echte Pfade auflösen
  (`realpath`, gegen Links/Junctions), dann `isAbsolute(rel)` und `..`
  prüfen, und dafür Tests schreiben, die in der CI laufen. (2026-12-13)
- **Der `reviewer`-Agent hat sich sofort bezahlt gemacht:** Auf meinen ersten
  Fix hin fand er vier weitere Lücken (2026-12-13):
  - **Hardlinks:** Ein Hardlink im Repo teilt seinen Inhalt mit einer Datei
    ausserhalb, und keine Pfadprüfung sieht das. Lösung: Dateien mit mehr
    als einem Namen (`nlink > 1`) abweisen.
  - **Prüfen und Benutzen mit demselben Pfad:** Geprüft wurde der aufgelöste
    Pfad, ESLint und Prettier bekamen aber den rohen. Lösung: Der Hook liest
    und schreibt selbst, nur über den geprüften Pfad, und prüft direkt vor
    dem Schreiben noch einmal. Ein kleines Zeitfenster bleibt, schliessen
    kann es nur ein Container.
  - **Tests, die in der CI gar nicht laufen:** Die Laufwerksfälle waren
    unter Linux übersprungen. Mit `path.win32` laufen sie überall.
  - **Funktion getestet, Hook nicht:** Ein Integrationstest startet jetzt
    den Hook selbst.
- **Ohne Container hat Claude Code die Rechte des Benutzers**, also
  grundsätzlich Zugriff auf alle seine Dateien. Bremsen sind Arbeitsverzeichnis,
  `deny`-Regeln (nur für die Datei-Werkzeuge, nicht für Shell-Befehle) und
  das Verhalten des Modells, aber keine Wand. Was Claude liest, geht als
  Kontext an die API. (2026-12-13)
- **Im Devcontainer** läuft unter Windows nur das VS-Code-Fenster; die
  Erweiterungen, also auch Claude Code mit allen Werkzeugen, Hooks und
  MCP-Servern, laufen im Container und sehen nur das Repo. Türen, die bewusst
  entschieden werden müssen: VS Code reicht Git-Zugangsdaten und SSH-Agent
  standardmässig hinein, kopiert die `.gitconfig`, Zwischenablage und
  weitergeleitete Ports. Daten an die API begrenzt der Container nicht, dafür
  braucht es Netzwerk-Firewall und Vereinbarungen mit dem Anbieter. Memory
  und Login von Claude Code brauchen ein eigenes Volume. (2026-12-13)
- **Wie IDEs mit Devcontainern arbeiten** (2026-12-13):
  - **VS Code:** Die Erweiterung „Dev Containers“ baut den Container und
    installiert darin den VS Code Server. Unter Windows bleibt nur die
    Oberfläche (Fenster, Editor, Themes); Dateizugriff, TypeScript, ESLint,
    Terminals und alle Erweiterungen, die Code anfassen (auch Claude Code),
    laufen im Container. Kein Remote Desktop: gezeichnet wird lokal, nur
    Daten und Ergebnisse gehen hin und her. Gleicher Mechanismus wie
    Remote-SSH, WSL und Codespaces.
  - **IntelliJ / JetBrains:** „Remote Development“ über Gateway oder direkt
    aus der IDE: Im Container läuft die volle IDE als Backend (Indexierung,
    Inspektionen, Build, Terminal, Plugins), lokal nur ein dünner Client.
    Liest dieselbe `devcontainer.json`. Braucht im Container mehrere GB RAM
    (VS Code Server: einige hundert MB). Verhalten des Claude-Code-Plugins
    im Remote-Modus vor dem Rollout prüfen.
  - **Kein Schutz:** Docker nur als „Remote Interpreter“ in IntelliJ: Dann
    laufen nur Build und Tests im Container, die IDE und ihre Plugins haben
    weiter Zugriff auf den ganzen Rechner.
  - **Wo der Code liegt:** Ordner einbinden (Standard, Dateien auf der
    Windows-Platte, unter Windows langsam bei vielen kleinen Dateien) oder
    „Clone Repository in Container Volume“ (nur in Docker, schneller und
    besser abgeschottet). In beiden Fällen sieht der Container nur das Repo.
  - **Tempo unter Windows:** Editor, Rechenleistung und Ports kaum
    langsamer. Langsam ist ein von `D:\` eingebundenes Repo bei vielen
    kleinen Dateien (`node_modules`, Nx-Cache, TypeScript): oft ein
    Vielfaches, und Datei-Überwachung schlägt unzuverlässig an. Abhilfe:
    `node_modules` und Cache in ein Docker-Volume, oder das Repo gleich im
    Container-Volume bzw. in WSL2 klonen; dann oft sogar schneller als
    direkt unter Windows (kein NTFS-Overhead, kein Virenscanner pro Datei).
    Kosten: einige GB RAM für die Docker-VM (`.wslconfig`), erster Build
    einige Minuten. Vor einer Entscheidung messen: `npm ci` und
    `nx run-many -t build test` nativ, eingebunden und im Volume.
  - **Memory und Login im Container:** `~/.claude` (Memory, persönliche
    Settings, Login, Pläne) liegt auf dem Host und ist im Container nicht da;
    der Memory-Ordner ist zudem nach dem Projektpfad benannt, der im
    Container anders lautet. Ein geklontes Repo bringt auch kein
    `CLAUDE.local.md` mit (gitignored). Nicht das ganze `~/.claude` des
    Hosts einbinden (Memory und Verlauf aller Projekte, Login-Daten), sondern
    ein eigenes Docker-Volume für `~/.claude` im Container. Teamwissen
    gehört ohnehin in `CLAUDE.md`, dann ist ein verlorenes Memory kein
    Problem.
  - **Gemessen in diesem Repo** (2026-12-13, Windows 11, Docker Desktop,
    Repo als Ordner aus Windows eingebunden, also die langsame Variante):
    Build aller Apps ohne Cache nativ 43 s, im Container 87 s; die ganze
    Suite (lint, typecheck, test, build, e2e) nativ etwa 38 s, im Container
    402 s. Die Variante „Clone in Container Volume“ ist noch zu messen.
    Fazit: Eingebunden aus Windows ist für Node-Monorepos zu langsam.
  - **Das Claude-Code-Feature** für Devcontainer installiert
    `init-firewall.sh` mit, auch wenn man keine Firewall will. Ohne `sudo`
    für den Benutzer kann sie nicht laufen und bleibt untätig; mit `sudo`
    könnte jeder Prozess im Container sie (oder Schlimmeres) als root
    ausführen. Darum: kein `sudo` für den Entwicklungsbenutzer.
  - **VS Code reicht mehr durch als Dateien** (gefunden vom Reviewer): neben
    Git-Zugangsdaten auch den SSH-Agent des Hosts (`SSH_AUTH_SOCK`), einen
    gpg-agent und die Docker-Registry-Logins. Liegt im SSH-Agent der
    Schlüssel für den Produktionsserver, kann jeder Prozess im Container sich
    dort anmelden, ohne eine Datei des Hosts zu sehen. Gegenmittel:
    `remoteEnv.SSH_AUTH_SOCK = ""`, in den Benutzer-Settings
    `dev.containers.dockerCredentialHelper` und
    `dev.containers.gpgAgentForwarding` aus. Und VS Code leitet jeden Port
    automatisch zum Host weiter, auf dem im Container etwas lauscht, auch
    die Datenbank: `onAutoForward: ignore` für solche Ports. (2026-12-13)
  - **Einfacher als Compose:** Postgres im selben Container (eigenes Volume,
    Start per `postStartCommand`, nur auf localhost, Port nicht
    weitergeleitet). Damit funktionieren
    beide Varianten (eingebunden, Volume) gleich, und es gibt keine
    Compose-Mounts, die versehentlich einen übergeordneten Windows-Ordner
    einbinden.
  - **Für das Firmenprojekt:** eine `devcontainer.json` pro Repo für alle
    IDEs; RAM der Entwicklerrechner einplanen, oder die Container zentral
    betreiben (Codespaces, JetBrains CodeCanvas), sodass Code und sensible
    Daten gar nicht auf dem Laptop liegen.
- **Reviewer-Agent ersetzt kein menschliches Review.** Er hat frischen
  Kontext und darf nur prüfen, aber er ist dasselbe Modell mit denselben
  blinden Flecken, und sein Auftrag bestimmt, was er sucht. Reihenfolge im
  Team: Reviewer-Agent → menschliches Review im Pull Request → CI; bei
  Sicherheitsthemen zusätzlich Security. (2026-12-13)
- **Sandbox-Grenzen laut Claude-Code-Doku** (2026-12-13):
  - Auf nativem Windows gibt es keine Sandbox; nur in WSL2, macOS, Linux.
  - Die Bash-Sandbox begrenzt nur Shell-Befehle. Datei-Werkzeuge,
    MCP-Server und Hooks laufen ausserhalb.
  - Hooks werden nur eingesperrt, wenn ganz Claude Code in einem Container,
    einer VM oder der Sandbox-Laufzeit läuft.
- **Für das Firmenprojekt:** Claude Code pro Repo im **Devcontainer** laufen
  lassen, der nur das Repo sieht: die einzige echte Grenze für Hooks, MCP und
  Befehle. Sandbox-Pflicht über Managed Settings erzwingen (dort, wo sie
  verfügbar ist). Hook-Code wie Produktionscode behandeln: Review und Tests.
  (2026-12-13)

## 3. Agenten (Subagents)

- Eine Markdown-Datei pro Agent in `.claude/agents/` (Frontmatter: `name`,
  `description`, `tools`, `model`). Beim Start wird **nur das Frontmatter**
  geladen, der Auftrag erst beim Aufruf (progressive disclosure). Neue Agenten
  werden sogar mitten in der Session erkannt. (2026-12-13)
- **Die `description` entscheidet**, ob Claude den Agenten von selbst
  einsetzt. Sie sagt, _wann_ er gebraucht wird, nicht nur _was_ er ist.
  (2026-12-13)
- **Der Nutzen kommt nicht von der Rolle**, sondern von: frischem Kontext
  (unabhängiges Review), Kontext sparen (breite Suchen), eingeschränkten
  Rechten, Parallelität. Ein virtuelles Team (Projektleiter, Entwickler,
  Architekt, Tester) verliert bei jeder Übergabe Kontext und kostet mehr.
  Entwickeln und Planen bleibt in einer Session mit dem Menschen. Prüffrage:
  „Was fängt der Agent ab, was die CI nicht abfängt?“ (2026-12-13)
- **`reviewer`** (read-only) ist der Agent mit dem grössten Nutzen. Grenze:
  er braucht Bash für `git diff`, „nur lesen“ ist dort eine Anweisung, keine
  Garantie. Hart absichern geht mit einem Hook. (2026-12-13)
- **Wird eine Route für Anonyme geöffnet, dem Review gezielt die Frage
  „was steht in der Antwort?“ mitgeben.** Claude hatte geprüft, _wer_ an
  welche Route kommt, und alles war dicht. Erst der Reviewer sah, dass die
  geöffnete Route noch Felder mitlieferte, die für eingeloggte Nutzer gedacht
  waren (hier: wann der Besitzer lernt), und dass der Zustand „noch nichts
  freigegeben“ in einer Fehlerseite endete. Abhilfe: ein eigenes, schmales
  Antwortschema für das neue Publikum, das der Serializer durchsetzt.
  (2026-12-17)
- **Den Reviewer nach Zustand fragen lassen, nicht nur nach Rechten.** Claude
  hatte eine Auswahl des Nutzers (welche Sprache) auf dem Server gespeichert
  und jede Anfrage danach beantwortet; Tests und Rechteprüfung waren grün.
  Erst das Review spielte zwei offene Tabs durch: der eine zeigte noch das
  Alte und bekam schon das Neue. Kontext, der eine Antwort bestimmt, gehört
  in die Anfrage (Pfad, Parameter); gespeicherte Auswahl ist nur ein
  Startwert. In Review-Aufträgen ausdrücklich nach „mehrere Tabs / Geräte
  gleichzeitig" fragen. (2026-12-18)
- **Einen Test für ein Rennen gegenprüfen: besteht er auch ohne den Schutz?**
  Claude schrieb einen Test „zwei Admins deaktivieren sich gleichzeitig“ mit
  zwei parallelen Aufrufen. Die Gegenprobe (Sperre entfernt) zeigte: grün
  auch ohne Schutz, weil die Aufrufe in der Praxis nacheinander liefen. Erst
  ein Test, der die eine Transaktion nach ihrer Prüfung offen hält, fängt
  den Fehler. Bei Nebenläufigkeit vom Agenten immer die Gegenprobe
  verlangen. (2026-12-18)
- **Grüne Tests decken nur die Umgebung ab, in der sie laufen.** Eine
  Offline-Funktion bestand alle Unit- und e2e-Tests. Erst der Reviewer mit
  frischem Kontext las im Code des Service Workers nach, der nur im
  Produktions-Build läuft, und sah: Er beantwortet fehlgeschlagene Anfragen
  selbst mit 504, die Erkennung von „offline“ hätte dort nie gegriffen. Im
  Review-Auftrag ausdrücklich fragen, was in Produktion anders läuft als in
  den Tests (Service Worker, Proxy, Build-Flags), und Behauptungen über
  Bibliotheken am installierten Code prüfen lassen. (2026-12-19)

## 4. Skills

- Ein Ordner `.claude/skills/<name>/` mit `SKILL.md` plus Vorlagen und
  Skripten. Wie bei Agenten ist nur Name und Beschreibung immer geladen.
  Aufruf automatisch über die Beschreibung oder direkt mit `/<name>`.
  (2026-12-13)
- **Skill vs. Agent:** Skill = Wissen und Ablauf in der eigenen Session;
  Agent = eigener Arbeiter mit frischem Kontext, gibt nur das Ergebnis zurück.
  (2026-12-13)
- **Deterministisches in Generatoren, Urteil in Skills:** Ein Nx-Generator legt
  Struktur immer gleich an; der Skill ruft ihn auf und füllt den Rest.
  (2026-12-13)
- **Nicht auf Vorrat schreiben:** gute Skills entstehen aus echter
  Wiederholung, sonst beschreiben sie einen Ablauf, den es nicht gibt.
  (2026-12-13)
- **Kandidaten** (Stand 2026-12-13):

  | Skill           | Was                                         | Firmenprojekt                                               | Status                     |
  | --------------- | ------------------------------------------- | ----------------------------------------------------------- | -------------------------- |
  | `adr`           | Architektur-Entscheidung festhalten         | Entscheidungen über viele Teams nachvollziehbar             | ✅ gebaut                  |
  | `feature-lib`   | Feature-Lib + ui-Lib, Store, Tags, Tests    | einheitliche Module im grossen Monorepo                     | nach Phase 2 der Lern-App  |
  | `api-endpoint`  | Route mit JSON-Schema, SQL, Test            | API-first mit OpenAPI-Verträgen                             | nach Phase 2               |
  | `migration`     | SQL-Migration + Test gegen Wegwerf-DB       | sichere Schemaänderungen im Betrieb                         | nach Phase 2               |
  | `a11y-check`    | Seite mit Playwright + axe prüfen           | Pflicht für ein Versicherungsportal (WCAG 2.2 AA, eCH-0059) | wenn die Lern-App-UI steht |
  | `i18n`          | Texte übersetzbar machen, Schlüssel pflegen | Portal in DE/FR/IT/EN                                       | wenn die Lern-App-UI steht |
  | `release-check` | was vor einem Deploy zu tun ist             | Release-Checkliste pro Team                                 | offen                      |

## 5. Verteilung im Unternehmen

- **Plugins** bündeln Skills, Agenten, Hooks und MCP-Konfiguration; ein
  interner Marketplace verteilt sie an alle Teams. Ein Plattform-Team pflegt
  sie. (2026-12-13)
- **ADRs auf zwei Ebenen:** übergreifend in einem zentralen Architektur-Repo
  (Plattform, Auth, Design-System), lokal pro Team-Repo. Derselbe Skill für
  beide. (2026-12-13)
- **Sensible Daten (Gesundheitsdaten):** früh mit Security und Datenschutz
  klären, was KI-Werkzeuge sehen dürfen. Keine Produktivdaten, MCP-Zugriff auf
  Datenbanken nur auf Testdaten, Sperren über Managed Settings. (2026-12-13)

## 6. Arbeitsweise

- Qualität hängt an **Kontext, Leitplanken und kleinen Aufträgen**, weniger am
  Prompt. Der Mensch entscheidet Architektur und Schnitt, Claude setzt um und
  prüft selbst, der Mensch reviewt. (2026-12-12)
- Ablauf für grössere Vorhaben: Fundament (`CLAUDE.md`, Hooks) → Spezifikation
  im Plan Mode mit ADRs → dünner vertikaler Schnitt mit Tests → Skills
  herausziehen → in die Breite, parallel in Worktrees. (2026-12-12)
- **Typische Fehler:** zu grosse Aufträge, kein klares Ende-Kriterium ohne
  Tests, eine endlose Session, Ergebnisse ohne Diff-Lesen übernehmen.
  (2026-12-12)
- **Formatierung einmal für alles**, als eigener Commit, dessen Hash in
  `.git-blame-ignore-revs` steht (GitHub liest sie von selbst). Dazu
  `.gitattributes` mit `eol=lf`, damit Windows und CI gleich prüfen.
  (2026-12-12)
- **GitHub CLI (`gh`)** gibt Claude Zugriff auf Actions, Issues und PRs: CI
  nach dem Push beobachten, Logs fehlgeschlagener Läufe lesen. (2026-12-13)
- **Bibliotheks-APIs am installierten Paket prüfen, nicht aus dem
  Gedächtnis planen.** Claude plant mit dem Stand seines Trainings; nach einem
  Major-Release kann die API ganz anders aussehen. Ein kurzer Probelauf vor
  dem ersten Code zeigt das, bevor Datenmodell und Tests darauf aufbauen. Als
  festen Schritt in Pläne aufnehmen. (2026-12-13)
- **Debug-Reste der KI aus Tests fernhalten.** Claude baut sich beim
  Nachprüfen Hilfszeilen ein, z. B. einen Screenshot an einen absoluten Pfad
  des eigenen Rechners. Die bleiben gern stehen und schreiben dann bei jedem
  Lauf fremde Ordner ins Repo (mit Benutzername im Pfad). Ein Review mit
  frischem Kontext vor jedem Commit findet so etwas; `git status` nach dem
  Testlauf auch. (2026-12-13)
- Tests, die Elemente wie ein Mensch über Rolle und zugänglichen Namen suchen,
  finden nebenbei Barrierefreiheits-Fehler, die niemand gesucht hat: Deko-
  Nummern und CSS-Pfeile landeten im Namen von Links und wurden vom
  Screenreader mitgelesen. Wenn ein solcher Test scheitert, zuerst fragen, ob
  der Name für Nutzer falsch ist, statt den Test aufzuweichen. (2026-12-14)
- **Neue Tests gegen den alten Code laufen lassen.** Claude schreibt zu einem
  Fix gern Tests, die auch ohne den Fix grün wären: Sie sehen nach Abdeckung
  aus, prüfen aber nichts. Die Gegenprobe ist billig (alte Datei kurz
  zurücklegen, Tests laufen lassen) und gehört vor jeden Commit eines Fixes.
  Ebenso: Bei Gesten, Animationen und allem mit Zeit fand erst das Review mit
  frischem Kontext die Wettläufe (Zustand hinkt der Animation hinterher,
  Komponente stirbt mitten im Ablauf); alle eigenen Tests waren grün.
  (2026-12-16)
- **Datenmigrationen auf die Randfälle prüfen lassen, die verloren gehen.**
  Claude schrieb eine Migration, die Daten von einer Tabelle in eine andere
  kopiert, und in die ADR „nichts geht verloren“. Erst das Review mit
  frischem Kontext fand die Zeilen ohne Ziel, die beim Kopieren still
  wegfallen. Ausserdem wollte Claude in die Doku schreiben, die Prüfung auf
  dem Server sei „erledigt“, obwohl sie noch gar nicht gemacht war; die
  Leitplanke hielt das an. Offene Prüfungen gehören als Folgeschritt in die
  Doku, nie als Tatsache. (2026-12-16)
- **Globale Änderungen im echten Umfeld messen, nicht nur isoliert testen.**
  Ein „Sticky Header“ war mit einem Unit-Test belegt, der den Header allein
  auf einer leeren Seite prüfte – grün. Das Review mit frischem Kontext fand,
  dass er in vier anderen Apps trotzdem wegscrollte (feste Seitenhöhen) und
  Karten und Buttons nun über dem Menü lagen. Bei Änderungen, die jede Seite
  treffen (Layout, Ebenen, Theme), Claude die gebauten Apps durchmessen
  lassen und gezielt nach allen Stellen suchen lassen, die dieselbe Annahme
  hart codiert haben. (2026-12-17)
- **Abhängigkeiten, die das Build-Tool nicht sieht, ausdrücklich angeben.**
  Monorepo-Tools leiten den Projektgraphen aus Imports ab. Hängt ein Projekt
  nur über einen Pfad in der Konfiguration an einem anderen (gemeinsame
  Styles, Assets, Skripte), fehlt die Kante: Der Cache liefert dann still
  einen alten Build, und „nur Betroffenes prüfen“ überspringt das Projekt.
  Aufgefallen ist es nur, weil Claude das Ergebnis im Browser ansah statt
  dem grünen Build zu glauben. Bei geteilter Konfiguration nachfragen, ob
  der Graph die Verbindung kennt. (2026-12-17)
- **Frisches Review findet, was der eigene Test bestätigt hat.** Claude
  testete einen „Kill Switch“ für Service Worker erfolgreich – aber nur mit
  den Daten der einen App. Das Review mit frischem Kontext erkannte, dass der
  Cache pro Website gilt und der Schalter auch fremde Apps geleert hätte, und
  dass er im eigentlichen Fehlerfall gar nicht greift. Tests prüfen die
  Annahmen, die man schon hat; ein zweiter Blick prüft die Annahmen selbst.
  (2026-12-17)
- **Vollständigkeit vom System erzwingen lassen, nicht von Disziplin.**
  Beim Einbau einer Rechteprüfung liess Claude die Anwendung beim Start
  abbrechen, wenn eine Route nicht ausdrücklich sagt, was sie braucht. Der
  erste Start fand sofort eine Route, an die niemand gedacht hatte (von
  einem Plugin angelegt). Regeln wie „jede Route ist geschützt“ als
  Startprüfung oder Test formulieren lassen, dann deckt sie auch ab, was
  die KI oder ein Mensch übersieht. (2026-12-17)
- **Prüfen, ob ein Test etwas fängt, ohne die eigene Arbeit zu gefährden.**
  Um zu zeigen, dass ein Test anschlägt, baute Claude absichtlich einen
  Fehler ein und wollte ihn mit `git checkout` zurücksetzen – das hätte auch
  die noch nicht committeten Änderungen derselben Datei verworfen. Die
  Leitplanke für zerstörerische Befehle hielt das an. Für solche
  Gegenproben eine Sicherungskopie anlegen und daraus zurückholen; die
  Leitplanke gehört in jede Firmenkonfiguration. (2026-12-17)
- **Tests, die wie ein Screenreader suchen, finden Barrierefreiheitsfehler
  nebenbei.** Ein Test suchte eine Tabellenzeile über ihren zugänglichen
  Namen und schlug fehl: Name und Markierung („Jost“ und „you“) liefen ohne
  Leerzeichen zu „Jostyou“ zusammen, was im Browser niemand sieht. Tests
  über Rolle und zugänglichen Namen (statt CSS-Klassen oder Test-IDs)
  verlangen, die die KI dann schreibt, prüfen so ohne Mehraufwand auch,
  was Screenreader vorlesen. (2026-12-18)
- **Eine Diagnose der KI ohne Messung ist eine Vermutung.** Für ein zu
  grosses Bundle schrieb die KI eine plausible Ursache samt Lösung in die
  Planung (Barrel-Dateien, Secondary Entry Points). Erst die Messung mit der
  Bundle-Statistik des Builds zeigte die eigentliche Ursache, eine
  vergessene Voreinstellung aus dem Projektstart, und dass die vorgeschlagene
  Lösung allein fast nichts gebracht hätte. Vor einem Umbau die KI messen
  lassen (Statistik, Vorher-nachher-Zahlen) und die Grenze danach als Budget
  im Build festschreiben, damit der Rückfall auffällt. (2026-12-18)
- **Erst die Fehlermeldung lesen, dann erklären.** Ein neuer Test schlug
  fehl, und die KI baute sofort eine plausible Theorie zum Timing samt
  Umbau. Die Fehlermeldung zeigte etwas Banales: der Test verglich einen
  Text falsch. Die anschliessende Gegenprobe (Fix entfernen, Test muss rot
  werden) zeigte zudem, dass der Test den eigentlichen Fall gar nicht
  nachstellte. Von der KI verlangen, die konkrete Fehlermeldung zu zeigen,
  bevor sie eine Ursache nennt, und jeden neuen Test einmal ohne den Fix
  laufen zu lassen. (2026-12-18)
- **Den Exit-Code prüfen, nicht die Ausgabe überfliegen.** Die KI hängte
  Tests, Commit und Push in eine Befehlskette und filterte die Testausgabe
  mit `grep`. Weil `grep` etwas fand, galt die Kette als erfolgreich: ein
  fehlschlagender Test wurde mit committet und gepusht. Ausserdem hatte sie
  vorher nur die Tests der geänderten Datei laufen lassen, nicht alle, die
  das Verhalten prüfen. Vor einem Commit die ganze Suite laufen lassen und
  den Exit-Code auswerten (`set -o pipefail` oder separat prüfen), statt
  eine gefilterte Ausgabe zu lesen. (2026-12-19)
- **Ein grüner Build beweist nicht, dass das Ergebnis stimmt.** Beim
  Vorrendern von Seiten meldete das Werkzeug Fehler nur im Protokoll und
  endete trotzdem erfolgreich; eine Seite wäre leer ausgeliefert worden,
  obwohl der Build grün war. Geholfen hat ein kleiner Schritt nach dem
  Build, der das fertige Ergebnis prüft (Überschriften mit Text, Titel,
  Vorschaubild) und sonst abbricht. Von der KI verlangen, das Artefakt
  anzusehen, das ausgeliefert wird, nicht nur die Meldung des Werkzeugs.
  (2026-12-28)
- **Ein Modell vor der Entscheidung an bekannten Antworten messen, auf der
  eigenen Hardware.** Zehn Beispiele mit bekannter Lösung reichten, um zu
  sehen, dass das grössere von zwei lokalen Modellen im Test kaum besser war,
  aber deutlich langsamer und zu gross für den Server. Der Test zeigt auch,
  _worin_ ein Modell schwach ist. Danach richtet sich der Schnitt: Das Modell
  schlägt vor, Fakten kommen aus einer Datenquelle, ein Mensch bestätigt.
  Zehn Beispiele zeigen eine Richtung, keine Rangliste. (2026-12-29)
- **Vom Menschen bestätigte Vorschläge sind kein neutraler Massstab.** Wer
  einen KI-Vorschlag korrigiert, bleibt nahe bei ihm; das Modell, dessen
  Vorschlag angezeigt wird, schneidet im Vergleich darum zu gut ab. Zwei
  Modelle nur an Fällen vergleichen, deren Antwort unabhängig feststeht, und
  solche Fälle in der Anwendung von Anfang an kennzeichnen. (2026-12-29)
- **Auch Texte der KI gegen den Code prüfen lassen.** Claude schrieb aus dem
  vollen Kontext eine Beschreibung der eigenen Arbeit, und sie klang
  stimmig. Ein Review Satz für Satz fand geplante Dinge als Tatsachen, aus
  einem Teil „alle“ und aus einer Bitte eine Garantie. Für Texte nach
  aussen (Website, Angebot, Dokumentation) einen Agenten mit frischem
  Kontext jede Aussage belegen lassen. (2026-12-30)
- **Vor dem Modell den eigenen Code verdächtigen.** Im Vergleich lag das
  grosse Modell kaum vor dem kleinen. Der Grund war nicht das Modell, sondern
  der Schritt danach: Unsere Zuordnung kam mit seinen genaueren Antworten
  schlechter zurecht. Nach der Korrektur halbierte sich sein Fehler fast,
  ohne neues Modell und ohne neuen Prompt. Darum die Rohantworten jeder
  Messung aufheben und die schlimmsten Ausreisser einzeln ansehen, bevor man
  Modelle wechselt. Mit den Rohantworten lässt sich jede Änderung am eigenen
  Code in Sekunden und ohne Kosten nachmessen. (2026-12-31)
