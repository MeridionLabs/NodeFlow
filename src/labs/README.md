# `src/labs/`

Each subfolder here is **one self-contained Concept Lab** (e.g., `rate-limiter-token-bucket/`, `consistent-hashing/`, `cache-lru/`, `lb-algorithms/`, `sharding-strategies/`, `replication-leader-election/`).

A lab folder contains its pure simulation model (`lab.js`), interactive UI view (`view.js`), metadata (`meta.json`), and explainer (`README.md`). See [docs/how-to-contribute-a-module.md](../../docs/how-to-contribute-a-module.md).

## Mounting a lab view

In `view.js`, export a named `mount(container, { id, meta })` function. `container` is the element for the interactive view, `id` is the lab folder name, and `meta` is the parsed `meta.json`. The function may be asynchronous. Return an optional cleanup function to remove timers, listeners, and other resources when the user navigates away.

```js
export function mount(container, { meta }) {
  const message = document.createElement("p");
  message.textContent = meta.summary;
  container.append(message);

  return () => {
    message.remove();
  };
}
```

Only a lab id matching `^[a-z0-9-]+$` is loaded. Set `status` to `"coming soon"` in the catalog entry or in `meta.json` to show a coming-soon message instead of loading the view. When the lab is ready, change any `"coming soon"` status in the catalog and in `meta.json` to `"available"`. A default export or a single named `mount<Name>View` export is also supported.
