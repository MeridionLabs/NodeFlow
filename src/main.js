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

    const search = document.createElement("input");
    const categoryFilter = document.createElement("select");
    categoryFilter.className = "catalog-filter";
    categoryFilter.setAttribute("aria-label", "Filter by category");

    const allOption = document.createElement("option");
    allOption.value = "";
    allOption.textContent = "All categories";
    categoryFilter.appendChild(allOption);

    const categories = [...new Set(items.map((item) => item.category))];

    for (const category of categories) {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categoryFilter.appendChild(option);
    }
    search.type = "search";
    search.className = "catalog-search";
    search.placeholder = "Search modules...";
    search.setAttribute("aria-label", "Search modules");

    const list = document.createElement("ul");
    list.className = "catalog-list";

    function renderCatalog(filteredItems) {
      list.replaceChildren();

      if (filteredItems.length === 0) {
        const li = document.createElement("li");
        li.textContent = "No matching modules found.";
        list.appendChild(li);
        return;
      }

      for (const item of filteredItems) {
        const li = document.createElement("li");
        li.className = "catalog-item";

        const title = document.createElement("h3");
        title.textContent = item.title;

        const status = document.createElement("span");
        status.className = "catalog-status";
        status.textContent = item.status;

        li.append(title, status);
        list.appendChild(li);
      }
    }

    function applyFilters() {
      const query = search.value.trim().toLowerCase();
      const selectedCategory = categoryFilter.value;

      const filteredItems = items.filter((item) => {
        const matchesSearch = item.title.toLowerCase().includes(query);

        const matchesCategory = selectedCategory === "" || item.category === selectedCategory;

        return matchesSearch && matchesCategory;
      });

      renderCatalog(filteredItems);
    }

    search.addEventListener("input", applyFilters);
    categoryFilter.addEventListener("change", applyFilters);

    renderCatalog(items);

    app.replaceChildren(heading, search, categoryFilter, list);
  } catch (error) {
    console.error("Catalog loading failed:", error);
    app.textContent = "Could not load the catalog.";
  }
}

init();
