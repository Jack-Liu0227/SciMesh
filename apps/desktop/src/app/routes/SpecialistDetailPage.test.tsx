import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRoleConfig } from "@/lib/specialists";
import { useRuntimeStore } from "@/lib/runtime";
import {
  deleteSpecialist,
  getAgentRoleConfig,
  resetAgentRoleConfig,
  saveAgentRoleConfig,
  saveSpecialist,
} from "@/lib/tauri";
import i18n from "@/i18n";
import { SpecialistDetailPage } from "./SpecialistDetailPage";

const mode = vi.hoisted(() => ({ desktop: true, gateway: false }));

vi.mock("@/lib/tauri", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/tauri")>(),
  get isTauri() { return mode.desktop; },
  getAgentRoleConfig: vi.fn(),
  saveAgentRoleConfig: vi.fn(async () => {}),
  resetAgentRoleConfig: vi.fn(async () => {}),
  saveSpecialist: vi.fn(async () => {}),
  deleteSpecialist: vi.fn(async () => {}),
}));
vi.mock("@/lib/webMode", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/webMode")>(),
  get isGatewayWeb() { return mode.gateway; },
}));
vi.mock("@/lib/modelSettings", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/modelSettings")>(),
  getModelSettingsClient: () => null,
  refreshModelSelectionPolicy: vi.fn(async () => {}),
}));

const defaults = useRuntimeStore.getState();

const bundledRole: AgentRoleConfig = {
  id: "literature-researcher",
  source: "bundled",
  mode: "subagent",
  description: "Finds cited literature",
  defaultDescription: "Finds cited literature",
  instructions: "Search papers carefully.",
  defaultInstructions: "Search papers carefully.",
  color: null,
  icon: null,
  model: "",
  variant: "",
  skills: null,
  blockedConnectors: [],
  hasOverrides: false,
};

beforeEach(async () => {
  mode.desktop = true;
  mode.gateway = false;
  vi.mocked(getAgentRoleConfig).mockReset();
  vi.mocked(saveAgentRoleConfig).mockClear();
  vi.mocked(resetAgentRoleConfig).mockClear();
  vi.mocked(saveSpecialist).mockClear();
  vi.mocked(deleteSpecialist).mockClear();
  await i18n.changeLanguage("en");
  useRuntimeStore.setState({
    status: "ready",
    switching: false,
    defaultModel: "openai/gpt-5",
    providers: [
      {
        id: "openai",
        name: "OpenAI",
        models: [
          { id: "gpt-5", name: "GPT-5", variants: ["low", "medium", "high"] },
          { id: "gpt-5-mini", name: "GPT-5 mini" },
        ],
      } as never,
    ],
    skills: [
      { name: "citation-management", description: "Citations" },
      { name: "nature-reader", description: "Reads papers" },
    ],
    agents: [
      { name: "build", description: "Primary agent", mode: "primary" },
      { name: "literature-researcher", description: "Finds cited literature", mode: "subagent" },
    ],
    loadCatalog: async () => {},
    reloadRuntimeConfig: async (work) => { await work(); },
  });
});

afterEach(async () => {
  useRuntimeStore.setState(defaults, true);
  await i18n.changeLanguage("en");
});

function renderPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/skills" element={<div data-testid="skills-home">Skills Home</div>} />
        <Route path="/skills/specialists/new" element={<SpecialistDetailPage />} />
        <Route path="/skills/specialists/:specialistId" element={<SpecialistDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("SpecialistDetailPage", () => {
  it("configures model, reasoning effort, instructions, and skills for a bundled expert", async () => {
    const user = userEvent.setup();
    vi.mocked(getAgentRoleConfig).mockResolvedValue(bundledRole);

    renderPage("/skills/specialists/literature-researcher");

    expect(await screen.findByRole("heading", { name: "literature-researcher" })).toBeInTheDocument();
    expect(screen.getByLabelText("Model")).toHaveValue("");
    expect(screen.getByLabelText("Reasoning effort")).toHaveValue("");

    await user.selectOptions(screen.getByLabelText("Model"), "openai/gpt-5");
    await user.selectOptions(screen.getByLabelText("Reasoning effort"), "high");
    await user.clear(screen.getByLabelText("Instructions"));
    await user.type(screen.getByLabelText("Instructions"), "Focus on Nature papers.");
    await user.click(screen.getByRole("radio", { name: "Only selected" }));
    await user.click(screen.getByRole("checkbox", { name: /citation-management/ }));

    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(saveAgentRoleConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "literature-researcher",
          model: "openai/gpt-5",
          variant: "high",
          instructions: "Focus on Nature papers.",
          skills: ["citation-management"],
        }),
      ),
    );
  });

  it("clears reasoning effort when switching to a model without reasoning variants", async () => {
    const user = userEvent.setup();
    vi.mocked(getAgentRoleConfig).mockResolvedValue({
      ...bundledRole,
      model: "openai/gpt-5",
      variant: "high",
      hasOverrides: true,
    });

    renderPage("/skills/specialists/literature-researcher");
    await screen.findByRole("heading", { name: "literature-researcher" });
    expect(screen.getByLabelText("Reasoning effort")).toHaveValue("high");

    await user.selectOptions(screen.getByLabelText("Model"), "openai/gpt-5-mini");
    expect(screen.queryByLabelText("Reasoning effort")).not.toBeInTheDocument();
    expect(screen.getByText(/does not expose configurable reasoning effort/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(saveAgentRoleConfig).toHaveBeenCalledWith(
        expect.objectContaining({ model: "openai/gpt-5-mini", variant: "" }),
      ),
    );
  });

  it("resets overrides on a non-managed role", async () => {
    const user = userEvent.setup();
    vi.mocked(getAgentRoleConfig).mockResolvedValue({
      ...bundledRole,
      model: "openai/gpt-5",
      variant: "high",
      hasOverrides: true,
    });

    renderPage("/skills/specialists/literature-researcher");
    await screen.findByRole("heading", { name: "literature-researcher" });

    await user.click(screen.getByRole("button", { name: "Reset to default" }));
    await user.click(screen.getAllByRole("button", { name: "Reset to default" }).slice(-1)[0]);

    await waitFor(() => expect(resetAgentRoleConfig).toHaveBeenCalledWith("literature-researcher"));
  });

  it("creates a new specialist with model and reasoning effort", async () => {
    const user = userEvent.setup();
    vi.mocked(getAgentRoleConfig).mockResolvedValue({
      ...bundledRole,
      id: "stats-reviewer",
      source: "managed",
      description: "Checks statistics",
      model: "openai/gpt-5",
      variant: "medium",
    });
    renderPage("/skills/specialists/new");

    await user.type(screen.getByLabelText("Name"), "Stats Reviewer");
    await user.type(screen.getByLabelText("When to use"), "Checks statistics");
    await user.selectOptions(screen.getByLabelText("Model"), "openai/gpt-5");
    await user.selectOptions(screen.getByLabelText("Reasoning effort"), "medium");
    await user.click(screen.getByRole("button", { name: "Create specialist" }));

    await waitFor(() =>
      expect(saveSpecialist).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "stats-reviewer",
          description: "Checks statistics",
          model: "openai/gpt-5",
          variant: "medium",
        }),
        true,
      ),
    );
  });

  it("navigates back to /skills when Back is clicked without unsaved edits", async () => {
    const user = userEvent.setup();
    vi.mocked(getAgentRoleConfig).mockResolvedValue(bundledRole);
    renderPage("/skills/specialists/literature-researcher");

    await screen.findByRole("heading", { name: "literature-researcher" });
    await user.click(screen.getByRole("button", { name: "Back to Skills" }));
    expect(screen.getByTestId("skills-home")).toBeInTheDocument();
  });
});
