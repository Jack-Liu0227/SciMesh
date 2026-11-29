// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { OpenCodeClient } from "@ai4s/sdk";

function transport(routes: Record<string, unknown>) {
  const calls: { request: string; body: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const request = `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`;
    calls.push({ request, body: init?.body ? JSON.parse(String(init.body)) : null });
    const value = routes[request];
    return new Response(JSON.stringify(value ?? {}), { status: value === undefined ? 404 : 200 });
  };
  return { calls, fetchImpl };
}

describe("OpenCode model admission policy", () => {
  it("reads authoritative host ownership metadata for a session omitted from the current list", async () => {
    const metadata = { ai4s: { workflowRunId: "workflow-test", nodeId: "analysis", attemptId: "attempt-test" } };
    const h = transport({ "GET /api/session/ses_host": { data: { id: "ses_host", title: "Analysis", metadata } } });
    const client = new OpenCodeClient({ fetchImpl: h.fetchImpl });
    expect(await client.getSessionMeta("ses_host")).toEqual({ id: "ses_host", title: "Analysis", metadata });
  });

  it("rejects an explicit disabled model before a model binding or prompt is submitted", async () => {
    const h = transport({});
    const policy = vi.fn(async (model: string) => { throw new Error(`Disabled ${model}`); });
    const client = new OpenCodeClient({ fetchImpl: h.fetchImpl, modelPolicy: policy });
    await expect(client.sendPrompt("ses", "Investigate", undefined, "lab/disabled")).rejects.toThrow("Disabled lab/disabled");
    expect(policy).toHaveBeenCalledWith("lab/disabled");
    expect(h.calls).toEqual([]);
  });

  it("checks the loaded expert binding when the turn inherits its model", async () => {
    const h = transport({
      "POST /api/session/ses/agent": { data: true },
      "GET /api/session/ses": { data: { id: "ses", model: { providerID: "lab", id: "previous" }, location: { directory: "D:/workspace" } } },
      "GET /api/agent": { data: [{ id: "materials-data", model: { providerID: "lab", id: "disabled" } }] },
    });
    const policy = vi.fn(async (model: string) => { if (model === "lab/disabled") throw new Error("Disabled expert model"); });
    const client = new OpenCodeClient({ fetchImpl: h.fetchImpl, modelPolicy: policy });
    await expect(client.sendPrompt("ses", "Investigate", "materials-data")).rejects.toThrow("Disabled expert model");
    expect(policy).toHaveBeenCalledWith("lab/disabled");
    expect(h.calls.map((call) => call.request)).toEqual(["POST /api/session/ses/agent", "GET /api/session/ses", "GET /api/agent"]);
  });

  it("binds an allowed model and reasoning variant using the native request shape", async () => {
    const h = transport({ "POST /api/session/ses/model": { data: true }, "POST /api/session/ses/prompt": { data: true } });
    const policy = vi.fn(async () => {});
    const client = new OpenCodeClient({ fetchImpl: h.fetchImpl, modelPolicy: policy });
    await client.sendPrompt("ses", "Investigate", undefined, "lab/research/model", "high");
    expect(policy).toHaveBeenCalledWith("lab/research/model");
    expect(h.calls).toEqual([
      { request: "POST /api/session/ses/model", body: { model: { providerID: "lab", id: "research/model", variant: "high" } } },
      { request: "POST /api/session/ses/prompt", body: { text: "Investigate" } },
    ]);
  });

  it("does not let a direct default-model update bypass policy", async () => {
    const patch = vi.fn();
    const client = new OpenCodeClient({ config: { read: async () => ({}), patch }, modelPolicy: async () => { throw new Error("Disabled model"); } });
    await expect(client.setDefaultModel("lab/disabled")).rejects.toThrow("Disabled model");
    expect(patch).not.toHaveBeenCalled();
  });
});
