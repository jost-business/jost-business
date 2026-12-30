# jost-business

Nx monorepo behind https://jost.business: several Angular apps, a Fastify API
with Postgres, all served by nginx in Docker Compose on one server.

The repo exists to learn: the newest technologies, approaches and standards,
and new possibilities worth trying. The user is a full-stack engineer and
architect at work and often takes what proves itself here into the company.
So choose the solution with the most to learn and that would also hold up at
work, not the quickest or simplest one; say what it teaches when you propose
it. Code that works but uses an outdated pattern is a defect here: use the
current Angular/Nx idiom, and say why when you replace an old one.

## Stack and versions

- Nx 24.0.6 with Angular 22.2. Angular stays on the minor Nx supports: newer
  minors break the Nx builders. Update with `nx migrate latest`, never by hand.
  `@angular-devkit/architect` is pinned on purpose; leave it.
- TypeScript `>=6.0 <6.1`, Node 26.
- `npm install --legacy-peer-deps` (Angular packages pin each other exactly).
- NgRx SignalStore, Tailwind 4 + Sass, Vitest (browser mode), Playwright.
- API: Fastify 5, `postgres` (postgres.js) **3.x, deliberately not 4**,
  sharp for images.

## Layout

- `apps/` – site (the public pages at `/`), shell, travel, finance,
  playground, pwa-countdown, learn, meals, admin, header-element (web component),
  api, and the e2e projects site-e2e, travel-e2e, learn-e2e, meals-e2e,
  admin-e2e;
  about-me is no longer deployed (replaced by site)
- `libs/models` – shared types (`@jost/models`)
- `libs/shared` – stores, auth, styles and theme tokens (`@jost/shared`)
- `libs/travel/*` – travel features (dashboard, gallery, trip-editor,
  visa-free, e-visa) and their presentational components (`travel/ui`)
- `libs/meals/*` – the calorie counter: event-driven stores (`state`), pages
  (`feature`) and their presentational components (`ui`)
- `libs/admin/*` – the admin app: accounts store (`state`), pages
  (`feature`) and their presentational components (`ui`)
- `libs/site/*` – the public pages: texts and data (`content`), pages
  (`feature`), presentational components (`ui`). Prerendered at build time
  (ADR 0020), so their code also runs without a browser: no `window` or
  `document` globals outside `afterNextRender`
- `libs/ui/*` – UI shared across apps
- `apps/api/src/migrations/NNN_name.sql` – run in order at API start; never
  edit one that has shipped, add the next number
- `apps/api/src/cli/` – one-off scripts, run in the container with
  `docker compose exec api node apps/api/src/cli/<name>.js`
  (only there after the image is rebuilt); a script that imports `@jost/...`
  imports `./workspace-libs` first

- `docs/adr/` – architecture decisions and why; read the relevant ones
  before changing what they cover, write one with the `adr` skill
- `docs/learn/spec.md` – the planned language learning app: decisions made
  with the user, draft spec, current status. Read it before working on it.
- `docs/meals/spec.md` – the same for the calorie counter (Meals): slices 1
  to 3 are built, the later ones are planned.

Import through workspace aliases (`@jost/...`), never relative paths across
projects.

## Commands

```bash
npx prettier --check .                              # formatting, first step in CI
node --test tools/claude/                           # the hooks stay inside the repo
npx nx run-many -t lint typecheck test build e2e   # everything else CI runs
npx nx affected -t lint typecheck test build e2e   # only what a change reaches
npx nx test travel-gallery                          # one project
npx nx serve travel                                 # :4310, /api proxied to the API on :3005
npx nx run site:assemble                            # public site as deployed: builds, checks every page's HTML
npx nx run site:serve-static                        # the same, served on :4314
npx nx run learn-e2e:screenshots                    # product screenshots from demo data (also travel-e2e, meals-e2e)
npx nx run site-e2e:previews                        # link preview images; run after the screenshots
```

### Dev container

Development happens in the dev container (`.devcontainer/`), opened with
_Dev Containers: Clone Repository in Container Volume…_, so Claude, hooks and
tools see only the repo. Inside:

- Postgres runs in the same container (`start-postgres` on every start),
  `DATABASE_URL` is preset; `npx nx serve api` needs no `.env`.
- `npx nx serve api` / `npx nx serve travel` → VS Code forwards 3005 and
  4310 to the host's browser.
- ffmpeg, Chromium for the tests, `gh` and Claude Code are installed.
- Tab recording and the microphone are tried in the host's browser through
  the forwarded port.
- Never add the Docker socket or host folders to the container config.

Port 4200 locally belongs to another project: do not kill what runs there;
serve on another port if needed.

Before calling work done, run lint, typecheck, test and build for the projects
you touched (e2e when routes or user flows change), and report failures as
they are.

## Angular

- The newest **stable** Angular and NgRx APIs; nothing marked experimental
  or developer preview.
- State lives in NgRx SignalStores, read as signals.
- Standalone components, `inject()`, `input()` / `output()` / `model()`,
  signals for state, `computed` / `linkedSignal`, `httpResource` for reads.
- Zoneless and OnPush are the defaults in Angular 22: do not add
  `provideZoneChangeDetection` or a `changeDetection` setting.
- Built-in control flow only (`@if`, `@for` with `track`, `@switch`, `@let`,
  `@defer`); never `*ngIf` / `*ngFor` / `NgClass` / `NgStyle`.
- **Learn and Meals (`libs/learn/*`, `libs/meals/*` and their apps): events
  only** (ADR 0006). Every
  user interaction is dispatched as an event (`injectDispatch`, event groups
  named `[Source] Past Tense`); state changes in `withReducer`, HTTP and other
  side effects in `withEventHandlers`, which dispatch the outcome as events.
  Loading too: no `httpResource` and no public store methods there.
- **Observables, not Promises.** No `async`/`await` in Angular code. Outside
  Learn and Meals, store methods return cold Observables the caller subscribes
  to; guards return Observables. Convert to a Promise only where an API demands one
  (`firstValueFrom(...)`), and only at that boundary. Backend and tests keep
  async/await.
- `libs/package.json` marks every library `"sideEffects": false`, so the
  build drops from a barrel what an app does not use. No library file may
  hold top-level code that must run without one of its exports being used
  (`customElements.define`, global registration, polyfills): that belongs in
  an app. The root `package.json` stays `"type": "module"`: under
  `commonjs` esbuild wraps every app in lazy-init functions and tree-shakes
  nothing. The initial budget in `apps/learn/project.json` catches a relapse.
- Feature libs hold the smart component and store access; `ui` libs hold
  presentational components with inputs and outputs only.
- Styles: theme tokens from `libs/shared/src/styles/` (`--jost-color-*`),
  Sass per component. Keep component styles under the budget.
- Accessible by default: real buttons and labels, roles where needed, keyboard
  and focus handled (native `<dialog>` with `showModal()` for modals).
- UI text is English.

## API

- Every route declares what it needs, `config: { authorize: authorize(type,
action, id) }` or `config: { public: true }`; the API refuses to start
  otherwise (ADR 0012). A new permission gets a row in
  `apps/api/src/app/authz/matrix.ts`; the table in the ADR is generated from it
  (`UPDATE_AUTHZ_MATRIX=1 npx nx test api`).
- Every route has a JSON schema for body, params and response
  (see `apps/api/src/app/trips/trip-schema.ts`).
- The site's one login page, `/login`, is plain HTML served by the API
  (ADR 0007); apps only check the session and send visitors there.
- SQL through postgres.js tagged templates, never string concatenation.
  Changes that must stay consistent run in one transaction.
- Uploads are converted with sharp (upright, max 2000 px, WebP, no metadata)
  before they are stored.

## Tests

- Unit tests next to the code (`*.spec.ts`, Vitest browser mode). Query by
  role and accessible name, like a user would.
- e2e in `apps/travel-e2e`, API mocked through the fixtures in `fixtures.ts`.
- New behaviour comes with a test; a fixed bug with a test that failed before.

## Deployment and security

- `docker compose up -d --build` on the server. Only nginx is reachable from
  outside (80/443); every other port binds to `127.0.0.1`. Keep it that way.
- Never read, print or commit `.env`, certificates or other secrets.
  `.env.example` lists the variables.
- Details in `DEPLOYMENT.md`.

## Working together

- Commit messages: Conventional Commits with a scope, short and in plain
  English, e.g. `feat(travel): label photos and filter the gallery by label`.
- Commit and push only when asked.
- Ask before deleting files, data or features; say what would go and why.
- Prefer events over polling.
- Comments explain why, not what.

## Claude Code setup

`.claude/settings.json` holds the shared permissions and hooks; the hook
scripts live in `tools/claude/`:

- `format-and-lint.mjs` (after every Edit/Write) runs ESLint with `--fix` on
  the changed file, then Prettier, and reports remaining lint errors back.
  Fix them before moving on.
- `guard-secrets.mjs` (before every shell command) blocks commands that touch
  `.env`, certificate keys or `/etc/letsencrypt`. It matches text, so a
  command that only mentions such a name is blocked too: write files with the
  Edit/Write tools instead of shell heredocs.

Hooks run with the user's rights and nothing confines them on Windows, so a
hook that touches a file must get its path from `repoFile()` in
`tools/claude/repo-path.mjs` first and use only the path it returns (it turns
down other drives, network paths, links and hard links leading out). Every new
case gets a test in `repo-path.test.mjs`. Hooks act inside the repo only, never elsewhere on the
computer.

Subagents live in `.claude/agents/`:

- `reviewer` – read-only review of the working tree or a commit, with fresh
  context. Run it before committing a feature or fix.

Skills live in `.claude/skills/`:

- `adr` – writes an Architecture Decision Record in `docs/adr/`.

`docs/ai-learnings.md` collects what the user learns about building software
with AI that could be taken into the company (in German). Only lessons that
carry over to other projects, no details of this repo (library versions,
field names, which bug). When something like that comes up, add it to the
matching section, dated and short, without being asked.

Personal preferences go into `CLAUDE.local.md` (not in git), not here.
