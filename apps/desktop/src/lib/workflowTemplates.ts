import type { WorkflowDefinition, WorkflowExpert, WorkflowNode } from "@ai4s/sdk";

export type WorkflowTemplateId = "literatureReview" | "dataAnalysis" | "hypothesisComparison" | "materialsResearch";
export interface WorkflowTemplate {
  id: WorkflowTemplateId;
  version: 1;
  definition: WorkflowDefinition;
}

function assignment(id: string, expertId: string, goal: string, output: string, dependsOn: string[] = [], inputs: string[] = [], viewpoint: string | null = null): WorkflowNode {
  return {
    kind: "agent", id, expertId, goal, dependsOn, viewpoint,
    model: { kind: "inherit-expert" },
    inputs: inputs.map((path) => ({ path, description: "Validated evidence from an earlier workflow assignment." })),
    outputContract: { artifacts: [output], requireEvidence: true },
  };
}
function join(id: string, dependsOn: string[]): WorkflowNode { return { kind: "template", id, dependsOn, template: "join" }; }
function definition(title: string, goal: string, nodes: WorkflowNode[]): WorkflowDefinition {
  return { schemaVersion: 1, title, goal, nodes, limits: { maxParallelNodes: 2, maxNodes: 12, maxAttempts: 2, maxAssignments: 24 } };
}

/** Editable starting definitions. Loading one never saves or executes it. */
export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: "literatureReview", version: 1,
    definition: definition("Literature review", "Build a cited literature review of the research question. Define the topic, scope, date range, and inclusion criteria before running this workflow.", [
      assignment("review.support", "literature-researcher", "Find and assess literature supporting the research question. Record search terms, inclusion criteria, source identifiers, claims, and limitations. Use only available search tools and write the evidence to the assigned output.", "workflows/literature-review/supporting-evidence.md", [], [], "Assess the strongest supporting evidence."),
      assignment("review.challenge", "literature-researcher", "Independently inspect conflicting literature, methodological weaknesses, and gaps relevant to the research question. Preserve citations and distinguish missing evidence from negative results.", "workflows/literature-review/conflicting-evidence.md", [], [], "Challenge the main claim and look for contradictory evidence."),
      join("review.join", ["review.support", "review.challenge"]),
      assignment("review.synthesis", "literature-researcher", "Synthesize both validated evidence branches into a literature review. Compare methods and results, cite original sources, distinguish agreement from disagreement, and state unresolved questions. Do not invent references.", "workflows/literature-review/review.md", ["review.join"], ["workflows/literature-review/supporting-evidence.md", "workflows/literature-review/conflicting-evidence.md"]),
    ]),
  },
  {
    id: "dataAnalysis", version: 1,
    definition: definition("Reproducible data analysis", "Analyze the real dataset in this workspace. Set the input dataset paths, units, research question, and analysis constraints before running. Keep raw data unchanged and use only available tools.", [
      assignment("analysis.audit", "data-analyst", "Inspect the supplied dataset, variable definitions, units, missingness, sample identities, and data quality. Record the actual input paths and hashes. Produce an audit and analysis-ready recommendations without altering raw files. If no dataset is supplied, report the missing input.", "workflows/data-analysis/data-audit.md"),
      assignment("analysis.primary", "data-analyst", "Read the validated audit and perform the primary analysis of the supplied research question using available tools. Record methods, transformations, units, code paths, actual results, and uncertainty. Write outputs only under workflows/data-analysis/primary/.", "workflows/data-analysis/primary/results.md", ["analysis.audit"], ["workflows/data-analysis/data-audit.md"], "Estimate the primary effect with justified assumptions."),
      assignment("analysis.robustness", "data-analyst", "Read the validated audit and assess robustness with alternative justified assumptions, exclusions, or models. Record reproducible methods and actual results. Do not invent data or execute unapproved installs. Write outputs only under workflows/data-analysis/robustness/.", "workflows/data-analysis/robustness/results.md", ["analysis.audit"], ["workflows/data-analysis/data-audit.md"], "Test sensitivity and identify confounders."),
      join("analysis.join", ["analysis.primary", "analysis.robustness"]),
      assignment("analysis.synthesis", "data-analyst", "Compare the validated primary and robustness analyses. Report effect sizes, uncertainty, sensitivity, reproducibility instructions, and limitations. Separate observed results from proposed follow-up analyses.", "workflows/data-analysis/report.md", ["analysis.join"], ["workflows/data-analysis/primary/results.md", "workflows/data-analysis/robustness/results.md"]),
    ]),
  },
  {
    id: "hypothesisComparison", version: 1,
    definition: definition("Compare competing hypotheses", "Compare two competing explanations of the research question and propose a discriminating experiment. Specify the hypotheses and available evidence before running.", [
      assignment("hypothesis.first", "literature-researcher", "Collect source-grounded evidence for the first hypothesis. Describe its predictions, assumptions, falsifying observations, and evidence gaps. Use the user-specified hypothesis rather than inventing one.", "workflows/hypothesis-comparison/first-hypothesis.md", [], [], "Develop the strongest case for the first hypothesis."),
      assignment("hypothesis.second", "literature-researcher", "Collect source-grounded evidence for the competing hypothesis. Describe its predictions, assumptions, falsifying observations, and evidence gaps. Preserve disagreements with the first branch. These branches share a workspace and are not a blinded study.", "workflows/hypothesis-comparison/second-hypothesis.md", [], [], "Develop the strongest case for the competing hypothesis."),
      join("hypothesis.join", ["hypothesis.first", "hypothesis.second"]),
      assignment("hypothesis.experiment", "experiment-planner", "Compare both validated hypotheses and propose experiments that distinguish them. Define measurable predictions, baselines, controls, uncertainty, practical constraints, and decision criteria. Clearly label all experiments and outcomes as proposals.", "workflows/hypothesis-comparison/experiment-plan.md", ["hypothesis.join"], ["workflows/hypothesis-comparison/first-hypothesis.md", "workflows/hypothesis-comparison/second-hypothesis.md"]),
    ]),
  },
  {
    id: "materialsResearch", version: 1,
    definition: definition("Evidence-led materials research", "Evaluate materials candidates for the specified target properties and constraints. Set the material system, units, available sources, and approved compute scope before running.", [
      assignment("materials.literature", "literature-researcher", "Collect literature evidence for the requested material system and target properties. Preserve conditions, units, methods, original citations, and uncertainty.", "workflows/materials-research/literature.md"),
      assignment("materials.data", "materials-data", "Inspect available material records and structures relevant to the target. Preserve source identifiers, units, structure paths, and provenance. Use configured sources only; do not assume a database account exists. Write downloaded structures only under workflows/materials-research/source-structures/.", "workflows/materials-research/source-data.md"),
      join("materials.join", ["materials.literature", "materials.data"]),
      assignment("materials.design", "materials-designer", "Use the validated literature and source records to propose bounded candidates with stable IDs, parent structure paths, constraints, and validation evidence. Write candidates only under workflows/materials-research/candidates/ and do not claim predicted properties were measured.", "workflows/materials-research/candidates.md", ["materials.join"], ["workflows/materials-research/literature.md", "workflows/materials-research/source-data.md"]),
      assignment("materials.simulation", "materials-simulation", "Inspect the validated candidate manifest and actual structures. Run only calculations supported by available tools and approved compute. Record methods, convergence, units, job receipts, and completed outputs under workflows/materials-research/calculations/. If prerequisites are missing, report a blocked handoff; never claim submission is completion.", "workflows/materials-research/simulation-evidence.md", ["materials.design"], ["workflows/materials-research/candidates.md"]),
      assignment("materials.recommendation", "materials-recommender", "Compare candidates using the validated literature, source records, candidate manifest, and actual completed calculation evidence. Report constraints, uncertainty, tradeoffs, and reasons for recommendations or rejection. Unavailable results remain unknown.", "workflows/materials-research/recommendation.md", ["materials.simulation"], ["workflows/materials-research/literature.md", "workflows/materials-research/source-data.md", "workflows/materials-research/candidates.md", "workflows/materials-research/simulation-evidence.md"]),
    ]),
  },
];

export function instantiateWorkflowTemplate(template: WorkflowTemplate): WorkflowDefinition {
  return structuredClone(template.definition);
}

/** Expand a reusable workflow into independent, namespaced nodes. */
export function insertWorkflowModule(target: WorkflowDefinition, source: WorkflowDefinition, predecessor: string | null = null): WorkflowDefinition {
  if (target.nodes.length + source.nodes.length > target.limits.maxNodes) throw new Error("The module exceeds this workflow's node limit.");
  if (predecessor && !target.nodes.some((node) => node.id === predecessor)) throw new Error("The module predecessor is unavailable.");
  const base = source.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "workflow";
  let index = 1;
  let namespace = `module-${base}-${index}`;
  while (target.nodes.some((node) => node.id.startsWith(`${namespace}.`))) namespace = `module-${base}-${++index}`;
  const encoder = new TextEncoder();
  const ids = new Map<string, string>(source.nodes.map((node, position) => {
    let localId = node.id;
    if (encoder.encode(localId).length > 70) {
      localId = "";
      for (const character of node.id) {
        if (encoder.encode(localId + character).length > 60) break;
        localId += character;
      }
      localId += `-${position + 1}`;
    }
    return [node.id, `${namespace}.${localId}`];
  }));
  const path = (value: string) => `workflows/modules/${namespace}/${value}`;
  const paths = [...new Set(source.nodes.flatMap((node) => {
    const inputs = "inputs" in node && Array.isArray(node.inputs) ? node.inputs.map((input) => input.path) : [];
    const artifacts = "outputContract" in node && node.outputContract ? node.outputContract.artifacts : [];
    return [...inputs, ...artifacts];
  }))].sort((first, second) => second.length - first.length);
  // A single pass rewrites Unicode directories and prevents rewriting inserted paths again.
  const references = new RegExp([...paths.filter(Boolean).map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "workflows/[^\\s\"'<>(),;!?]+"].join("|"), "g");
  const text = (value: string) => value.replace(references, path);
  const rewriteNode = (node: WorkflowNode): WorkflowNode => {
    const id = ids.get(node.id);
    if (!id) throw new Error("The module contains an invalid node identity.");
    const dependsOn = node.dependsOn.map((dependency) => {
      const mapped = ids.get(dependency);
      if (!mapped) throw new Error("The module contains an unavailable dependency.");
      return mapped;
    });
    if (predecessor && dependsOn.length === 0) dependsOn.push(predecessor);
    const when = node.when ? { ...node.when, sourceNode: ids.get(node.when.sourceNode) ?? node.when.sourceNode } : node.when;
    if (node.kind === "agent") {
      return {
        ...structuredClone(node),
        id,
        dependsOn,
        ...(when !== undefined ? { when } : {}),
        goal: text(node.goal),
        inputs: node.inputs.map((input) => ({ path: path(input.path), description: text(input.description) })),
        outputContract: { ...node.outputContract, artifacts: node.outputContract.artifacts.map(path) },
      };
    }
    const cloned = structuredClone(node);
    return {
      ...cloned,
      id,
      dependsOn,
      ...(when !== undefined ? { when } : {}),
    };
  };
  const nodes = source.nodes.map(rewriteNode);
  return { ...target, title: target.title || source.title, goal: target.goal || source.goal, nodes: [...target.nodes, ...nodes] };
}

export function missingWorkflowExperts(definition: WorkflowDefinition, experts: readonly WorkflowExpert[]): string[] {
  const loaded = new Set(experts.map((expert) => expert.id));
  return [...new Set(definition.nodes.flatMap((node) => node.kind === "agent" && !loaded.has(node.expertId) ? [node.expertId || "?"] : []))];
}
