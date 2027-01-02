import { createLabModel } from "./lab.js";

export function mount(container) {
  container.replaceChildren(createLabView(container.ownerDocument));
}

/** Build the interactive lab using native, keyboard-accessible controls. */
export function createLabView(doc = document) {
  let model = createLabModel();

  function element(tag, text) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const root = element("section");
  root.className = "lru-lab";
  root.append(element("p", "Run GET and PUT operations to see how the cache changes."));

  const settings = element("form");
  const capacityLabel = element("label", "Capacity ");
  const capacity = element("input");
  capacity.type = "number";
  capacity.min = "1";
  capacity.step = "1";
  capacity.required = true;
  capacity.value = "3";
  capacityLabel.append(capacity);
  const apply = element("button", "Apply and reset");
  apply.type = "submit";
  settings.append(capacityLabel, apply);

  const operations = element("form");
  const operationLabel = element("label", "Operation ");
  const operation = element("select");
  for (const name of ["GET", "PUT"]) {
    const option = element("option", name);
    option.value = name;
    operation.append(option);
  }
  operation.value = "PUT";
  operationLabel.append(operation);
  const keyLabel = element("label", "Key ");
  const key = element("input");
  key.type = "text";
  key.required = true;
  keyLabel.append(key);
  const run = element("button", "Run");
  run.type = "submit";
  const reset = element("button", "Reset");
  reset.type = "button";
  operations.append(operationLabel, keyLabel, run, reset);

  const stats = element("p");
  const orderTitle = element("h3", "Recency order");
  const order = element("ol");
  const narration = element("p");
  narration.setAttribute("role", "status");
  const error = element("p");
  error.setAttribute("role", "alert");
  root.append(settings, operations, stats, orderTitle, order, narration, error);

  function render() {
    const state = model.getState();
    const ratio = state.hits + state.misses ? `${(state.hitRatio * 100).toFixed(1)}%` : "—";
    stats.textContent = `Size: ${state.entries.length}/${state.capacity} · Hits: ${state.hits} · Misses: ${state.misses} · Hit ratio: ${ratio}`;
    order.replaceChildren();
    if (!state.entries.length) {
      order.append(element("li", "Empty"));
    } else {
      state.entries.forEach(({ key: entryKey }, index) => {
        const ends = [];
        if (index === 0) ends.push("LRU");
        if (index === state.entries.length - 1) ends.push("MRU");
        order.append(element("li", ends.length ? `${entryKey} (${ends.join(", ")})` : entryKey));
      });
    }
    narration.textContent = state.narration;
  }

  settings.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      model = createLabModel({ capacity: Number(capacity.value) });
      error.textContent = "";
      render();
    } catch (problem) {
      error.textContent = problem.message;
    }
  });
  operations.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      const enteredKey = key.value.trim();
      if (operation.value === "GET") model.get(enteredKey);
      else model.put(enteredKey);
      error.textContent = "";
      render();
    } catch (problem) {
      error.textContent = problem.message;
    }
  });
  reset.addEventListener("click", () => {
    model.reset();
    error.textContent = "";
    render();
  });
  render();
  return root;
}
