import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { useRuntimeStore } from "@/lib/runtime";
import { useAccountsStore } from "@/lib/agentAccounts";
import { ModelPicker, type AgentControl } from "./ModelPicker";

const MODEL = {
  id: "model", name: "Model", category: "model", type: "select", currentValue: "opus",
  options: [{ value: "opus", name: "Opus" }, { value: "sonnet", name: "Sonnet", description: "Faster" }],
};
function control(overrides: Partial<AgentControl> = {}): AgentControl {
  return { value: null, locked: false, onChange: vi.fn(), options: [], onOption: vi.fn(), ...overrides };
}
function renderPicker(agent: AgentControl) {
  return render(<MemoryRouter><ModelPicker sessionId="draft:leaf" agent={agent} /></MemoryRouter>);
}

describe("OpenCode-only model picker and legacy session ownership", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    window.localStorage.clear();
    window.localStorage.setItem("ai4s.acp.agents.v1", JSON.stringify([{ id: "cli-claude-code", name: "Claude Code", command: "npx", args: [] }]));
    useRuntimeStore.setState({ providers: [], defaultModel: null });
    useAccountsStore.setState({ byKind: {}, defaults: {} });
  });

  it("does not offer external runtime, account, or installation controls for a new draft", async () => {
    const onNeedOptions = vi.fn();
    const agent = control({ value: "cli-claude-code", onNeedOptions });
    renderPicker(agent);
    await userEvent.click(screen.getByRole("button", { name: /switch model/i }));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText("Claude Code")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByText(/More agents/)).not.toBeInTheDocument();
    expect(agent.onChange).not.toHaveBeenCalled();
    expect(onNeedOptions).not.toHaveBeenCalled();
  });

  it("preserves the model and account label of an existing ACP conversation", async () => {
    useAccountsStore.setState({ byKind: { claude: { default: null, accounts: [{ id: "acct-1", kind: "claude", email: "second@lab.org", addedAtMs: 1 }] } } });
    const agent = control({ value: "cli-claude-code~acct-1", locked: true, options: [MODEL] });
    renderPicker(agent);
    const chip = screen.getByRole("button", { name: /switch model/i });
    expect(chip).toHaveTextContent(/^Opus \(second\)$/);
    await userEvent.click(chip);
    expect(screen.getByText("Claude Code (second)")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Sonnet/ }));
    expect(agent.onOption).toHaveBeenCalledWith("model", "sonnet");
  });

  it("reads a historical session's own selectors without offering runtime replacement", async () => {
    const onNeedOptions = vi.fn();
    renderPicker(control({ value: "cli-claude-code", locked: true, onNeedOptions }));
    await userEvent.click(screen.getByRole("button", { name: /switch model/i }));
    expect(onNeedOptions).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Manage agents|More agents/)).not.toBeInTheDocument();
  });
});
