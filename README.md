# NodeFlow

**Where system design stops being a reading exercise: drag, simulate, break it, fix it.**

NodeFlow is an open-source, browser-first system design simulator and learning platform built by contributors like you. It combines focused **Concept Labs** (rate limiters, consistent hashing, caches, load balancers, sharding, replication) with a **full Architecture Canvas**, live latency/throughput metrics, failure injection, capacity calculators, and JSON case studies.

- **Live Demo:** https://meridionlabs.github.io/NodeFlow/
- **Screenshot:** _Placeholder — preview screenshot will be added in `v0.1.0`._

---

## Quick Start

**Prerequisites:** A modern browser (and Node.js `>= 20` for running tests, linting, and local static serving).

```bash
git clone https://github.com/MeridionLabs/NodeFlow.git
cd NodeFlow

# Install dev tooling (ESLint and Prettier)
npm install

# Run lint, format check, and tests
npm run check

# Serve locally (or open via a local HTTP server — ES modules require http://)
npm start
```

Running into setup, CORS, or OS-specific issues? See [docs/local-dev-troubleshooting.md](docs/local-dev-troubleshooting.md).

---

## Folder Map

| Path                    | What Belongs Here                                                            |
| :---------------------- | :--------------------------------------------------------------------------- |
| `index.html`, `styles/` | App shell and shared MeridionLabs design tokens (`tokens.css`, `base.css`)   |
| `src/main.js`           | Entry point loading the catalog                                              |
| `src/sim/`              | Pure, framework-free discrete-event simulation engine, metrics, and failures |
| `src/sim/components/`   | Modular simulation nodes (`onRequest(req, ctx)`)                             |
| `src/labs/`             | Focused single-concept interactive labs (one folder per lab)                 |
| `src/canvas/`           | Architecture canvas (nodes, edges, pan/zoom, undo/redo, minimap)             |
| `src/ui/`               | Reusable UI panels, metrics dock, scenario controls, and theme switcher      |
| `cases/`                | System design case studies as JSON                                           |
| `calculators/`          | Back-of-envelope QPS, storage, bandwidth, and cache sizing calculators       |
| `data/`                 | Catalog index and component trade-off data                                   |
| `tests/`                | Unit and smoke tests (`node --test`)                                         |
| `docs/`                 | Architecture notes, roadmap, troubleshooting, and module contribution guides |

---

## Roadmap

See [docs/roadmap.md](docs/roadmap.md) for the full 13-week plan (`v0.1.0` Concept Labs & Core → `v0.2.0` Canvas & Failure Injection → `v1.0.0` Grader, Exports, TypeScript/React Flow & Docker) plus post-program `future-scope` ideas.

New to terms like latency, quorum, or backpressure? Start with the [System Design Glossary](docs/glossary.md) — 15 beginner-friendly definitions, each with a real-world example.

---

## Contribution Ladder

New to open source? Start on our onboarding companion repo **[OpenTrail](https://github.com/MeridionLabs/OpenTrail)** (`design-case` track) or pick a `good first issue` directly here:

1. **Contributor:** Merge your first lab, component, case study, doc, or UI improvement.
2. **Reviewer:** After **3 merged PRs**, get invited to review `good first issue` PRs.
3. **Mentor:** After **10 merged PRs**, co-own an area (`engine`, `ui`, `content`, `docs`, `ci`).

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/how-to-contribute-a-module.md](docs/how-to-contribute-a-module.md) to get started. We aim for a **first review response within 24 hours**.

---

## License

[MIT](LICENSE)
