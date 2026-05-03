import dagre from '@dagrejs/dagre';
import { MarkerType, type Node, type Edge } from '@xyflow/react';
import type { ParsedGraph, SysMLNode, SysMLEdge } from './sysml-parser';

const EDGE_COLORS: Record<SysMLEdge['edgeKind'], string> = {
  usage: '#94a3b8',
  connection: '#38bdf8',
  satisfy: '#fbbf24',
  verify: '#86efac',
};

function formatEdgeLabel(raw: string, kind: SysMLEdge['edgeKind']): string {
  // Normalize parser-emitted labels into readable «stereotype» form
  if (raw.startsWith('attr:')) return `«attr» ${raw.slice(5)}`;
  if (raw.startsWith('end:'))  return `«end» ${raw.slice(4)}`;
  if (raw === 'satisfy' || raw === 'verify') return `«${raw}»`;
  // part / port / action / state / etc.
  if (kind === 'usage' || kind === 'connection') return `«${raw}»`;
  return raw;
}

export function layoutWithDagre(graph: ParsedGraph): {
  nodes: Node<SysMLNode>[];
  edges: Edge[];
} {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'TB',
    nodesep: 60,
    ranksep: 80,
    marginx: 30,
    marginy: 30,
  });

  for (const node of graph.nodes) {
    const attrRows = node.attributes.length;
    // header ~38px + divider ~5px + row ~22px each + bottom padding ~10px
    const height = 38 + (attrRows > 0 ? 5 + attrRows * 22 + 10 : 0);
    // width based on longest text (header name or longest attribute string)
    const longestAttr = node.attributes.reduce((max, a) => {
      const len = (a.direction ? a.direction.length + 1 : 0) + a.name.length + (a.type ? a.type.length + 3 : 0);
      return Math.max(max, len);
    }, node.name.length + 8);
    const width = Math.max(200, longestAttr * 7.5);
    g.setNode(node.id, { width, height });
  }

  for (const edge of graph.edges) {
    g.setEdge(edge.source, edge.target, {}, edge.id);
  }

  dagre.layout(g);

  const nodes: Node<SysMLNode>[] = graph.nodes.map((node) => {
    const pos = g.node(node.id);
    return {
      id: node.id,
      type: 'sysmlBlock',
      position: {
        x: pos.x - pos.width / 2,
        y: pos.y - pos.height / 2,
      },
      data: node,
    };
  });

  const edges: Edge[] = graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: formatEdgeLabel(edge.label, edge.edgeKind),
    type: 'smoothstep',
    animated: edge.edgeKind === 'satisfy' || edge.edgeKind === 'verify',
    markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[edge.edgeKind] },
    style: { stroke: EDGE_COLORS[edge.edgeKind], strokeWidth: 1.5 },
    labelStyle: { fill: '#e2e8f0', fontSize: 11, fontFamily: 'Menlo, Consolas, monospace' },
    labelBgStyle: { fill: '#1e1e2e', fillOpacity: 0.9 },
    labelBgPadding: [4, 3] as [number, number],
    labelBgBorderRadius: 3,
    data: { edgeKind: edge.edgeKind },
  }));

  return { nodes, edges };
}
