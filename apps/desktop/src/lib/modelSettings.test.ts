import { afterEach, describe, expect, it, vi } from "vitest";

const identity = vi.hoisted(() => ({ account: null as string | null }));
vi.mock("./webMode", () => ({ isGatewayWeb: true, gatewayOrigin: () => "http://gateway.test", gatewayToken: () => "synthetic-owner-token", signedInAccount: () => identity.account }));
vi.mock("./tauri", () => ({ isTauri: false }));
import { ensureModelEnabled, getModelSettingsClient } from "./modelSettings";

afterEach(() => { identity.account = null; vi.unstubAllGlobals(); });

describe("model settings Gateway identity", () => {
  it("hides a cached owner configuration client after account login and leaves native admission authoritative", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    expect(getModelSettingsClient()).not.toBeNull();
    identity.account = "researcher";
    expect(getModelSettingsClient()).toBeNull();
    await ensureModelEnabled("lab/model");
    expect(fetch).not.toHaveBeenCalled();
  });
});
