import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { OPENCODE_VERSION } from "@ai4s/sdk";
import { loadAcpAgents, activeAcpAgentId } from "@/lib/acpAgents";
import { AgentsCard } from "./AgentsCard";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

beforeEach(async () => {
  await i18n.changeLanguage("en");
  window.localStorage.clear();
  invoke.mockClear();
});

describe("OpenCode runtime settings", () => {
  it("shows only bundled OpenCode and does not probe external agents or accounts", () => {
    render(<AgentsCard />);
    expect(screen.getByText("OpenCode")).toBeInTheDocument();
    expect(screen.getByText(OPENCODE_VERSION)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByText(/Claude Code|Codex|Gemini CLI|DeepSeek Harness/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Install|Add account|Add an agent/ })).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("preserves saved legacy agent and account settings without offering new runtime choices", () => {
    const entries = [{ id: "acp-1", name: "My agent", command: "my-agent", args: ["--acp"] }];
    window.localStorage.setItem("ai4s.acp.agents.v1", JSON.stringify(entries));
    window.localStorage.setItem("ai4s.acp.active.v1", "acp-1");
    render(<AgentsCard />);
    expect(loadAcpAgents()).toEqual(entries);
    expect(activeAcpAgentId()).toBe("acp-1");
    expect(screen.queryByText("My agent")).not.toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });
});
