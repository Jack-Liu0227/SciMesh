import {
  Bot,
  Code2,
  FileText,
  GitBranch,
  GitMerge,
  Globe,
  Repeat,
  ShieldAlert,
  Sparkles,
  Workflow,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
import type { WorkflowNode } from "@ai4s/sdk";
import type { WorkflowPaletteNodeKind } from "./WorkflowCanvas";

export type NodePaletteCategory = "ai" | "compute" | "control" | "human";

export interface NodeVisualSpec {
  category: NodePaletteCategory;
  accentColor: string;
  badgeText: string;
  badgeStyle: { backgroundColor: string; color: string; borderColor: string };
  iconBoxStyle: { backgroundColor: string; color: string };
  cardTintStyle: { borderColor: string };
  icon: ReactNode;
}

function makeVisual(
  category: NodePaletteCategory,
  cssVar: string,
  badgeText: string,
  icon: ReactNode,
): NodeVisualSpec {
  return {
    category,
    accentColor: `var(${cssVar})`,
    badgeText,
    badgeStyle: {
      backgroundColor: `color-mix(in srgb, var(${cssVar}) 13%, transparent)`,
      color: `var(${cssVar})`,
      borderColor: `color-mix(in srgb, var(${cssVar}) 28%, transparent)`,
    },
    iconBoxStyle: {
      backgroundColor: `color-mix(in srgb, var(${cssVar}) 15%, transparent)`,
      color: `var(${cssVar})`,
    },
    cardTintStyle: {
      borderColor: `color-mix(in srgb, var(${cssVar}) 30%, var(--border))`,
    },
    icon,
  };
}

export function getPaletteKindVisual(kind: WorkflowPaletteNodeKind, size = 14): NodeVisualSpec {
  switch (kind) {
    case "agent":
      return makeVisual("ai", "--accent", "Agent", <Bot size={size} aria-hidden={true} />);
    case "llm":
      return makeVisual("ai", "--series-5", "LLM", <Sparkles size={size} aria-hidden={true} />);
    case "code":
      return makeVisual("compute", "--series-2", "Code", <Code2 size={size} aria-hidden={true} />);
    case "tool":
      return makeVisual("compute", "--series-1", "Tool", <Wrench size={size} aria-hidden={true} />);
    case "http":
      return makeVisual("compute", "--link", "HTTP", <Globe size={size} aria-hidden={true} />);
    case "if_else":
      return makeVisual("control", "--warn", "If / Else", <GitBranch size={size} aria-hidden={true} />);
    case "loop":
      return makeVisual("control", "--series-8", "Loop", <Repeat size={size} aria-hidden={true} />);
    case "join":
      return makeVisual("control", "--ok", "Join", <GitMerge size={size} aria-hidden={true} />);
    case "jinja":
      return makeVisual("control", "--muted", "Jinja", <FileText size={size} aria-hidden={true} />);
    case "json_extract":
      return makeVisual("control", "--muted", "JSON", <FileText size={size} aria-hidden={true} />);
    case "human_gate":
      return makeVisual("human", "--error", "Gate", <ShieldAlert size={size} aria-hidden={true} />);
    case "subworkflow":
      return makeVisual("human", "--series-5", "Subflow", <Workflow size={size} aria-hidden={true} />);
  }
}

export function getWorkflowNodeVisual(node: WorkflowNode, size = 14): NodeVisualSpec {
  if (node.kind === "template") {
    return getPaletteKindVisual(node.template, size);
  }
  return getPaletteKindVisual(node.kind, size);
}

export function getHttpMethodStyle(method: string): { backgroundColor: string; color: string } {
  switch (method.toUpperCase()) {
    case "GET":
      return { backgroundColor: "color-mix(in srgb, var(--link) 14%, transparent)", color: "var(--link)" };
    case "POST":
      return { backgroundColor: "color-mix(in srgb, var(--ok) 15%, transparent)", color: "var(--ok)" };
    case "PUT":
    case "PATCH":
      return { backgroundColor: "color-mix(in srgb, var(--warn) 16%, transparent)", color: "var(--warn)" };
    case "DELETE":
      return { backgroundColor: "color-mix(in srgb, var(--error) 15%, transparent)", color: "var(--error)" };
    default:
      return { backgroundColor: "var(--surface-2)", color: "var(--text)" };
  }
}
