import { describe, expect, it } from "vitest";
import type { WorkflowDefinition } from "@ai4s/sdk";
import { connectWorkflowNodes } from "./WorkflowCanvas";

const definition: WorkflowDefinition = { schemaVersion: 1, title: "Graph", goal: "Connect assignments", limits: { maxNodes: 12, maxParallelNodes: 2, maxAttempts: 2, maxAssignments: 24 }, nodes: ["first", "second", "third"].map((id) => ({ kind: "agent", id, expertId: "research", goal: id, model: { kind: "inherit-expert" }, dependsOn: [], inputs: [], viewpoint: null, outputContract: { artifacts: [], requireEvidence: false } })) };

describe("workflow dependency editing", () => {
  it("creates the requested dependency while preserving source definitions and node positions", () => {
    const source = { ...definition, canvas: { positions: { first: { x: 120, y: 90 } } } };
    const connected = connectWorkflowNodes(source, "first", "second");
    expect(connected.nodes[1].dependsOn).toEqual(["first"]);
    expect(connected.nodes[0].dependsOn).toEqual([]);
    expect(source.nodes[1].dependsOn).toEqual([]);
    expect(connected.canvas).toEqual({ positions: { first: { x: 120, y: 90 } } });
  });

  it("rejects self, duplicate, missing, and indirect cyclic connections", () => {
    const chain = connectWorkflowNodes(connectWorkflowNodes(definition, "first", "second"), "second", "third");
    expect(() => connectWorkflowNodes(chain, "first", "first")).toThrow("self");
    expect(() => connectWorkflowNodes(chain, "first", "second")).toThrow("duplicate");
    expect(() => connectWorkflowNodes(chain, "missing", "third")).toThrow("missing");
    expect(() => connectWorkflowNodes(chain, "third", "first")).toThrow("cycle");
    expect(chain.nodes.map((node) => node.dependsOn)).toEqual([[], ["first"], ["second"]]);
  });
});
