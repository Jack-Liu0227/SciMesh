import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { leaves, useLayoutStore, type PaneContent } from "@/lib/layout";
import { useRuntimeStore } from "@/lib/runtime";
import { loadAcpAgents } from "@/lib/acpAgents";
import { ContentPane } from "./ContentPane";

vi.mock("@/components/terminal/TerminalPane", () => ({ TerminalPane: () => <div data-testid="terminal" /> }));
const adoptAcpSession = vi.fn(async () => {});

function openTerminal(content: PaneContent) {
  useLayoutStore.setState({ groups: [], activeGroupId: "", tree: null, focusedLeafId: null });
  useLayoutStore.getState().addGroup();
  const leafId = useLayoutStore.getState().openContentPane(content);
  render(<ContentPane content={content} leafId={leafId} onClose={() => {}} />);
  return leafId;
}

describe("terminal agents remain terminals in the OpenCode-only release", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    window.localStorage.clear();
    adoptAcpSession.mockClear();
    useRuntimeStore.setState({ adoptAcpSession });
  });

  it.each(["claude", "codex", "pi"] as const)("does not offer an ACP conversation for %s", (kind) => {
    const leafId = openTerminal({ kind: "terminal", cwd: "/ws/project", agent: { kind, sessionId: "legacy-1", running: true } });
    expect(screen.queryByRole("button", { name: "Open as conversation" })).not.toBeInTheDocument();
    expect(screen.getByTestId("terminal")).toBeInTheDocument();
    expect(leaves(useLayoutStore.getState().tree!).map((leaf) => leaf.id)).toEqual([leafId]);
    expect(adoptAcpSession).not.toHaveBeenCalled();
    expect(loadAcpAgents()).toEqual([]);
  });
});
