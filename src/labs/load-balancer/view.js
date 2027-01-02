import { createLabModel } from "./lab.js";

export function mountLoadBalancerView(container) {
  if (!container) {
    throw new Error("A container element is required.");
  }

  const lab = createLabModel();
  const pendingRequests = [];

  const styles = document.createElement("style");
  styles.textContent = `
    .lb-lab {
      display: grid;
      gap: 16px;
      color: var(--color-text);
    }

    .lb-panel, .lb-server {
      background: var(--color-surface);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      padding: 16px;
    }

    .lb-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }

    .lb-lab button, .lb-lab select {
      padding: 9px 12px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      background: var(--color-bg);
      color: var(--color-text);
      font: inherit;
    }

    .lb-lab button {
      cursor: pointer;
    }

    .lb-lab button:hover {
      border-color: var(--color-accent);
    }

    .lb-servers {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
    }

    .lb-bar {
      height: 10px;
      overflow: hidden;
      border-radius: 10px;
      background: var(--color-border);
      margin-top: 8px;
    }

    .lb-bar-fill {
      height: 100%;
      background: var(--color-accent);
      transition: width 0.2s ease;
    }

    .lb-muted {
      color: var(--color-muted);
    }

    .lb-request {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--color-border);
    }

    .lb-lab button:focus-visible,
    .lb-lab select:focus-visible {
      outline: 3px solid var(--color-accent);
      outline-offset: 3px;
    }

    @media (prefers-reduced-motion: reduce) {
      .lb-bar-fill {
        transition: none;
      }
    }
  `;

  const root = document.createElement("section");
  root.className = "lb-lab";

  root.innerHTML = `
    <div>
      <h2>Load Balancer Concept Lab</h2>
      <p class="lb-muted">
        Explore how different algorithms distribute incoming requests
        across multiple servers.
      </p>
    </div>

    <div class="lb-panel">
      <h3>Simulation Controls</h3>
      <div class="lb-controls">
        <label for="lb-algorithm">Algorithm:</label>
        <select id="lb-algorithm">
          <option value="round-robin">Round Robin</option>
          <option value="least-connections">Least Connections</option>
          <option value="weighted-round-robin">Weighted Round Robin</option>
        </select>
        <button type="button" id="lb-dispatch">Send Request</button>
        <button type="button" id="lb-reset">Reset Simulation</button>
      </div>
      <p id="lb-status" class="lb-muted" role="status" aria-live="polite">
        Ready to receive requests.
      </p>
    </div>

    <div class="lb-panel">
      <h3>Simulation Metrics</h3>
      <p>Total requests: <strong id="lb-total">0</strong></p>
      <p>Pending requests: <strong id="lb-pending">0</strong></p>
    </div>

    <div>
      <h3>Server Activity</h3>
      <div class="lb-servers" id="lb-servers"></div>
    </div>

    <div class="lb-panel">
      <h3>Pending Requests</h3>
      <div id="lb-request-list" aria-label="Pending requests">
        <p class="lb-muted">No pending requests.</p>
      </div>
    </div>
  `;

  const getElement = (id) => root.querySelector(`#${id}`);

  function updateView() {
    const state = lab.getState();

    getElement("lb-total").textContent = state.totalRequests;
    getElement("lb-pending").textContent = state.pendingRequests;

    const serverContainer = getElement("lb-servers");
    serverContainer.replaceChildren();

    for (const server of state.servers) {
      const card = document.createElement("article");
      card.className = "lb-server";

      const heading = document.createElement("h4");
      heading.textContent = server.name;

      const active = document.createElement("p");
      active.textContent = `Active connections: ${server.activeConnections}`;

      const handled = document.createElement("p");
      handled.textContent = `Requests handled: ${server.requestsHandled}`;

      const traffic = document.createElement("p");
      traffic.textContent = `Traffic distribution: ${server.trafficPercentage}%`;

      const bar = document.createElement("div");
      bar.className = "lb-bar";
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-label", `${server.name} traffic distribution`);
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", "100");
      bar.setAttribute("aria-valuenow", String(server.trafficPercentage));

      const fill = document.createElement("div");
      fill.className = "lb-bar-fill";
      fill.style.width = `${server.trafficPercentage}%`;

      bar.appendChild(fill);
      card.append(heading, active, handled, traffic, bar);
      serverContainer.appendChild(card);
    }

    const requestList = getElement("lb-request-list");
    requestList.replaceChildren();

    if (pendingRequests.length === 0) {
      const empty = document.createElement("p");
      empty.className = "lb-muted";
      empty.textContent = "No pending requests.";
      requestList.appendChild(empty);
      return;
    }

    for (const request of pendingRequests) {
      const item = document.createElement("div");
      item.className = "lb-request";

      const description = document.createElement("span");
      description.textContent = `Request #${request.id} → ${request.serverId}`;

      const completeButton = document.createElement("button");
      completeButton.type = "button";
      completeButton.textContent = "Complete";
      completeButton.setAttribute("aria-label", `Complete request ${request.id}`);

      completeButton.addEventListener("click", () => {
        if (lab.completeRequest(request.id)) {
          const index = pendingRequests.findIndex((pending) => pending.id === request.id);

          pendingRequests.splice(index, 1);
          updateView();
          getElement("lb-status").textContent = `Request #${request.id} completed.`;
        }
      });

      item.append(description, completeButton);
      requestList.appendChild(item);
    }
  }

  getElement("lb-dispatch").addEventListener("click", () => {
    const algorithm = getElement("lb-algorithm").value;
    const request = lab.dispatchRequest(algorithm);

    pendingRequests.push(request);
    updateView();

    getElement("lb-status").textContent = `Request #${request.id} sent to ${request.serverId}.`;
  });

  getElement("lb-reset").addEventListener("click", () => {
    lab.reset();
    pendingRequests.length = 0;
    updateView();

    getElement("lb-status").textContent = "Simulation reset.";
  });

  container.replaceChildren(styles, root);
  updateView();

  return () => {
    styles.remove();
    root.remove();
  };
}
