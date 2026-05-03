import { useMemo, useEffect, useCallback } from 'react';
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
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { parseSysML } from '../lib/sysml-parser';
import { layoutWithDagre } from '../lib/graph-layout';
import { SysMLBlockNode } from './SysMLBlockNode';

const NODE_TYPES: NodeTypes = { sysmlBlock: SysMLBlockNode };

interface Props {
  content: string;
}

export function SysMLGraph({ content }: Props) {
  const layout = useMemo(() => {
    const parsed = parseSysML(content);
    if (parsed.nodes.length === 0) return { nodes: [] as Node[], edges: [] as Edge[] };
    const result = layoutWithDagre(parsed);
    return { nodes: result.nodes as Node[], edges: result.edges as Edge[] };
  }, [content]);

  const [nodes, setNodes, onNodesChange] = useNodesState(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layout.edges);

  // Sync state whenever the parsed layout changes (editor edits)
  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setNodes, setEdges]);

  const onConnect = useCallback(
    (connection: Connection) => setEdges((eds) => addEdge(connection, eds)),
    [setEdges]
  );

  if (nodes.length === 0) {
    return (
      <div className="graph-empty">
        <p>No SysML definitions found.</p>
        <p>
          Define a <code>package</code>, <code>part def</code>, or other
          element in the editor.
        </p>
      </div>
    );
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      nodeTypes={NODE_TYPES}
      fitView
      fitViewOptions={{ padding: 0.15 }}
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
  );
}
