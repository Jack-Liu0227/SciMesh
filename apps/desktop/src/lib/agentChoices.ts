// New conversations use OpenCode; recorded legacy sessions keep their label.
import { loadAcpAgents, type AcpAgentConfig } from "./acpAgents";
import { CLI_AGENTS, catalogAgent } from "./cliAgents";

/** True for an entry that starts one of the catalog agents. */
export function runsCatalogCommand(agent: AcpAgentConfig): boolean {
  const line = [agent.command, ...agent.args].join(" ");
  return CLI_AGENTS.some((c) => [c.command, ...c.args].join(" ") === line);
}

export interface AgentChoice {
  /** ACP agent id, or null for OpenCode. */
  id: string | null;
  name: string;
}

export const OPENCODE_NAME = "OpenCode";

export function useAgentChoices(current: string | null): {
  choices: AgentChoice[];
  /** Only OpenCode is offered for new work. */
  pick: (id: string | null) => string | null;
} {
  const configured = loadAcpAgents();
  const choices: AgentChoice[] = [{ id: null, name: OPENCODE_NAME }];
  // A conversation on an agent since uninstalled or removed still names it.
  if (current && !choices.some((c) => c.id === current)) {
    const name = configured.find((a) => a.id === current)?.name ?? catalogAgent(current)?.name;
    choices.push({ id: current, name: name ?? current });
  }

  const pick = (id: string | null) => {
    if (id !== null) throw new Error("New conversations use the bundled OpenCode runtime.");
    return null;
  };
  return { choices, pick };
}
