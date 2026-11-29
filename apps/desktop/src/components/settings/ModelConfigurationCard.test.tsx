import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModelSettingsClient, type ModelSettingsSnapshot, type SaveModelSettings } from "@ai4s/sdk";
import { ModelConfigurationCard } from "./ModelConfigurationCard";

function host(
  overrides: Partial<ModelSettingsSnapshot> = {},
  discovered: { id: string; context: number | null }[] = [],
) {
  const state: ModelSettingsSnapshot = {
    revision: "first", applyState: "saved", defaultModel: null, agentModels: {}, agentVariants: {}, references: [], modelTests: [],
    disabledModels: ["builtin/unusable"], disabledProviders: [],
    providers: [{ id: "lab", name: "Lab", npm: "@ai-sdk/openai-compatible", baseURL: "http://localhost:8000/v1", hasCredential: true, models: [] }],
    ...overrides,
  };
  const save = vi.fn(async (_request: SaveModelSettings) => ({ ...state, revision: "second" }));
  const discover = vi.fn(async (input: { baseURL: string }) => ({ baseURL: input.baseURL, models: discovered }));
  const onTest = vi.fn(async (modelId: string) => ({ status: "passed" as const, modelId, checkedAt: 123 }));
  const onChanged = vi.fn();
  const client = new ModelSettingsClient({ list: async () => state, save, discover });
  render(<ModelConfigurationCard client={client} catalog={[{ id: "builtin", name: "Builtin", models: [{ id: "unusable", name: "Unavailable here", userEnabled: false }] }]} onChanged={onChanged} onTest={onTest} />);
  return { save, discover, onChanged, onTest };
}

describe("ModelConfigurationCard", () => {
  it("edits a builtin model as a local override without changing its native adapter", async () => {
    const h = host();
    await userEvent.click(await screen.findByText("Builtin", { exact: true }));
    await userEvent.click(screen.getByRole("button", { name: "Edit model Unavailable here" }));
    const dialog = screen.getByRole("dialog", { name: "Edit model" });
    expect(within(dialog).getByLabelText("Model ID")).toBeDisabled();
    await userEvent.clear(within(dialog).getByLabelText("Display name"));
    await userEvent.type(within(dialog).getByLabelText("Display name"), "Research model");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "saveModel", providerId: "builtin", model: { id: "unusable", name: "Research model", context: null, output: null, reasoning: null, modalities: null, variants: null } } }));
    expect(h.discover).not.toHaveBeenCalled();
  });

  it("removes a builtin provider through reversible policy", async () => {
    const h = host();
    await userEvent.click(await screen.findByText("Builtin", { exact: true }));
    await userEvent.click(screen.getByRole("button", { name: "Remove Builtin from new selections" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "setProviderDisabled", providerId: "builtin", disabled: true } }));
  });

  it("keeps removed providers out of available groups and can restore them", async () => {
    const h = host({ disabledProviders: ["builtin"] });
    await userEvent.click(await screen.findByText("Removed providers (1)"));
    expect(screen.queryByRole("button", { name: "Remove Builtin from new selections" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Enable Unavailable here for chats and workflows", hidden: true })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Restore provider" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "setProviderDisabled", providerId: "builtin", disabled: false } }));
  });

  it("accepts an exact user-entered provider ID independent of its display name", async () => {
    const h = host();
    await userEvent.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const dialog = screen.getByRole("dialog", { name: "Add endpoint" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "Research endpoint");
    await userEvent.type(within(dialog).getByLabelText("Provider ID"), "lab_exact-id");
    await userEvent.type(within(dialog).getByLabelText("Base URL"), "http://localhost:8001/v1");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "saveProvider", provider: { id: "lab_exact-id", name: "Research endpoint", npm: "@ai-sdk/openai-compatible", baseURL: "http://localhost:8001/v1" }, credential: { kind: "keep" } } }));
  });
  it("keeps a disabled catalog model visible so the user can enable it again", async () => {
    const h = host();
    await userEvent.click(await screen.findByText("Builtin", { exact: true }));
    const toggle = await screen.findByRole("switch", { name: "Enable Unavailable here for chats and workflows" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await userEvent.click(toggle);
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "setDisabled", model: "builtin/unusable", disabled: false } }));
    expect(h.onTest).not.toHaveBeenCalled();
    expect(h.discover).not.toHaveBeenCalled();
  });

  it("accepts a manual model ID with unknown metadata without running discovery or inference", async () => {
    const h = host();
    await userEvent.click(await screen.findByText("Lab", { exact: true }));
    await userEvent.click(screen.getByRole("button", { name: "Add model" }));
    const dialog = screen.getByRole("dialog", { name: "Add model" });
    await userEvent.type(within(dialog).getByLabelText("Model ID"), "research/model-2026");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "saveModel", providerId: "lab", model: { id: "research/model-2026", name: "research/model-2026", context: null, output: null, reasoning: null, modalities: null, variants: null } } }));
    expect(h.discover).not.toHaveBeenCalled();
    expect(h.onTest).not.toHaveBeenCalled();
  });

  it("keeps an existing key by default and sends an explicit clear without reading the key", async () => {
    const h = host();
    await userEvent.click(await screen.findByText("Lab", { exact: true }));
    await userEvent.click(screen.getByRole("button", { name: "Edit endpoint" }));
    const dialog = screen.getByRole("dialog", { name: "Edit endpoint" });
    const credential = within(dialog).getByRole("combobox", { name: "API key" });
    expect(credential).toHaveValue("keep");
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
    await userEvent.selectOptions(credential, "clear");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "saveProvider", provider: { id: "lab", name: "Lab", npm: "@ai-sdk/openai-compatible", baseURL: "http://localhost:8000/v1" }, credential: { kind: "clear" } } }));
  });

  it("shows persisted test scope and time and runs tools only when explicitly requested", async () => {
    const h = host({ disabledModels: [], modelTests: [{ modelId: "builtin/unusable", testType: "connectivity", status: "stale", checkedAt: 1_700_000_000_000, configurationFingerprint: "a".repeat(64), error: null }] });
    await userEvent.click(await screen.findByText("Builtin", { exact: true }));
    expect(screen.getByText("Connectivity: Configuration changed; test again")).toBeVisible();
    expect(document.querySelector('time[datetime="2023-11-14T22:13:20.000Z"]')).toBeVisible();
    expect(h.onTest).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /^Test tools$/ }));
    await waitFor(() => expect(h.onTest).toHaveBeenCalledWith("builtin/unusable", "tools"));
    expect(await screen.findByText("Tool fixture: Request passed")).toBeVisible();
    expect(h.save).not.toHaveBeenCalled();
    expect(h.discover).not.toHaveBeenCalled();
  });

  it("rejects non-ASCII custom provider IDs and batches discovered models into saveModels", async () => {
    const h = host({}, [{ id: "m1", context: 64000 }, { id: "m2", context: null }]);
    await userEvent.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const providerDialog = screen.getByRole("dialog", { name: "Add endpoint" });
    await userEvent.type(within(providerDialog).getByLabelText("Name"), "波尔");
    await userEvent.type(within(providerDialog).getByLabelText("Provider ID"), "波尔");
    await userEvent.type(within(providerDialog).getByLabelText("Base URL"), "http://127.0.0.1:3425/v1");
    await userEvent.click(within(providerDialog).getByRole("button", { name: "Save" }));
    expect(within(providerDialog).getByRole("alert").textContent).toMatch(/ASCII/i);
    expect(h.save).not.toHaveBeenCalled();
    await userEvent.click(within(providerDialog).getAllByRole("button", { name: "Cancel" })[0]);

    await userEvent.click(screen.getByText("Lab", { exact: true }));
    await userEvent.click(screen.getByRole("button", { name: "Add model" }));
    const modelDialog = screen.getByRole("dialog", { name: "Add model" });
    await userEvent.click(within(modelDialog).getByRole("button", { name: "Fetch models" }));
    await userEvent.click(await within(modelDialog).findByRole("button", { name: "Select all (2)" }));
    await userEvent.click(within(modelDialog).getByRole("button", { name: "Add selected (2)" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({
      expectedRevision: "first",
      change: {
        kind: "saveModels",
        providerId: "lab",
        models: [
          { id: "m1", name: "m1", context: 64000, output: null, reasoning: null, modalities: null, variants: null },
          { id: "m2", name: "m2", context: null, output: null, reasoning: null, modalities: null, variants: null },
        ],
      },
    }));
  });

  it("renders shared local config toggle, sync, source badges, and hidden item restore", async () => {
    const h = host({
      shareLocalConfig: true,
      sharedSyncAt: 1_700_000_000,
      hiddenSharedProviders: [],
      hiddenSharedModels: ["lab/old-model"],
      providers: [
        {
          id: "lab",
          name: "Lab",
          npm: "@ai-sdk/openai-compatible",
          baseURL: "http://localhost:8000/v1",
          hasCredential: true,
          kind: "custom",
          source: "shared",
          models: [{ id: "model", name: "Local model", context: null, output: null, reasoning: null, modalities: null, variants: null, source: "overridden" }],
        },
      ],
    });
    expect(await screen.findByText("Shared")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sync both ways" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "first", change: { kind: "syncShared" } }));
    await userEvent.click(screen.getByText("Hidden shared items (1)"));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ expectedRevision: "second", change: { kind: "restoreSharedModel", providerId: "lab", modelId: "old-model" } }));
  });

  it("supports native OpenCode JSON editing with full provider fields", async () => {
    const h = host();
    await userEvent.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const dialog = screen.getByRole("dialog", { name: "Add endpoint" });
    await userEvent.click(within(dialog).getByRole("tab", { name: /Native JSON/i }));
    await userEvent.type(within(dialog).getByLabelText("Provider ID"), "openrouter");
    const textarea = within(dialog).getByLabelText(/Native JSON/i);
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          name: "OpenRouter",
          npm: "@openrouter/ai-sdk-provider",
          env: ["OPENROUTER_API_KEY"],
          options: { baseURL: "https://openrouter.ai/api/v1", timeout: 30000 },
        }),
      },
    });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({
      expectedRevision: "first",
      change: {
        kind: "saveNativeProviderJson",
        providerId: "openrouter",
        config: {
          name: "OpenRouter",
          npm: "@openrouter/ai-sdk-provider",
          env: ["OPENROUTER_API_KEY"],
          options: { baseURL: "https://openrouter.ai/api/v1", timeout: 30000 },
        },
        credential: { kind: "keep" },
      },
    }));
  });

  it("auto-generates an ASCII ID for non-ASCII endpoint names like 波尔 when Provider ID is left blank", async () => {
    const h = host();
    await userEvent.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const dialog = screen.getByRole("dialog", { name: "Add endpoint" });
    await userEvent.type(within(dialog).getByLabelText("Name"), "波尔");
    await userEvent.type(within(dialog).getByLabelText("Base URL"), "http://127.0.0.1:3425/v1");
    const keyInput = dialog.querySelector('input[type="password"]') as HTMLInputElement;
    await userEvent.type(keyInput, "magpie");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({
      expectedRevision: "first",
      change: {
        kind: "saveProvider",
        provider: {
          id: "custom-78aa65e3",
          name: "波尔",
          npm: "@ai-sdk/openai-compatible",
          baseURL: "http://127.0.0.1:3425/v1",
        },
        credential: { kind: "replace", value: "magpie" },
      },
    }));
  });
});
