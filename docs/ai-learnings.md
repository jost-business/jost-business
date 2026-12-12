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
