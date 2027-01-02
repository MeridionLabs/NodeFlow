export function createEmptyState({ title, description, actionLabel, onAction }) {
  const container = document.createElement("section");
  container.className = "empty-state";
  container.setAttribute("aria-live", "polite");

  const heading = document.createElement("h2");
  heading.className = "empty-state__title";
  heading.textContent = title;

  const message = document.createElement("p");
  message.className = "empty-state__description";
  message.textContent = description;

  container.append(heading, message);

  if (actionLabel && typeof onAction === "function") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "empty-state__action";
    button.textContent = actionLabel;
    button.addEventListener("click", onAction);
    container.appendChild(button);
  }

  return container;
}
