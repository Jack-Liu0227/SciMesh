import { useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Bot, CornerDownRight, GitMerge } from "lucide-react";
import type { WorkflowNode, WorkflowNodeExecution, WorkflowNodeStatus } from "@ai4s/sdk";
import { cn } from "@/lib/cn";
import { layoutDag } from "./dagLayout";
import { getWorkflowNodeVisual } from "./nodeVisuals";

function nodeTone(status: WorkflowNodeStatus | undefined): string {
  if (status === "complete") return "border-ok/45 bg-ok/5 shadow-[0_0_0_1px_color-mix(in_srgb,var(--ok)_20%,transparent)]";
  if (status === "skipped") return "border-border/60 bg-surface-2/60 opacity-60";
  if (status === "failed" || status === "blocked") return "border-error/45 bg-error/5";
  if (status === "awaiting_approval" || status === "recovery_required") return "border-warn/50 bg-warn/5";
  if (status === "running" || status === "preparing" || status === "dispatching") return "border-accent/60 bg-accent/5 ring-2 ring-accent/20";
  return "border-border bg-surface hover:border-muted/60";
}

export function describeWorkflowNodeTitle(node: WorkflowNode, joinLabel: string, selectExpertLabel: string): string {
  switch (node.kind) {
    case "agent": return node.expertId || selectExpertLabel;
    case "llm": return "LLM";
    case "code": return `Code (${node.language})`;
    case "tool": return `${node.serverId}/${node.toolName || "tool"}`;
    case "http": return `${node.method} HTTP`;
    case "if_else": return `If / Else (${node.branches.length})`;
    case "loop": return `Loop (${node.mode})`;
    case "human_gate": return "Human gate";
    case "subworkflow": return `Subworkflow: ${node.workflowId || "…"}`;
    case "template": return node.template === "join" ? joinLabel : `Template (${node.template})`;
  }
}

export function describeWorkflowNodeSummary(node: WorkflowNode, joinHint: string): string {
  switch (node.kind) {
    case "agent": return node.goal;
    case "llm": return node.userPrompt;
    case "code": return node.scriptPath ?? node.script ?? node.language;
    case "tool": return `${node.serverId}/${node.toolName}`;
    case "http": return `${node.method} ${node.url}`;
    case "if_else": return node.branches.map((b) => b.label).join(" / ") || node.defaultBranchId;
    case "loop": return node.itemsExpr ?? node.conditionExpr ?? `max ${node.maxIterations}`;
    case "human_gate": return node.prompt;
    case "subworkflow": return `${node.scope}:${node.workflowId}`;
    case "template": return node.template === "join" ? joinHint : node.source ?? node.template;
  }
}

export function DagThumbnail({ nodes }: { nodes: readonly WorkflowNode[] }) {
  const { positions, edges, ranks } = useMemo(() => layoutDag(nodes), [nodes]);
  const height = Math.max(110, ranks * 132);
  return (
    <svg viewBox={`0 0 1000 ${height}`} aria-hidden={true} className="h-[72px] w-full text-accent" preserveAspectRatio="xMidYMid meet">
      {edges.map(({ from, to }) => <path key={`${from.node.id}:${to.node.id}`} d={`M ${from.x} ${from.y + 72} C ${from.x} ${from.y + 112} ${to.x} ${to.y - 28} ${to.x} ${to.y}`} fill="none" stroke="currentColor" strokeWidth="7" opacity="0.3" />)}
      {positions.map(({ node, x, y }) => (node.kind === "template" && node.template === "join") || node.kind === "if_else"
        ? <path key={node.id} d={`M ${x} ${y} l 60 36 -60 36 -60 -36 Z`} fill="var(--surface-2)" stroke="currentColor" strokeWidth="6" />
        : <g key={node.id}><rect x={x - 130} y={y} width="260" height="72" rx="14" fill="var(--surface)" stroke="currentColor" strokeWidth="6" /><path d={`M ${x - 82} ${y + 28} h 135 M ${x - 82} ${y + 46} h 90`} stroke="currentColor" strokeWidth="8" opacity="0.32" /></g>)}
    </svg>
  );
}

export function DagPreview({ nodes, executions = [], title, selectedNode, onSelectNode, compact = false }: {
  nodes: readonly WorkflowNode[];
  executions?: readonly WorkflowNodeExecution[];
  title: string;
  selectedNode?: string | null;
  onSelectNode?: (nodeId: string) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation("pages");
  const identifier = useId();
  const graph = useMemo(() => layoutDag(nodes), [nodes]);
  const statuses = new Map(executions.map((execution) => [execution.node.id, execution.status]));
  const height = Math.max(120, graph.ranks * 132);
  const maximumPeers = Math.max(1, ...graph.positions.map((position) => position.peers));
  const description = nodes.map((node) => `${node.id}: ${node.dependsOn.join(", ") || t("workflows.dag.root")}`).join("; ");
  return (
    <figure aria-label={title} className="min-w-0 overflow-hidden rounded-card border border-border bg-surface">
      <figcaption className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <CornerDownRight size={14} className="text-accent" aria-hidden={true} />
        <span className="min-w-0 flex-1 text-xs font-medium text-text">{title}</span>
        <span className="text-[10px] text-muted">{t("workflows.dag.nodeCount", { count: nodes.length })}</span>
      </figcaption>
      {nodes.length === 0 ? <p className="px-4 py-8 text-center text-xs text-muted">{t("workflows.dag.empty")}</p> : (
        <div className={cn("overflow-auto", compact && "max-h-[340px]")}>
          <div className="relative" style={{ height, minWidth: maximumPeers * 128, backgroundImage: "radial-gradient(var(--border) 0.7px, transparent 0.7px)", backgroundSize: "16px 16px" }}>
            <svg role="img" aria-labelledby={`${identifier}-title ${identifier}-description`} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full text-muted">
              <title id={`${identifier}-title`}>{title}</title>
              <desc id={`${identifier}-description`}>{description}</desc>
              <defs><marker id={`${identifier}-arrow`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" /></marker></defs>
              {graph.edges.map(({ from, to }) => <path key={`${from.node.id}:${to.node.id}`} data-dependency={`${from.node.id}:${to.node.id}`} d={`M ${from.x} ${from.y + 96} C ${from.x} ${from.y + 116} ${to.x} ${to.y - 22} ${to.x} ${to.y - 5}`} fill="none" stroke="currentColor" strokeWidth="1.3" vectorEffect="non-scaling-stroke" markerEnd={`url(#${identifier}-arrow)`} opacity="0.6" />)}
            </svg>
            <ol className="m-0 list-none p-0">
              {graph.positions.map(({ node, x, y, peers }) => {
                const status = statuses.get(node.id);
                const label = t(`workflows.steps.${node.id}`, { defaultValue: node.id });
                const titleText = describeWorkflowNodeTitle(node, t("workflows.dag.join"), t("workflows.selectExpert"));
                const summaryText = describeWorkflowNodeSummary(node, t("workflows.joinHint"));
                const visual = getWorkflowNodeVisual(node, 11);
                const content = <>
                  <span className="flex items-center gap-1.5 text-[10px] text-muted">
                    <span style={visual.iconBoxStyle} className="flex h-4 w-4 shrink-0 items-center justify-center rounded">{visual.icon}</span>
                    <span className="truncate font-medium text-text/85">{titleText}</span>
                  </span>
                  <span className="mt-1 block line-clamp-2 text-xs font-medium leading-4 text-text">{label}</span>
                  {status && <span className="mt-1 block truncate text-[10px] text-muted">{t(`workflows.status.${status}`, { defaultValue: status })}</span>}
                  {!status && <span className="mt-1 block truncate font-mono text-[9px] text-muted">{node.id}</span>}
                </>;
                return <li key={node.id} className="absolute h-24 -translate-x-1/2" style={{ top: y, left: `${x / 10}%`, width: `calc(${100 / peers}% - 20px)`, maxWidth: 260 }}>
                  {onSelectNode ? <button type="button" className={cn("h-full w-full overflow-hidden rounded-xl border px-3 py-2 text-left shadow-xs transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", nodeTone(status), selectedNode === node.id && "ring-2 ring-accent/30")} onClick={() => onSelectNode(node.id)} aria-label={t("workflows.dag.selectNode", { node: label })} title={summaryText}>{content}</button>
                    : <div className={cn("h-full overflow-hidden rounded-xl border px-3 py-2 text-left shadow-xs", nodeTone(status))} title={summaryText}>{content}</div>}
                </li>;
              })}
            </ol>
          </div>
        </div>
      )}
      {graph.invalid && <p role="alert" className="border-t border-warn/30 px-4 py-2 text-xs text-warn">{t("workflows.dag.invalid")}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[10px] text-muted"><span className="inline-flex items-center gap-1.5"><Bot size={11} aria-hidden={true} />{t("workflows.dag.expert")}</span><span className="inline-flex items-center gap-1.5"><GitMerge size={11} aria-hidden={true} />{t("workflows.dag.join")}</span><span>{t("workflows.dag.direction")}</span></div>
    </figure>
  );
}
