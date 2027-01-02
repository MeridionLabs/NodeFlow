# How to Contribute a Module to NodeFlow

Every simulation component, concept lab, case study, and calculator follows a small documented contract so contributors can work in parallel without merge conflicts.

---

## 1. Adding a Simulation Component (`src/sim/components/<id>.js`)

Components must be **100% pure JavaScript** (no DOM imports, no `Math.random()`, no `Date.now()`).

```js
export const meta = {
  id: "cache",
  title: "Cache",
  category: "caching",
  params: {
    capacity: 1000,
    ttlMs: 60000,
    policy: "LRU"
  }
};

export function createCache(params) {
  return {
    onRequest(req, ctx) {
      // Inspect ctx.clockMs, ctx.rng(), ctx.outgoingEdges, ctx.isDown
      // Return { status, serviceTimeMs, nextHops: [{ targetNodeId, edgeId }] }
      return {
        status: "ok",
        serviceTimeMs: 2,
        nextHops: []
      };
    }
  };
}
```

Add matching unit tests under `tests/components/<id>.test.js`.

---

## 2. Adding a Concept Lab (`src/labs/<slug>/`)

Create a folder `src/labs/<slug>/` containing:

- `meta.json` (`id`, `title`, `category`, `difficulty`, `estimatedMinutes`, `summary`)
- `lab.js` (pure state model with `createLabModel(params)` — unit-tested in Node)
- `view.js` (DOM/SVG interactive view respecting `styles/tokens.css` and `prefers-reduced-motion`)
- `README.md` (plain-English explanation in your own words + formulas + credits)

The `#/labs/:id` route loads these files dynamically. See
[src/labs/README.md](../src/labs/README.md) for the `view.js` mounting and cleanup contract.

---

## 3. Adding a Case Study (`cases/<slug>.json`)

Case studies use the JSON format taught in **OpenTrail**'s `design-case` track (`id`, `title`, `domain`, `difficulty`, `scaleTargets`, `requirements`, `apiSketch`, `dataModel`, `checklist`, and optional `graderRules` + `starterTopology`).

---

## 4. Before Opening Your PR

Run `npm run validate` to check your data against the Draft-07 schemas.

- [Case study](../schemas/case-study.schema.json) applies to each file in `cases/*.json`. Use [the URL shortener](../cases/url-shortener.json) as an example. If included, `graderRules` is an array of rule objects and `starterTopology` contains `nodes` and `edges` arrays.
- [Catalog](../schemas/catalog.schema.json) applies to the entire [catalog array](../data/catalog.json). Give each entry a lowercase kebab-case `id` and nonblank `title`, `category`, and `status` strings.

Run the full checks before submitting your PR.

```bash
npm run check
```

Make sure all explanations are written in your own words, sources are credited, and your PR links the issue with `Closes #<number>`.
