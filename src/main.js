import { startRouter } from "./router.js";
import { createCanvas } from "./canvas/canvas.js";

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

async function homeNodes() {
  const nodes = [heading("Starter Catalog")];

  try {
    const res = await fetch("./data/catalog.json");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const items = await res.json();
    const list = document.createElement("ul");
    list.className = "catalog-list";

    for (const item of items) {
      const li = document.createElement("li");
      li.className = "catalog-item";
      const link = document.createElement("a");
      link.href = `#/labs/${encodeURIComponent(item.id)}`;
      link.textContent = `${item.title} (${item.status})`;
      li.append(link);
      list.append(li);
    }

    nodes.push(list);
  } catch {
    nodes.push(paragraph("Could not load the catalog."));
  }

  return nodes;
}

let activeCanvas = null;

function canvasNodes() {
  const mount = document.createElement("section");
  mount.setAttribute("aria-label", "Architecture canvas workspace");
  activeCanvas = createCanvas(mount);
  return [heading("Canvas"), mount];
}

function routeNodes(route) {
  switch (route.name) {
    case "lab":
      return [
        heading("Lab"),
        paragraph(`Opened lab "${route.params.id}". The lab module will render in this view.`)
      ];
    case "canvas":
      return canvasNodes();
    case "case":
      return [
        heading("Case study"),
        paragraph(`Opened case "${route.params.id}". The case study will render in this view.`)
      ];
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

async function render(route) {
  const app = document.getElementById("app");
  if (!app) {
    return;
  }

  const generation = ++renderGeneration;
  activeCanvas?.destroy();
  activeCanvas = null;
  document.title = pageTitle(route);
  const nav = primaryNav(route);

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

document.querySelector('.skip-link[href="#app"]')?.addEventListener("click", (event) => {
  const app = document.getElementById("app");
  if (app) {
    event.preventDefault();
    app.focus();
  }
});

startRouter(render);
