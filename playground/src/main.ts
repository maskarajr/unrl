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
const TAB_ORDER: readonly Mode[] = ["resolve", "reverse"];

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
const tabList = requireEl('[role="tablist"]', (n): n is HTMLElement => n instanceof HTMLElement);
const tabs = document.querySelectorAll<HTMLButtonElement>('[role="tab"]');
const rpcPanel = requireEl("details.rpcs", (n): n is HTMLDetailsElement => n instanceof HTMLDetailsElement);
const rpcError = requireEl("#rpc-error", (n): n is HTMLElement => n instanceof HTMLElement);

let mode: Mode = "resolve";
let requestId = 0;
let copyReset: number | undefined;
let cachedRpcKey = "";
let cachedClient: UNRL | undefined;
const queries: Record<Mode, string> = { resolve: "", reverse: "" };

function assertNever(value: never): never {
  throw new Error(`Unhandled mode: ${String(value)}`);
}

function bumpRequestId(): number {
  requestId += 1;
  return requestId;
}

function setBusy(busy: boolean): void {
  result.setAttribute("aria-busy", busy ? "true" : "false");
}

function clearRpcError(): void {
  rpcError.hidden = true;
  rpcError.textContent = "";
}

function showRpcError(field: string): void {
  const message = `Invalid custom RPC (${field}): must be an http(s) URL.`;
  rpcPanel.open = true;
  rpcError.hidden = false;
  rpcError.textContent = message;
  renderError(message);
}

function isCurrent(id: number): boolean {
  return id === requestId;
}

function setMode(next: Mode, focusTab = false): void {
  queries[mode] = queryInput.value;
  bumpRequestId();
  submit.disabled = false;
  setBusy(false);
  renderIdle();
  clearRpcError();

  mode = next;
  queryInput.value = queries[next];

  for (const tab of tabs) {
    const selected = tab.dataset.mode === next;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focusTab) tab.focus();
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
    chip.title = example;
    chip.addEventListener("click", () => {
      queryInput.value = example;
      queryInput.focus();
      void runLookup();
    });
    chips.append(chip);
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

type RpcCheck =
  | { ok: true; rpcUrls: RpcUrls | undefined }
  | { ok: false; field: (typeof RPC_FIELDS)[number] };

function readRpcUrls(): RpcCheck {
  const rpcUrls: RpcUrls = {};
  for (const field of RPC_FIELDS) {
    const input = document.querySelector(`#rpc-${field}`);
    if (!(input instanceof HTMLInputElement)) continue;
    const value = input.value.trim();
    if (!value) continue;
    if (!isHttpUrl(value)) return { ok: false, field };
    rpcUrls[field] = value;
  }
  return { ok: true, rpcUrls: Object.keys(rpcUrls).length > 0 ? rpcUrls : undefined };
}

function client(rpcUrls: RpcUrls | undefined): UNRL {
  const key = JSON.stringify(rpcUrls ?? {});
  if (cachedClient && cachedRpcKey === key) return cachedClient;
  cachedRpcKey = key;
  cachedClient = rpcUrls ? new UNRL({ rpcUrls }) : new UNRL();
  return cachedClient;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderIdle(): void {
  result.innerHTML = `<p class="idle">Pick a mode, paste a name or address, hit Enter.</p>`;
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
    void copyText(copy, value);
  });
}

async function copyText(button: HTMLButtonElement, value: string): Promise<void> {
  const markCopied = (): void => {
    button.dataset.copied = "true";
    button.textContent = "Copied";
    window.clearTimeout(copyReset);
    copyReset = window.setTimeout(() => {
      button.dataset.copied = "false";
      button.textContent = "Copy";
    }, 1600);
  };
  const markFailed = (): void => {
    button.dataset.copied = "false";
    button.textContent = "Copy failed";
    window.clearTimeout(copyReset);
    copyReset = window.setTimeout(() => {
      button.textContent = "Copy";
    }, 1600);
  };

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      markCopied();
      return;
    }
  } catch {
    // fall through to execCommand fallback
  }

  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (ok) markCopied();
    else markFailed();
  } catch {
    markFailed();
  }
}

async function runLookup(): Promise<void> {
  const query = queryInput.value.trim();
  const id = bumpRequestId();
  clearRpcError();

  if (!query) {
    if (!isCurrent(id)) return;
    setBusy(false);
    submit.disabled = false;
    renderError("Enter a value to look up.");
    queryInput.focus();
    return;
  }

  const rpc = readRpcUrls();
  if (!rpc.ok) {
    if (!isCurrent(id)) return;
    setBusy(false);
    submit.disabled = false;
    showRpcError(rpc.field);
    return;
  }

  submit.disabled = true;
  setBusy(true);
  renderLoading();
  const started = performance.now();

  try {
    const unrl = client(rpc.rpcUrls);
    switch (mode) {
      case "resolve": {
        if (unrl.whichResolver(query) === null) {
          if (!isCurrent(id)) return;
          renderError("Unsupported TLD");
          break;
        }
        const hit = await unrl.resolve(query);
        if (!isCurrent(id)) return;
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
        if (!isCurrent(id)) return;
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
    if (!isCurrent(id)) return;
    const message =
      error instanceof Error ? error.message : "Lookup failed unexpectedly.";
    renderError(message);
  } finally {
    if (!isCurrent(id)) return;
    submit.disabled = false;
    setBusy(false);
  }
}

function modeFromKey(key: string, current: Mode): Mode | null {
  const index = TAB_ORDER.indexOf(current);
  switch (key) {
    case "ArrowLeft":
      return TAB_ORDER[(index - 1 + TAB_ORDER.length) % TAB_ORDER.length];
    case "ArrowRight":
      return TAB_ORDER[(index + 1) % TAB_ORDER.length];
    case "Home":
      return "resolve";
    case "End":
      return "reverse";
    default:
      return null;
  }
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    const next = tab.dataset.mode;
    if (next === "resolve" || next === "reverse") setMode(next);
  });
}

tabList.addEventListener("keydown", (event) => {
  const next = modeFromKey(event.key, mode);
  if (!next) return;
  event.preventDefault();
  setMode(next, true);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void runLookup();
});

setMode("resolve");
