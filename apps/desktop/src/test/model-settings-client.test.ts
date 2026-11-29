import { describe, expect, it, vi } from "vitest";
import { ModelSettingsClient, type ModelSettingsTransport, type SaveModelSettings } from "@ai4s/sdk";

const state = {
  revision: "revision-1", applyState: "saved", disabledModels: ["openai/retired"], disabledProviders: [],
  defaultModel: "lab/model", agentModels: { research: "lab/model" }, agentVariants: { research: "high" },
  references: [{ kind: "default", id: "default", model: "lab/model" }], modelTests: [],
  providers: [{
    id: "lab", name: "Lab", npm: "@ai-sdk/openai-compatible", baseURL: "http://localhost:8000/v1",
    hasCredential: true, models: [{ id: "model", name: "Model", context: null, output: 2048, reasoning: null, modalities: null, variants: null }],
  }],
};

function client(overrides: Partial<ModelSettingsTransport> = {}) {
  const transport = {
    list: vi.fn().mockResolvedValue(state), save: vi.fn().mockResolvedValue(state),
    discover: vi.fn().mockResolvedValue({ baseURL: "http://localhost:8000/v1", models: [{ id: "model", context: null }] }),
    ...overrides,
  };
  return { transport, client: new ModelSettingsClient(transport) };
}

describe("host model settings client", () => {
  it("keeps unknown limits and saved application state visible", async () => {
    expect(await client().client.list()).toEqual(state);
  });

  it("preserves explicit clear operations and revision conflicts", async () => {
    const h = client();
    const request: SaveModelSettings = { expectedRevision: "revision-1", change: { kind: "saveModel", providerId: "lab", model: state.providers[0].models[0] } };
    await h.client.save(request);
    expect(h.transport.save).toHaveBeenCalledWith({ expectedRevision: "revision-1", change: { kind: "saveModel", providerId: "lab", model: { id: "model", name: "Model", context: null, output: 2048, reasoning: null, modalities: null, variants: null } } });
    const conflicting = client({ save: async () => { throw new Error("Model settings changed in another client"); } });
    await expect(conflicting.client.save(request)).rejects.toThrow("changed in another client");
  });

  it("does not expose extra provider credential fields from a response", async () => {
    const withExtraFields = { ...state, providers: [{ ...state.providers[0], apiKey: "synthetic-private-key" }] };
    const result = await client({ list: async () => withExtraFields }).client.list();
    expect(JSON.stringify(result)).not.toContain("synthetic-private-key");
    expect(result.providers[0].hasCredential).toBe(true);
  });

  it("requests stored-key discovery without receiving or inventing a key", async () => {
    const h = client();
    const result = await h.client.discover({ providerId: "lab", baseURL: "http://localhost:8000/v1", kind: "openai" });
    expect(h.transport.discover).toHaveBeenCalledWith({ providerId: "lab", baseURL: "http://localhost:8000/v1", kind: "openai" });
    expect(result).toEqual({ baseURL: "http://localhost:8000/v1", models: [{ id: "model", context: null }] });
    expect(result).not.toHaveProperty("inferenceAvailable");
  });

  it("rejects malformed application states and model limits", async () => {
    await expect(client({ list: async () => ({ ...state, applyState: "probably-working" }) }).client.list()).rejects.toThrow("application state");
    await expect(client({ discover: async () => ({ baseURL: "http://localhost:8000/v1", models: [{ id: "model", context: -1 }] }) }).client.discover({ baseURL: "http://localhost:8000/v1", kind: "openai" })).rejects.toThrow("model limit");
  });

  it("preserves test scope, stale status, timestamp and safe fields across reload", async () => {
    const observation = { modelId: "lab/model", testType: "tools", status: "stale", checkedAt: 1_700_000_000_000, configurationFingerprint: "a".repeat(64), error: null };
    const result = await client({ list: async () => ({ ...state, modelTests: [{ ...observation, request: "private-prompt", apiKey: "private-key" }] }) }).client.list();
    expect(result.modelTests).toEqual([observation]);
    expect(JSON.stringify(result)).not.toContain("private-");
    await expect(client({ list: async () => ({ ...state, modelTests: [{ ...observation, testType: "everything" }] }) }).client.list()).rejects.toThrow("test type");
  });

  it("parses shared overlay metadata when present without injecting keys when absent", async () => {
    const sharedState = {
      ...state,
      shareLocalConfig: true,
      sharedSyncAt: 1_700_000_001,
      hiddenSharedProviders: ["legacy"],
      hiddenSharedModels: ["magpie/old-model"],
      providers: [{
        ...state.providers[0],
        source: "overridden",
        models: [{ ...state.providers[0].models[0], source: "shared" }],
      }],
    };
    const result = await client({ list: async () => sharedState }).client.list();
    expect(result).toEqual(sharedState);
  });
});
