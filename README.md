# sliceworkz.github.io

The documentation website of the Sliceworkz open source libraries, Eventstore and Eventmodeling, published at
https://sliceworkz.github.io. It is a Jekyll site with a theme of its own, organized with
[Diátaxis](https://diataxis.fr): per library, tutorials, how-to guides, reference and concepts.

## Run it locally

```bash
bundle config set --local path vendor/bundle
bundle install
bundle exec jekyll serve          # http://localhost:4000
```

Search works on a built site only, after indexing it with [Pagefind](https://pagefind.app) (Node.js 22):

```bash
bundle exec jekyll build && npx pagefind --site _site && npx serve _site
```

## Where things are

| Path | What it holds |
|---|---|
| `index.html`, `eventstore.md`, `eventmodeling.md`, `releases.html`, `search.html` | the home page, the two library pages, releases and support, search |
| `_docs/<library>/<tutorials\|how-to\|reference\|concepts>/<slug>.md` | the documentation pages, served at `/<library>/<kind>/<slug>/` |
| `_docs/start`, `_docs/concepts`, `_docs/releases`, `_docs/project` | pages about both libraries or the project |
| `_data/releases.yml` | every release, its date, status and summary, and `notes: file` where its line keeps a `RELEASE-NOTES.md`: the one place a release is entered |
| `_data/libraries.yml`, `decisions.yml`, `opensource.yml` | the text of the library pages and the home page |
| `_data/kinds.yml`, `sections.yml` | the four kinds of documentation and the site sections, with their icons |
| `_layouts`, `_includes`, `assets/css`, `assets/js`, `assets/img` | the theme |

A documentation page has this front matter:

```yaml
---
title: "Query events"
description: One sentence saying what the reader gets from this page.
library: eventstore          # eventstore, eventmodeling, or site
kind: how-to                 # tutorial, how-to, reference or concept; site pages use section: instead
order: 3                     # its place in the navigation
related: [/eventstore/how-to/project-events/]   # optional
---
```

## Publishing

`.github/workflows/pages-deploy.yml` builds the site, indexes it for search and checks its links on every push and
pull request, and publishes it to GitHub Pages from `main`.
