import { describe, expect, it } from "vitest";
import type { ProviderInfo } from "@ai4s/sdk";
import {
  filterModelOptions,
  flattenModelOptions,
  selectableModelOptions,
  type ModelFilter,
} from "./modelCatalog";

const providers: ProviderInfo[] = [
  {
    id: "openai",
    name: "OpenAI",
    models: [
      { id: "gpt-5.2", name: "GPT-5.2" },
      { id: "o3", name: "o3" },
    ],
  },
  {
    id: "ollama-cloud",
    name: "Ollama Cloud",
    models: [{ id: "qwen3-coder", name: "Qwen3 Coder" }],
  },
];

const options = flattenModelOptions(providers);
const favorites = ["openai/o3", "missing/model"];
const recent = ["ollama-cloud/qwen3-coder", "openai/gpt-5.2", "missing/model"];

describe("model catalog", () => {
  it("flattens providers into canonical model options without changing order", () => {
    expect(options.map((m) => m.key)).toEqual([
      "openai/gpt-5.2",
      "openai/o3",
      "ollama-cloud/qwen3-coder",
    ]);
  });

  it.each([
    ["gpt-5.2", ["openai/gpt-5.2"]],
    ["QWEN3", ["ollama-cloud/qwen3-coder"]],
    ["ollama cloud", ["ollama-cloud/qwen3-coder"]],
    ["OPENAI", ["openai/gpt-5.2", "openai/o3"]],
  ])("searches model names, ids, and providers with query %s", (query, expected) => {
    expect(filterModelOptions(options, { kind: "all" }, query, favorites, recent).map((m) => m.key))
      .toEqual(expected);
  });

  it("filters favorites while keeping unavailable favorites outside the visible list", () => {
    expect(filterModelOptions(options, { kind: "favorites" }, "", favorites, recent).map((m) => m.key))
      .toEqual(["openai/o3"]);
  });

  it("preserves recent preference order", () => {
    expect(filterModelOptions(options, { kind: "recent" }, "", favorites, recent).map((m) => m.key))
      .toEqual(["ollama-cloud/qwen3-coder", "openai/gpt-5.2"]);
  });

  it("limits a provider filter (an empty query filters nothing away)", () => {
    const filter: ModelFilter = { kind: "provider", providerID: "openai" };
    expect(filterModelOptions(options, filter, "", favorites, recent).map((m) => m.key))
      .toEqual(["openai/gpt-5.2", "openai/o3"]);
    expect(filterModelOptions(options, { kind: "all" }, "", favorites, recent)).toHaveLength(3);
  });
});

describe("user model policy", () => {
  const configured = flattenModelOptions([{ id: "lab", name: "Lab", models: [
    { id: "disabled", name: "Disabled", userEnabled: false },
    { id: "enabled", name: "Enabled", userEnabled: true },
  ] }]);

  it("keeps disabled models resolvable while removing them from all selectable lists", () => {
    expect(configured.find((model) => model.key === "lab/disabled")).toMatchObject({ available: true, userEnabled: false });
    expect(selectableModelOptions(configured).map((model) => model.key)).toEqual(["lab/enabled"]);
    const filters: ModelFilter[] = [{ kind: "all" }, { kind: "favorites" }, { kind: "recent" }, { kind: "provider", providerID: "lab" }];
    for (const filter of filters) expect(filterModelOptions(configured, filter, "", ["lab/disabled"], ["lab/disabled"]).map((model) => model.key)).not.toContain("lab/disabled");
  });
});

// A provider that still advertises a model it no longer serves — Zen's actual
// state for 19 of its 25 free models.
const retiredProviders: ProviderInfo[] = [
  {
    id: "zen",
    name: "Zen",
    models: [
      { id: "dead", name: "Dead", available: false },
      { id: "live", name: "Live", available: true },
    ],
  },
];

describe("retired models", () => {
  const retired = flattenModelOptions(retiredProviders);

  it("reads a model with no availability info as available", () => {
    expect(options.every((m) => m.available)).toBe(true);
  });

  it("keeps retired models out of every list a user picks from", () => {
    expect(selectableModelOptions(retired).map((m) => m.key)).toEqual(["zen/live"]);
    for (const filter of [
      { kind: "all" } as ModelFilter,
      { kind: "favorites" } as ModelFilter,
      { kind: "recent" } as ModelFilter,
      { kind: "provider", providerID: "zen" } as ModelFilter,
    ]) {
      const visible = filterModelOptions(retired, filter, "", ["zen/dead"], ["zen/dead"]);
      expect(visible.map((m) => m.key)).not.toContain("zen/dead");
    }
  });

  it("still resolves a retired model by key, so a configured one can be named", () => {
    expect(retired.find((m) => m.key === "zen/dead")?.modelName).toBe("Dead");
  });
});
