import { UNRL } from "@maskarajr/unrl";
import type { RpcUrls } from "@maskarajr/unrl";

type Mode = "resolve" | "reverse";

const RESOLVE_EXAMPLES = [
  "vitalik.eth",
  "toly.sol",
  "bonfida.sns",
  "jesse.base",
  "brad.crypto",
] as const;

const REVERSE_EXAMPLES = [
  "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
  "Fw1ETanDZafof7xEULsnq9UY6o71Tpds89tNwPkWLb1v",
] as const;

const RPC_FIELDS = ["ethereum", "base", "polygon", "solana"] as const;

function requireEl<T extends Element>(
  selector: string,
  guard: (node: Element) => node is T,
): T {
  const node = document.querySelector(selector);
  if (!node || !guard(node)) {
    throw new Error(`Playground markup is missing ${selector}`);
  }
  return node;
}

const form = requireEl("#lookup-form", (n): n is HTMLFormElement => n instanceof HTMLFormElement);
const queryInput = requireEl("#query", (n): n is HTMLInputElement => n instanceof HTMLInputElement);
const queryLabel = requireEl(
  "#query-label",
  (n): n is HTMLLabelElement => n instanceof HTMLLabelElement,
);
const submit = requireEl("#submit", (n): n is HTMLButtonElement => n instanceof HTMLButtonElement);
const chips = requireEl("#chips", (n): n is HTMLElement => n instanceof HTMLElement);
const result = requireEl("#result", (n): n is HTMLElement => n instanceof HTMLElement);
const panel = requireEl("#lookup-panel", (n): n is HTMLElement => n instanceof HTMLElement);
const tabs = document.querySelectorAll<HTMLButtonElement>('[role="tab"]');

let mode: Mode = "resolve";
let copyReset: number | undefined;

function assertNever(value: never): never {
  throw new Error(`Unhandled mode: ${String(value)}`);
}

function setMode(next: Mode): void {
  mode = next;
  for (const tab of tabs) {
    const selected = tab.dataset.mode === next;
    tab.setAttribute("aria-selected", String(selected));
  }
  panel.setAttribute(
    "aria-labelledby",
    next === "resolve" ? "tab-resolve" : "tab-reverse",
  );
  switch (next) {
    case "resolve":
      queryLabel.textContent = "Name";
      queryInput.placeholder = "vitalik.eth";
      renderChips(RESOLVE_EXAMPLES);
      break;
    case "reverse":
      queryLabel.textContent = "Address";
      queryInput.placeholder = "0xd8dA… or Solana pubkey";
      renderChips(REVERSE_EXAMPLES);
      break;
    default:
      assertNever(next);
  }
}

function renderChips(examples: readonly string[]): void {
  chips.replaceChildren();
  for (const example of examples) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = example;
    chip.addEventListener("click", () => {
      queryInput.value = example;
      queryInput.focus();
      void runLookup();
    });
    chips.append(chip);
  }
}

function collectRpcUrls(): RpcUrls | undefined {
  const rpcUrls: RpcUrls = {};
  for (const field of RPC_FIELDS) {
    const input = document.querySelector(`#rpc-${field}`);
    if (!(input instanceof HTMLInputElement)) continue;
    const value = input.value.trim();
    if (value) rpcUrls[field] = value;
  }
  return Object.keys(rpcUrls).length > 0 ? rpcUrls : undefined;
}

function client(): UNRL {
  const rpcUrls = collectRpcUrls();
  return rpcUrls ? new UNRL({ rpcUrls }) : new UNRL();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderLoading(): void {
  result.innerHTML = `<p class="loading">Looking up…</p>`;
}

function renderError(message: string): void {
  result.innerHTML = `<p class="error">${escapeHtml(message)}</p>`;
}

function renderMiss(kind: Mode, latencyMs: number): void {
  const what = kind === "resolve" ? "address" : "name";
  result.innerHTML = `
    <p class="miss">No ${what} found.</p>
    <div class="meta"><span class="latency">${latencyMs} ms</span></div>
  `;
}

function renderHit(value: string, resolver: string, latencyMs: number): void {
  result.innerHTML = `
    <p class="value" id="resolved-value">${escapeHtml(value)}</p>
    <div class="meta">
      <span class="badge">${escapeHtml(resolver)}</span>
      <span class="latency">${latencyMs} ms</span>
      <button type="button" class="copy" id="copy">Copy</button>
    </div>
  `;
  const copy = document.querySelector("#copy");
  if (!(copy instanceof HTMLButtonElement)) return;
  copy.addEventListener("click", () => {
    void navigator.clipboard.writeText(value).then(() => {
      copy.dataset.copied = "true";
      copy.textContent = "Copied";
      window.clearTimeout(copyReset);
      copyReset = window.setTimeout(() => {
        copy.dataset.copied = "false";
        copy.textContent = "Copy";
      }, 1600);
    });
  });
}

async function runLookup(): Promise<void> {
  const query = queryInput.value.trim();
  if (!query) {
    renderError("Enter a value to look up.");
    queryInput.focus();
    return;
  }

  submit.disabled = true;
  renderLoading();
  const started = performance.now();

  try {
    const unrl = client();
    switch (mode) {
      case "resolve": {
        const hit = await unrl.resolve(query);
        const latencyMs = Math.round(performance.now() - started);
        if (!hit.address) {
          renderMiss("resolve", latencyMs);
          break;
        }
        renderHit(hit.address, hit.resolver ?? "unknown", latencyMs);
        break;
      }
      case "reverse": {
        const hit = await unrl.reverseResolve(query);
        const latencyMs = Math.round(performance.now() - started);
        if (!hit.name) {
          renderMiss("reverse", latencyMs);
          break;
        }
        renderHit(hit.name, hit.resolver ?? "unknown", latencyMs);
        break;
      }
      default:
        assertNever(mode);
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Lookup failed unexpectedly.";
    renderError(message);
  } finally {
    submit.disabled = false;
  }
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    const next = tab.dataset.mode;
    if (next === "resolve" || next === "reverse") setMode(next);
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void runLookup();
});

setMode("resolve");
