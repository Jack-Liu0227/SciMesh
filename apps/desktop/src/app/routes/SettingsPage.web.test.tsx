// The Gateway owner manages models through typed host endpoints. Legacy
// OpenCode credential/config proxy writes remain unavailable in the browser.
// Account users cannot access the owner model-management surface.
//
// `window.__OS_WEB__` is set before the imports rather than mocked: the flag is
// read once at module load (that is the real thing being exercised), and every
// module branching on it holds its own copy.
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderInfo } from "@ai4s/sdk";

(window as unknown as { __OS_WEB__?: boolean }).__OS_WEB__ = true;

const i18n = (await import("@/i18n")).default;
const runtime = await import("@/lib/runtime");
const { useRuntimeStore } = runtime;
const { SettingsPage } = await import("./SettingsPage");
const { setSignedInAccount } = await import("@/lib/webMode");

const providers: ProviderInfo[] = [
  { id: "opencode", name: "OpenCode Zen", models: [{ id: "grok-code", name: "Grok Code" }] },
  { id: "openai", name: "OpenAI", models: [{ id: "gpt-5.2", name: "GPT-5.2" }] },
];

function webClient() {
  return {
    listProviders: vi.fn().mockResolvedValue(providers),
    listAuthMethods: vi.fn().mockResolvedValue({}),
    listProviderCatalog: vi.fn().mockResolvedValue({ all: [] }),
    listCustomProviderIds: vi.fn().mockResolvedValue([]),
    listMcpServers: vi.fn().mockResolvedValue([]),
    getProviderRegion: vi.fn().mockResolvedValue(null),
  } as unknown as NonNullable<ReturnType<typeof runtime.getClient>>;
}

let view: ReturnType<typeof render> | undefined;
const modelSettingsState = {
  revision: "models-r1", applyState: "applied", providers: [], disabledModels: [],
  defaultModel: "openai/gpt-5.2", agentModels: {}, agentVariants: {}, references: [],
};

function stubModelSettings() {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.endsWith("/v1/model-settings")) throw new Error(`Unexpected test request ${url}`);
    return new Response(JSON.stringify(modelSettingsState), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

async function renderAt(path: string) {
  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/settings/:section" element={<SettingsPage />} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

describe("Providers in the gateway web client", () => {
  const initialRuntime = useRuntimeStore.getState();

  beforeEach(async () => {
    setSignedInAccount(null);
    stubModelSettings();
    vi.spyOn(runtime, "getClient").mockReturnValue(webClient());
    useRuntimeStore.setState({ status: "ready", defaultModel: "openai/gpt-5.2", switching: false });
    await i18n.changeLanguage("en");
    await renderAt("/settings/agents");
  });

  afterEach(() => {
    view?.unmount();
    view = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setSignedInAccount(null);
    useRuntimeStore.setState(initialRuntime, true);
  });

  it("shows one owner model manager instead of an obsolete read-only provider directory", async () => {
    const card = screen.getByRole("heading", { level: 2, name: "Model configuration" }).closest("section")!;
    expect(await within(card).findByText("OpenCode Zen")).toBeInTheDocument();
    expect(within(card).getByText("OpenAI")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "OpenCode providers" })).not.toBeInTheDocument();
    expect(screen.queryByText(/osd auth set/)).not.toBeInTheDocument();
  });

  it("offers typed owner model management while retaining the legacy proxy restrictions", async () => {
    // Custom endpoint (PATCH /global/config with a provider block → 403).
    expect(screen.queryByRole("button", { name: /Custom endpoint/ })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Add endpoint" })).toBeEnabled();
    expect(screen.getByRole("heading", { name: "Model configuration" })).toBeInTheDocument();
    // Connecting a provider (POST /auth → 403).
    expect(screen.queryByPlaceholderText(/Connect a provider/)).not.toBeInTheDocument();
    // Removing one (DELETE /auth, config write → 403).
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("sends owner endpoint changes through the typed authenticated host API", async () => {
    const user = userEvent.setup();
    const fetcher = vi.mocked(fetch);
    await user.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const dialog = screen.getByRole("dialog", { name: "Add endpoint" });
    await user.type(within(dialog).getByLabelText("Name"), "Local laboratory");
    await user.type(within(dialog).getByLabelText("Base URL"), "http://localhost:8123/v1");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const write = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(write?.[0]).toContain("/v1/model-settings");
    const body: unknown = JSON.parse(String(write?.[1]?.body));
    expect(body).toEqual({ expectedRevision: "models-r1", change: { kind: "saveProvider", provider: { id: "local-laboratory", name: "Local laboratory", npm: "@ai-sdk/openai-compatible", baseURL: "http://localhost:8123/v1" }, credential: { kind: "keep" } } });
    expect(fetcher.mock.calls.every(([url]) => String(url).endsWith("/v1/model-settings"))).toBe(true);
  });

  it("hides owner model management from account sessions", async () => {
    view?.unmount();
    view = undefined;
    setSignedInAccount("lab-guest");
    await renderAt("/settings/agents");
    expect(screen.queryByRole("heading", { name: "Model configuration" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add endpoint" })).not.toBeInTheDocument();
  });
});

// Hiding a section from the sidebar does not close its route: `/settings/
// connectors` typed by hand rendered the MCP card, whose "Add" is the same
// refused config write. Every desktopOnly section is now answered by one line.
describe("a desktop-only settings route reached by URL in the web client", () => {
  const initialRuntime = useRuntimeStore.getState();

  beforeEach(async () => {
    setSignedInAccount(null);
    stubModelSettings();
    vi.spyOn(runtime, "getClient").mockReturnValue(webClient());
    useRuntimeStore.setState({ status: "ready", defaultModel: "openai/gpt-5.2", switching: false });
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    view?.unmount();
    view = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setSignedInAccount(null);
    useRuntimeStore.setState(initialRuntime, true);
  });

  it("names the section and says where it lives, offering no MCP write", async () => {
    await renderAt("/settings/connectors");

    expect(screen.getByRole("heading", { level: 1, name: "Connectors" })).toBeInTheDocument();
    expect(screen.getByText("This section is available in the desktop app.")).toBeInTheDocument();
    expect(screen.queryByText("MCP servers")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Name — e.g. jupyter/)).not.toBeInTheDocument();
  });

  it("still serves the sections the web client does support", async () => {
    // Only the hidden ones are answered this way: Agents must be untouched.
    await renderAt("/settings/agents");

    expect(screen.getByRole("heading", { level: 1, name: "Agents" })).toBeInTheDocument();
    expect(
      screen.queryByText("This section is available in the desktop app."),
    ).not.toBeInTheDocument();
  });
});
