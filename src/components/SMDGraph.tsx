import { useMemo, useEffect, useCallback, useState, useRef } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
  addEdge,
  type NodeTypes,
  type Node,
  type Edge,
  type Connection,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { parseSMD, smdToGraph } from '../lib/smd-parser';
import { layoutWithDagre } from '../lib/graph-layout';
import { SysMLBlockNode } from './SysMLBlockNode';
import type { SysMLEdge } from '../lib/sysml-parser';

const NODE_TYPES: NodeTypes = { sysmlBlock: SysMLBlockNode };

type EdgeKind = SysMLEdge['edgeKind'];

const EDGE_TOGGLES: { kind: EdgeKind; label: string }[] = [
  { kind: 'usage',      label: 'Ports / Uses' },
  { kind: 'connection', label: 'Connections'  },
  { kind: 'satisfy',    label: 'Requirements' },
];

interface Props {
  content: string;
  onEdgeAdded?: (srcId: string, tgtId: string) => void;
  isActive?: boolean;
}

export function SMDGraph({ content, onEdgeAdded, isActive }: Props) {
  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
  const [visibleKinds, setVisibleKinds] = useState<Set<EdgeKind>>(
    new Set(['usage', 'connection', 'satisfy'])
  );

  const layout = useMemo(() => {
    if (!content.trim()) return { nodes: [] as Node[], edges: [] as Edge[] };
    try {
      const model = parseSMD(content);
      const graph = smdToGraph(model);
      if (graph.nodes.length === 0) return { nodes: [] as Node[], edges: [] as Edge[] };
      const result = layoutWithDagre(graph);
      return { nodes: result.nodes as Node[], edges: result.edges as Edge[] };
    } catch {
      return { nodes: [] as Node[], edges: [] as Edge[] };
    }
  }, [content]);

  const [nodes, setNodes, onNodesChange] = useNodesState(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layout.edges);

  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setNodes, setEdges]);

  useEffect(() => {
    if (isActive && rfInstanceRef.current) {
      setTimeout(() => rfInstanceRef.current?.fitView({ padding: 0.15 }), 50);
    }
  }, [isActive]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((eds) => addEdge(connection, eds));
      if (connection.source && connection.target) {
        onEdgeAdded?.(connection.source, connection.target);
      }
    },
    [setEdges, onEdgeAdded]
  );

  const toggleKind = useCallback((kind: EdgeKind) => {
    setVisibleKinds(prev => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind); else next.add(kind);
      return next;
    });
  }, []);

  const visibleEdges = useMemo(() =>
    edges.filter(e => {
      const kind = (e.data as { edgeKind?: EdgeKind } | undefined)?.edgeKind ?? 'usage';
      return visibleKinds.has(kind);
    }),
    [edges, visibleKinds]
  );

  if (nodes.length === 0) {
    return (
      <div className="graph-shell">
        <div className="graph-empty">
          <span>No model loaded</span>
          <code>Open or type a .smd file</code>
        </div>
      </div>
    );
  }

  return (
    <div className="graph-shell">
      <div className="graph-toolbar">
        <span className="graph-toolbar-label">Show:</span>
        {EDGE_TOGGLES.map(({ kind, label }) => (
          <button
            key={kind}
            className={`edge-toggle${visibleKinds.has(kind) ? ' edge-toggle--on' : ''}`}
            onClick={() => toggleKind(kind)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="graph-canvas">
        <ReactFlow
          nodes={nodes}
          edges={visibleEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={NODE_TYPES}
          onInit={(instance) => { rfInstanceRef.current = instance; }}
          colorMode="dark"
          minZoom={0.2}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} color="#2a2a3a" gap={18} />
          <Controls />
          <MiniMap
            nodeColor={(n) => (n.data as { color?: string }).color ?? '#374151'}
            maskColor="rgba(10,10,20,0.7)"
          />
        </ReactFlow>
      </div>
    </div>
  );
}
