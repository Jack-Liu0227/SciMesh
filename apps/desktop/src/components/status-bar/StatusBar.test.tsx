import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { useUsageStore, type AgentUsage, type TokenTotals, type UsageSummary } from "@/lib/usage";
import { StatusBar } from "./StatusBar";
vi.mock("@/lib/tauri", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tauri")>()), isTauri: false }));
function totals(fields: Partial<TokenTotals>): TokenTotals {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, pricedTurns: 0, unpricedTurns: 0, ...fields };
}
function agent(name: string, fields: Partial<AgentUsage> = {}): AgentUsage {
  return { agent: name, today: totals({}), week: totals({}), ...fields };
}
function showUsage(summary: Partial<UsageSummary>) {
  useUsageStore.setState({ loading: false, summary: { agents: [], codexRateLimits: [], scannedFiles: 0, skippedFiles: 0, scanMs: 0, ...summary } });
}

describe("OpenCode usage status", () => {
  beforeEach(async () => { await i18n.changeLanguage("en"); useUsageStore.setState({ summary: null, loading: false }); });
  it("takes no space when there is no OpenCode usage", () => {
    showUsage({ agents: [agent("claude", { today: totals({ costUsd: 12, pricedTurns: 3 }) }), agent("codex", { today: totals({ costUsd: 9, pricedTurns: 2 }) })] });
    expect(render(<StatusBar />).container).toBeEmptyDOMElement();
  });
  it("shows only the bundled runtime's spend even when external agent usage was scanned", async () => {
    showUsage({ agents: [agent("workbench", { today: totals({ costUsd: 3, pricedTurns: 2 }), week: totals({ costUsd: 15, pricedTurns: 10 }) }), agent("claude", { today: totals({ costUsd: 12, pricedTurns: 3 }) })] });
    const { container } = render(<StatusBar />);
    expect(container.firstElementChild).toHaveClass("h-6", "border-t");
    expect(screen.getByText("$3.00")).toBeInTheDocument();
    expect(screen.queryByText("$12.00")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Usage" }));
    const popover = within(await screen.findByRole("dialog"));
    expect(popover.getByText("OpenCode")).toBeInTheDocument();
    expect(popover.getByText("$15.00")).toBeInTheDocument();
    expect(popover.queryByText(/Claude Code|Codex/)).not.toBeInTheDocument();
  });
  it("reports tokens when model pricing is unknown and does not invent a zero price", async () => {
    showUsage({ agents: [agent("workbench", { today: totals({ inputTokens: 4_000_000, unpricedTurns: 9 }), week: totals({ inputTokens: 4_000_000, unpricedTurns: 9 }) })] });
    render(<StatusBar />);
    expect(screen.queryByText("$0")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Usage" }));
    expect(within(await screen.findByRole("dialog")).getAllByText("4.0M tok").length).toBeGreaterThan(0);
  });
  it("preserves per-session OpenCode accounting", async () => {
    showUsage({ agents: [agent("workbench", { week: totals({ costUsd: 7, pricedTurns: 4 }) })], sessions: [{ sessionId: "ses_one", week: totals({ costUsd: 2, pricedTurns: 1 }) }] });
    render(<StatusBar />);
    await userEvent.click(screen.getByRole("button", { name: "Usage" }));
    expect(within(await screen.findByRole("dialog")).getByText("ses_one")).toBeInTheDocument();
  });
});
