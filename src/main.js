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
      if (item.status === "available") {
        const link = document.createElement("a");
        link.href = `./src/labs/${encodeURIComponent(item.id)}/index.html`;
        link.textContent = item.title;
        li.appendChild(link);
      } else {
        li.textContent = `${item.title} (${item.status})`;
      }
      list.appendChild(li);
    }

    app.replaceChildren(heading, list);
  } catch {
    app.textContent = "Could not load the catalog.";
  }
}

init();
