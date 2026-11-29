import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WorkflowNode, WorkflowNodeExecution } from "@ai4s/sdk";
import { DagPreview } from "./DagPreview";
import { layoutDag } from "./dagLayout";

const nodes: WorkflowNode[] = [
  { kind: "agent", id: "review.support", expertId: "literature-researcher", goal: "Read evidence", model: { kind: "inherit-expert" }, dependsOn: [], inputs: [], viewpoint: null, outputContract: { artifacts: [], requireEvidence: true } },
  { kind: "template", id: "review.join", template: "join", dependsOn: ["review.support"] },
];

describe("the DAG preview reads actual definitions and run status", () => {
  it("renders dependencies, readable labels, and node selection without dispatch", () => {
    const onSelect = vi.fn();
    const { container } = render(<DagPreview title="Editable graph" nodes={nodes} onSelectNode={onSelect} />);
    expect(screen.getByRole("img", { name: /Editable graph/ })).toBeInTheDocument();
    expect(container.querySelector('[data-dependency="review.support:review.join"]')).toBeInTheDocument();
    screen.getByRole("button", { name: "Go to assignment Supporting evidence" }).click();
    expect(onSelect).toHaveBeenCalledWith("review.support");
  });

  it("renders native receipt states and safely flags malformed draft dependencies", () => {
    const executions: WorkflowNodeExecution[] = nodes.map((node) => ({ node, status: node.kind === "agent" ? "complete" : "queued", binding: null, attempts: [], error: null, reusedFrom: null }));
    render(<DagPreview title="Run graph" nodes={nodes} executions={executions} />);
    expect(screen.getByText("Complete")).toBeInTheDocument();
    expect(screen.getByText("Queued")).toBeInTheDocument();
    const broken: WorkflowNode[] = [{ ...nodes[0], dependsOn: ["missing"] }];
    expect(layoutDag(broken).invalid).toBe(true);
    expect(layoutDag([{ ...nodes[0], dependsOn: ["review.join"] }, nodes[1]]).invalid).toBe(true);
  });
});
