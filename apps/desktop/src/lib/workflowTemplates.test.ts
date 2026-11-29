import { describe, expect, it } from "vitest";
import { parseWorkflowDefinition, type WorkflowExpert } from "@ai4s/sdk";
import { insertWorkflowModule, instantiateWorkflowTemplate, missingWorkflowExperts, WORKFLOW_TEMPLATES } from "./workflowTemplates";
import { layoutDag } from "@/components/workflow/dagLayout";

describe("versioned built-in workflow definitions", () => {
  it("provides four valid DAGs with explicit synthesis after each join", () => {
    expect(WORKFLOW_TEMPLATES.map((template) => template.id)).toEqual(["literatureReview", "dataAnalysis", "hypothesisComparison", "materialsResearch"]);
    for (const template of WORKFLOW_TEMPLATES) {
      expect(template.version).toBe(1);
      expect(parseWorkflowDefinition(template.definition)).toEqual(template.definition);
      expect(layoutDag(template.definition.nodes).invalid).toBe(false);
      for (const node of template.definition.nodes) {
        if (node.kind === "agent") expect(node.model).toEqual({ kind: "inherit-expert" });
        else expect(template.definition.nodes.some((downstream) => downstream.kind === "agent" && downstream.dependsOn.includes(node.id))).toBe(true);
      }
    }
  });

  it("keeps every branch's required output distinct and clones without changing its source", () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const outputs = template.definition.nodes.flatMap((node) => node.kind === "agent" ? node.outputContract.artifacts : []);
      expect(new Set(outputs).size).toBe(outputs.length);
      const copy = instantiateWorkflowTemplate(template);
      copy.title = "Project copy";
      copy.nodes[0].dependsOn.push("changed");
      expect(template.definition.title).not.toBe("Project copy");
      expect(template.definition.nodes[0].dependsOn).not.toContain("changed");
    }
  });

  it("requires exact loaded native expert identities instead of substituting a generic role", () => {
    const template = WORKFLOW_TEMPLATES[1];
    const experts: WorkflowExpert[] = [{ id: "research", description: "Generic researcher", model: null, mode: "subagent" }];
    expect(missingWorkflowExperts(template.definition, experts)).toEqual(["data-analyst"]);
    expect(missingWorkflowExperts(template.definition, [...experts, { id: "data-analyst", description: "Data analyst", model: null, mode: "subagent" }])).toEqual([]);
  });

  it("inserts the same module twice with distinct identities, dependencies, artifacts, and directory references", () => {
    const source = WORKFLOW_TEMPLATES[1].definition;
    const empty = { ...source, nodes: [], limits: { ...source.limits, maxNodes: 24 } };
    const first = insertWorkflowModule(empty, source);
    const second = insertWorkflowModule(first, source, first.nodes[4].id);
    expect(second.nodes).toHaveLength(10);
    expect(new Set(second.nodes.map((node) => node.id)).size).toBe(10);
    expect(second.nodes[5].dependsOn).toEqual([first.nodes[4].id]);
    expect(second.nodes[6].dependsOn).toEqual([second.nodes[5].id]);
    const outputs = second.nodes.flatMap((node) => node.kind === "agent" ? node.outputContract.artifacts : []);
    expect(new Set(outputs).size).toBe(8);
    const primary = second.nodes[6];
    expect(primary).toMatchObject({ kind: "agent", outputContract: { artifacts: ["workflows/modules/module-reproducible-data-analysis-2/workflows/data-analysis/primary/results.md"] }, inputs: [{ path: "workflows/modules/module-reproducible-data-analysis-2/workflows/data-analysis/data-audit.md" }] });
    if (primary.kind === "agent") expect(primary.goal).toContain("workflows/modules/module-reproducible-data-analysis-2/workflows/data-analysis/primary/");
    expect(layoutDag(second.nodes).invalid).toBe(false);
    expect(source.nodes[0].id).toBe("analysis.audit");
  });

  it("rejects a module before mutation when it exceeds the node budget or has an unavailable predecessor", () => {
    const source = WORKFLOW_TEMPLATES[1].definition;
    const target = { ...source, limits: { ...source.limits, maxNodes: 6 } };
    expect(() => insertWorkflowModule(target, source)).toThrow("node limit");
    expect(() => insertWorkflowModule({ ...source, nodes: [] }, source, "missing")).toThrow("predecessor");
    expect(target.nodes).toHaveLength(5);
  });

  it("keeps imported long custom node names within the host identity limit without collisions", () => {
    const template = instantiateWorkflowTemplate(WORKFLOW_TEMPLATES[0]);
    for (const stem of ["x".repeat(127), String.fromCodePoint(0x7814).repeat(40)]) {
      const source = { ...template, title: "A".repeat(500), nodes: template.nodes.slice(0, 2).map((node, index) => ({ ...node, id: `${stem}${index}`, dependsOn: [] })) };
      const result = insertWorkflowModule({ ...template, nodes: [] }, source);
      expect(result.nodes.every((node) => new TextEncoder().encode(node.id).length <= 128)).toBe(true);
      expect(new Set(result.nodes.map((node) => node.id)).size).toBe(2);
      expect(layoutDag(result.nodes).invalid).toBe(false);
    }
  });

  it("preserves distinct source paths and rewrites Unicode directories in goals exactly once", () => {
    const template = instantiateWorkflowTemplate(WORKFLOW_TEMPLATES[0]);
    const assignment = template.nodes[0];
    if (assignment.kind !== "agent") throw new Error("Expected an expert assignment");
    const directory = `workflows/${String.fromCodePoint(0x7814)}/`;
    const source = { ...template, title: "Paths", nodes: [{ ...assignment, goal: `Read data.csv, write workflows/data.csv, and use ${directory}.`, inputs: [{ path: "data.csv", description: "Read data.csv" }], outputContract: { artifacts: ["workflows/data.csv"], requireEvidence: false } }] };
    const result = insertWorkflowModule({ ...template, nodes: [] }, source).nodes[0];
    expect(result).toMatchObject({ kind: "agent", inputs: [{ path: "workflows/modules/module-paths-1/data.csv", description: "Read workflows/modules/module-paths-1/data.csv" }], outputContract: { artifacts: ["workflows/modules/module-paths-1/workflows/data.csv"] }, goal: `Read workflows/modules/module-paths-1/data.csv, write workflows/modules/module-paths-1/workflows/data.csv, and use workflows/modules/module-paths-1/${directory}.` });
  });
});
