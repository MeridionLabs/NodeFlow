import { startRouter } from "./router.js";
import { openLab } from "./ui/lab-host.js";
import { openCase } from "./ui/case-view.js";

const APP_TITLE = "NodeFlow — Interactive System Design Simulator";

const NAV = [
  { href: "#/", label: "Home", route: "home" },
  { href: "#/canvas", label: "Canvas", route: "canvas" },
  { href: "#/calc", label: "Calculators", route: "calc" }
];

function pageTitle(route) {
  switch (route.name) {
    case "home":
      return APP_TITLE;
    case "lab":
      return `${route.params.id} · Lab · NodeFlow`;
    case "canvas":
      return "Canvas · NodeFlow";
    case "case":
      return `${route.params.id} · Case · NodeFlow`;
    case "calc":
      return "Calculators · NodeFlow";
    default:
      return "Page not found · NodeFlow";
  }
}

function primaryNav(route) {
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Primary");
  const list = document.createElement("ul");
  list.className = "route-nav";

  for (const item of NAV) {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.label;
    if (route.name === item.route) {
      link.setAttribute("aria-current", "page");
    }
    li.append(link);
    list.append(li);
  }

  nav.append(list);
  return nav;
}

function heading(text) {
  const h2 = document.createElement("h2");
  h2.textContent = text;
  return h2;
}

function paragraph(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

export function normalizeCategory(category) {
  if (typeof category !== "string") {
    return "";
  }
  return category
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function formatCategoryLabel(category) {
  if (typeof category !== "string") {
    return "";
  }
  return category
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

export function getCategories(items) {
  if (!Array.isArray(items)) {
    return [];
  }
  const categories = new Set();
  for (const item of items) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const normalized = normalizeCategory(item.category);
    if (normalized !== "") {
      categories.add(normalized);
    }
  }
  return Array.from(categories).sort((a, b) => a.localeCompare(b));
}

export function filterCatalog(items, query, category) {
  if (!Array.isArray(items)) {
    return [];
  }
  const normalizedQuery =
    typeof query === "string"
      ? query.trim().toLowerCase()
      : String(query ?? "")
          .trim()
          .toLowerCase();
  const selectedCategory = normalizeCategory(category);

  return items.filter((item) => {
    if (!item || typeof item !== "object") {
      return false;
    }
    const matchesCategory =
      selectedCategory === "" || normalizeCategory(item.category) === selectedCategory;
    const matchesQuery =
      normalizedQuery === "" ||
      (typeof item.title === "string" && item.title.toLowerCase().includes(normalizedQuery));
    return matchesCategory && matchesQuery;
  });
}

function badge(text, className) {
  const span = document.createElement("span");
  span.className = className ? `catalog-badge ${className}` : "catalog-badge";
  span.textContent = text;
  return span;
}

export function catalogItemNode(item) {
  const li = document.createElement("li");
  li.className = "catalog-item";

  const link = document.createElement("a");
  link.className = "catalog-item-link";
  link.href = `#/labs/${encodeURIComponent(item.id)}`;
  link.textContent = item.title;

  const meta = document.createElement("div");
  meta.className = "catalog-item-meta";

  if (typeof item.difficulty === "string" && item.difficulty.trim() !== "") {
    const difficultyLabel = formatCategoryLabel(item.difficulty);
    const difficultySlug = item.difficulty
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (difficultyLabel !== "") {
      const difficultyBadge = badge(difficultyLabel, "catalog-badge-difficulty");
      if (difficultySlug !== "") {
        difficultyBadge.dataset.difficulty = difficultySlug;
      }
      meta.append(difficultyBadge);
    }
  }

  if (typeof item.status === "string" && item.status.trim() !== "") {
    meta.append(badge(item.status.trim(), "catalog-badge-status"));
  }

  li.append(link);
  if (meta.childNodes.length > 0) {
    li.append(meta);
  }
  return li;
}

export function emptyStateNode(query, category) {
  const trimmedQuery = typeof query === "string" ? query.trim() : String(query ?? "").trim();
  const selectedCategory = normalizeCategory(category);
  let message = "No catalog items are available right now.";

  if (trimmedQuery !== "" && selectedCategory !== "") {
    message = `No catalog items match "${trimmedQuery}" in ${formatCategoryLabel(selectedCategory)}.`;
  } else if (trimmedQuery !== "") {
    message = `No catalog items match "${trimmedQuery}".`;
  } else if (selectedCategory !== "") {
    message = `No catalog items found in ${formatCategoryLabel(selectedCategory)}.`;
  }

  const p = paragraph(message);
  p.className = "catalog-empty";
  p.setAttribute("role", "status");
  p.setAttribute("aria-live", "polite");
  return p;
}

async function homeNodes() {
  const nodes = [heading("Starter Catalog")];

  try {
    const res = await fetch("./data/catalog.json");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const items = await res.json();
    if (!Array.isArray(items)) {
      throw new Error("Invalid catalog format");
    }

    const controls = document.createElement("div");
    controls.className = "catalog-controls";
    controls.setAttribute("role", "search");
    controls.setAttribute("aria-label", "Filter catalog");

    const searchField = document.createElement("div");
    searchField.className = "catalog-control";
    const searchLabel = document.createElement("label");
    searchLabel.className = "catalog-label";
    searchLabel.htmlFor = "catalog-search";
    searchLabel.textContent = "Search catalog";
    const searchInput = document.createElement("input");
    searchInput.id = "catalog-search";
    searchInput.className = "catalog-input";
    searchInput.type = "search";
    searchInput.placeholder = "Search by title...";
    searchInput.autocomplete = "off";
    searchField.append(searchLabel, searchInput);

    const categoryField = document.createElement("div");
    categoryField.className = "catalog-control";
    const categoryLabel = document.createElement("label");
    categoryLabel.className = "catalog-label";
    categoryLabel.htmlFor = "catalog-category";
    categoryLabel.textContent = "Category";
    const categorySelect = document.createElement("select");
    categorySelect.id = "catalog-category";
    categorySelect.className = "catalog-select";

    const allOption = document.createElement("option");
    allOption.value = "";
    allOption.textContent = "All categories";
    categorySelect.append(allOption);

    for (const category of getCategories(items)) {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = formatCategoryLabel(category);
      categorySelect.append(option);
    }

    categoryField.append(categoryLabel, categorySelect);
    controls.append(searchField, categoryField);

    const results = document.createElement("div");
    results.className = "catalog-results";

    const updateResults = () => {
      const filtered = filterCatalog(items, searchInput.value, categorySelect.value);
      if (filtered.length === 0) {
        results.replaceChildren(emptyStateNode(searchInput.value, categorySelect.value));
        return;
      }

      const list = document.createElement("ul");
      list.className = "catalog-list";
      for (const item of filtered) {
        list.append(catalogItemNode(item));
      }
      results.replaceChildren(list);
    };

    searchInput.addEventListener("input", updateResults);
    categorySelect.addEventListener("change", updateResults);
    updateResults();

    nodes.push(controls, results);
  } catch {
    nodes.push(paragraph("Could not load the catalog."));
  }

  return nodes;
}

function routeNodes(route) {
  switch (route.name) {
    case "canvas":
      return [heading("Canvas"), paragraph("The architecture canvas will mount in this view.")];
    case "calc":
      return [heading("Calculators"), paragraph("Capacity calculators will mount in this view.")];
    default: {
      const back = document.createElement("p");
      const link = document.createElement("a");
      link.href = "#/";
      link.textContent = "Go to the catalog";
      back.append(link);
      return [
        heading("Page not found"),
        paragraph(`Nothing in NodeFlow is published at #${route.params.path}.`),
        back
      ];
    }
  }
}

let renderGeneration = 0;
let activeView = null;

async function render(route) {
  const app = document.getElementById("app");
  if (!app) {
    return;
  }

  const generation = ++renderGeneration;
  const previousView = activeView;
  activeView = null;
  previousView?.unmount();
  if (generation !== renderGeneration) {
    return;
  }
  document.title = pageTitle(route);
  const nav = primaryNav(route);

  if (route.name === "lab") {
    const host = document.createElement("section");
    host.className = "lab-host";
    host.setAttribute("aria-label", "Concept Lab");
    app.replaceChildren(nav, host);
    app.focus();
    activeView = openLab(host, route.params.id, {
      onLoad(meta) {
        if (
          generation === renderGeneration &&
          typeof meta.title === "string" &&
          meta.title.trim()
        ) {
          document.title = `${meta.title.trim()} · Lab · NodeFlow`;
        }
      }
    });
    return;
  }

  if (route.name === "case") {
    const host = document.createElement("section");
    host.className = "case-view";
    host.setAttribute("aria-label", "Case study");
    app.replaceChildren(nav, host);
    app.focus();
    activeView = openCase(host, route.params.id, {
      onLoad(data) {
        if (generation === renderGeneration) {
          document.title = `${data.title.trim()} · Case · NodeFlow`;
        }
      }
    });
    return;
  }

  if (route.name !== "home") {
    app.replaceChildren(nav, ...routeNodes(route));
    app.focus();
    return;
  }

  app.replaceChildren(nav, paragraph("Loading catalog..."));
  const home = await homeNodes();
  if (generation !== renderGeneration) {
    return;
  }
  app.replaceChildren(primaryNav(route), ...home);
  app.focus();
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  document.querySelector('.skip-link[href="#app"]')?.addEventListener("click", (event) => {
    const app = document.getElementById("app");
    if (app) {
      event.preventDefault();
      app.focus();
    }
  });

  startRouter(render);
}
