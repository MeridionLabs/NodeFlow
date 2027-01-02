# Contributing to NodeFlow

## 1. Welcome

Welcome to **NodeFlow** (`MeridionLabs/NodeFlow`)! We are building an open-source, browser-first system design simulator where learners can run concept labs, wire architectures, inject failures, and test case studies. Every feature, lab, component, and case study is built in small, conflict-free modules by contributors like you.

---

## 2. Ways to Contribute

You can contribute across any of these areas:

- **Code:** Simulation engine, node components, concept labs, canvas features, calculators, TypeScript/React migration.
- **Content:** JSON system design case studies, trade-off cards, lab explanations.
- **Docs:** Guides, architecture diagrams, FAQs, troubleshooting notes.
- **Tests:** Determinism tests, component unit tests, edge-case coverage, E2E tests.
- **Design & Accessibility:** Themes, keyboard navigation, ARIA labels, mobile layout, icons.
- **Translation:** Localizing UI strings and guides.
- **Triage & Review:** Reproducing bugs, checking issue templates, reviewing peer PRs.

---

## 3. Prerequisites

- A GitHub account
- [Git](https://git-scm.com/) installed
- A code editor (e.g., VS Code)
- [Node.js](https://nodejs.org/) `>= 20` (for `npm run lint`, `npm run format`, `npm test`, and `npm start`)

---

## 4. Fork and Clone

1. Click **Fork** on `MeridionLabs/NodeFlow` to create your own copy.
2. Clone your fork and add the upstream remote:
   ```bash
   git clone https://github.com/<your-username>/NodeFlow.git
   cd NodeFlow
   git remote add upstream https://github.com/MeridionLabs/NodeFlow.git
   npm install
   ```
3. Before starting new work, sync `main`:
   ```bash
   git checkout main
   git pull upstream main
   ```

---

## 5. Run Locally

Because NodeFlow uses native JavaScript ES modules, serve it over HTTP rather than opening `file://`:

```bash
npm start
```

Then open the local URL printed in your terminal (or use any static server such as `npx serve .` or `python -m http.server 8000`).

---

## 6. Pick an Issue (`/assign` and Max-5 Limit)

Browse open issues labeled **`ready`**:

- **Program & Difficulty (SWoC27):** `SWoC27`, `Easy`, `Medium`, `Hard` (plus `good first issue` for safe starter tasks)
- **Type:** `feature`, `bug`, `docs`, `ui`, `a11y`, `test`, `content`, `refactor`, `infra`
- **Area:** `area:engine`, `area:ui`, `area:content`, `area:docs`, `area:ci`

> **SWoC'27 Scoring Rule:** Every merged PR requires the `SWoC27` label and one difficulty label (`Easy`, `Medium`, or `Hard`).

To get assigned to an issue:

1. Comment `/assign` on an unassigned issue labeled `ready` (do not open PRs for unassigned issues or issues already assigned to someone else).
2. Contributors may hold at most **5 active issues/PRs at the same time**. Once an assigned issue/PR is resolved and merged, that slot frees up so you can `/assign` another issue.
3. Comment `/unassign` anytime if you can no longer work on an issue so others can pick it up.

---

## 7. Branch Naming & Commit Style

Create a short-lived branch from `main`:

- Format: `feat/<issue>-short-name`, `fix/<issue>-short-name`, or `docs/<issue>-short-name` (example: `feat/19-token-bucket-lab`).
- Use Conventional Commit prefixes in commits and PR titles:
  - `feat: ...` (new capability, component, lab, or case study)
  - `fix: ...` (bug fix)
  - `docs: ...` (documentation or translations)
  - `test: ...` (tests)
  - `chore: ...` / `refactor: ...`

---

## 8. Code Style

We enforce **ESLint** and **Prettier** across the repo:

```bash
npm run lint
npm run format
```

To auto-format files with Prettier before committing:

```bash
npm run format:write
```

**Important Engine Rule:** Files inside `src/sim/` must remain 100% pure, deterministic JavaScript — no `window`, `document`, `localStorage`, `Date.now()`, or `Math.random()`.

---

## 9. Test Your Change

Run the full check suite locally before pushing:

```bash
npm run check
```

(`npm run check` runs `npm run lint`, `npm run format`, and `npm test`.)

For UI or visual changes, also verify manually in light and dark mode on desktop and mobile widths (`>= 320px`) and capture a screenshot or short GIF for your PR.

---

## 10. Open the Pull Request

1. Push your branch to your fork:
   ```bash
   git push -u origin feat/<issue>-short-name
   ```
2. Open a Pull Request against `MeridionLabs/NodeFlow` `main`.
3. Fill out the entire PR template and link the issue using `Closes #<issue-number>` so it auto-closes on merge.

---

## 11. Review Process & Response Time

- All PRs must pass CI (`lint`, `format`, `test`), link an issue, and stay focused on that single issue.
- Maintainers verify that every merged PR carries `SWoC27` and one difficulty label (`Easy`, `Medium`, or `Hard`).
- Maintainers and area reviewers aim for a **first review response within 24 hours**.
- After **3 merged PRs**, you become eligible for **Reviewer** rights on `good first issue` PRs. After **10 merged PRs**, you are eligible for **Mentor** co-ownership.

---

## 12. How to Add a Module or Content File

See **[docs/how-to-contribute-a-module.md](docs/how-to-contribute-a-module.md)** for the exact contracts and starter templates for:

- Simulation components (`src/sim/components/`)
- Concept labs (`src/labs/`)
- Case studies (`cases/`)
- Capacity calculators (`calculators/`)

---

## 13. Contribution Quality & Originality Rules

- **Write everything in your own words.** Do not copy-paste explanations, blog posts, or problem statements from external websites or books.
- **Credit your sources.** If you reference public engineering blogs, papers, or benchmarks, link them and record any third-party icons/fonts (with licenses) in `docs/credits.md`.
- Every PR template requires checking `"I wrote this myself"`. Plagiarised PRs will be closed.

---

## 14. Getting Help

- **Stuck?** Ask in **[GitHub Discussions](https://github.com/MeridionLabs/NodeFlow/discussions)** with what you tried and any error output.
- Check the pinned **"Ask for help"** issue and area mentor list in `.github/CODEOWNERS`.
- New to Git and PRs? Complete our onboarding path in **[OpenTrail](https://github.com/MeridionLabs/OpenTrail)**.

---

## 15. Code of Conduct & Reporting Problems

All participation is governed by our [Code of Conduct](CODE_OF_CONDUCT.md). To report unacceptable behavior or security issues, follow the escalation instructions in [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md).
