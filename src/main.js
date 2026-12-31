import { createEmptyState } from "./ui/empty-state.js";

async function init() {
  const app = document.getElementById("app");

  if (!app) {
    return;
  }

  try {
    const res = await fetch("./data/catalog.json");

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const items = await res.json();
    const heading = document.createElement("h2");
    heading.textContent = "Starter Catalog";

    const list = document.createElement("ul");
    list.className = "catalog-list";

    for (const item of items) {
      const li = document.createElement("li");
      li.className = "catalog-item";
      li.textContent = `${item.title} (${item.status})`;
      list.appendChild(li);
    }

    app.replaceChildren(heading, list);
  } catch {
    const errorState = createEmptyState({
      title: "Catalog unavailable",
      description: "We couldn't load the catalog. Please check your connection and try again."
    });

    app.replaceChildren(errorState);
  }
}

init();
