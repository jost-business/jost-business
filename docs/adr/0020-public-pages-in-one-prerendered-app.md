# 0020. Public pages in one prerendered app

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** Jost
- **Scope:** new `apps/site` and `libs/site/*`, `apps/about-me` (replaced),
  site header (`libs/shared/src/components/header-*`), `nginx.conf`,
  `docker-compose.yml`

## Context

jost.business will be linked on LinkedIn and serve as a business card.
Recruiters should see what was built here without logging in; accounts stay
for the owner and invited people, and there is no sign-up.

Today `/` serves `apps/about-me`: one client-rendered page listing skills and
hobbies but no project. Its HTML holds an empty `<app-root>`, the title
"About Me" and no description or preview image, so a crawler that does not
run JavaScript finds nothing. The header offers visitors Travel and Learn,
whose main content needs a login.

More products will follow, first a calorie counter. Until now CLAUDE.md ruled
out `@angular/ssr` and hydration for every app.

## Decision drivers

- A shared link shows the right title, text and picture for each page.
- A visitor on a phone sees the content at once.
- As little as possible to operate on the one server.
- Adding a product is a small change.
- It teaches when to render where, in a way that carries over to work.

## Options

### Option A: keep client rendering

- Good, because nothing changes in build or deployment.
- Bad, because every page shares the preview of one `index.html`, and
  content appears only after JavaScript has loaded.

### Option B: one app, prerendered at build time

`apps/site` holds Home, Products and About. `@angular/ssr` with
`outputMode: 'static'` writes one HTML file per page during the build; the
browser hydrates it.

- Good, because each page has its content and preview tags in the HTML, and
  the server still only hands out files.
- Good, because moving between the public pages needs no full page load.
- Bad, because a changed sentence needs a build and a deployment.
- Bad, because the code also runs in Node during the build, where `window`,
  `localStorage` and the session do not exist.

### Option C: server-side rendering per request

- Good, because content could change per request or visitor without a build.
- Bad, because the pages are the same for everyone, so it would compute the
  same HTML again and again, in a process that has to be run and watched.

### Option D: one prerendered app per page

- Good, because each page deploys on its own, like the other apps.
- Bad, because three small pages for the same audience would mean three
  builds and containers, and a full page load between them.

## Decision

Chosen: **Option B**, because it gives every page its own preview and early
content without a rendering process on the server.

- **Pages:** `/` (Home), `/products`, `/products/:id` (a case study each) and
  `/about` (portrait, career, CV, hobbies, contact). The first case studies
  are Learn, Travel and the platform itself.
- **Products are a typed list in the repo**, which also names the pages to
  prerender. No CMS.
- **Rendering follows the audience:** public pages are prerendered, apps
  behind the login stay client-rendered. SSR waits for a page that needs it.
- **Header:** visitors see Home, Products, About and Login. The three pages
  are there at once; Login waits until the session is known, so it does not
  flash up for accounts. Those see their other entries in addition. This replaces the Learn link for visitors from
  [ADR-0013](0013-language-sets-with-per-user-progress.md). Hiding a link
  protects nothing; access is decided by the PDP
  ([ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md)).
- **Screenshots** are taken by Playwright from demo data, never from real
  accounts.
- **`/about-me/` redirects** to the new site, so old links keep working.

## Consequences

- Good: a new product is an entry in the list, its text and its screenshots.
- Since later the same day the platform is no case study of its own: its
  parts have pages at `/architecture/:id`, a second typed list, and
  `/products` shows them above the products. `/products/platform` redirects
  (`apps/site/public/serve.json`). Diagrams are data drawn as SVG in the
  page, so they are in the HTML and need no picture files.
- Good: the number of containers stays the same once `about-me` is gone.
- Bad: browser-only code must wait for the browser (`afterNextRender`), and
  a mistake there breaks the build or the hydration.
- Bad: the header is a web component and appears only once its script has
  run. The site reserves its space and repeats the main links in the page, so
  crawlers and visitors without JavaScript can still reach every page.
- Bad: the CV is public. It must not contain address, phone number, date of
  birth or signature.
- Follow-up: the app containers run `serve -s`, which is made for
  single-page apps. Check that the site's container answers each address with
  its own HTML file and an unknown one with a real 404.
- Follow-up: a test on the built files that every page has its own title,
  description and preview image.
- Follow-up: clarify whether an imprint and a privacy policy are needed
  before the site is linked publicly.
- Follow-up: `apps/about-me` is deleted once the site is live and the user
  agrees; the same question is open for `apps/shell`, which nginx does not
  route to.

## Links

- [ADR-0012](0012-authorization-as-relations-with-an-authzen-pdp.md): access.
- [ADR-0013](0013-language-sets-with-per-user-progress.md): the visitors'
  Learn link this replaces.
