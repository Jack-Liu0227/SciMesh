import type { WorkflowNode } from "@ai4s/sdk";

export interface DagPosition { node: WorkflowNode; rank: number; column: number; peers: number; x: number; y: number }
export interface DagLayout { positions: DagPosition[]; edges: { from: DagPosition; to: DagPosition }[]; ranks: number; invalid: boolean }

/** Layer a bounded graph without recursing, including malformed drafts. */
export function layoutDag(nodes: readonly WorkflowNode[]): DagLayout {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const depths = new Map<string, number>();
  let invalid = byId.size !== nodes.length;
  for (const node of nodes) if (node.dependsOn.some((id) => !byId.has(id))) invalid = true;
  for (let pass = 0; pass < nodes.length; pass += 1) {
    const before = depths.size;
    for (const node of nodes) {
      if (depths.has(node.id)) continue;
      if (node.dependsOn.every((id) => depths.has(id))) {
        depths.set(node.id, node.dependsOn.length === 0 ? 0 : Math.max(...node.dependsOn.map((id) => depths.get(id) ?? 0)) + 1);
      }
    }
    if (depths.size === before) break;
  }
  const unresolvedRank = depths.size > 0 ? Math.max(...depths.values()) + 1 : 0;
  for (const node of nodes) if (!depths.has(node.id)) { depths.set(node.id, unresolvedRank); invalid = true; }
  const rows = new Map<number, WorkflowNode[]>();
  for (const node of nodes) {
    const rank = depths.get(node.id) ?? 0;
    rows.set(rank, [...(rows.get(rank) ?? []), node]);
  }
  const positions = [...rows.entries()].flatMap(([rank, row]) => row.map((node, column) => ({ node, rank, column, peers: row.length, x: ((column + 0.5) / row.length) * 1000, y: rank * 132 + 16 })));
  const positionsById = new Map(positions.map((position) => [position.node.id, position]));
  const edges = positions.flatMap((to) => to.node.dependsOn.flatMap((id) => {
    const from = positionsById.get(id);
    return from ? [{ from, to }] : [];
  }));
  return { positions, edges, ranks: rows.size, invalid };
}
