export type SMDElementKind =
  | 'part'
  | 'interface'
  | 'requirement'
  | 'system';

export interface SMDAttribute {
  name: string;
  type: string;
  defaultValue?: string;
  direction?: 'in' | 'out' | 'inout';
}

export interface SMDPort {
  name: string;
  interfaceName: string;
  direction: 'provides' | 'requires';
}

export interface SMDConnection {
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
}

export interface SMDElement {
  kind: SMDElementKind;
  name: string;
  attributes: SMDAttribute[];
  ports: SMDPort[];
  connections: SMDConnection[];   // system only
  doc?: string;
}

export interface SMDModel {
  elements: SMDElement[];
  simFile?: string;
}

// ── Graph types (shared with existing React Flow pipeline) ──────────────────
import type { ParsedGraph, SysMLNode, SysMLEdge, ElementKind } from './sysml-parser';

const KIND_MAP: Record<SMDElementKind, ElementKind> = {
  part:        'part_def',
  interface:   'interface_def',
  requirement: 'requirement_def',
  system:      'package',
};

const COLOR_MAP: Record<SMDElementKind, string> = {
  part:        '#1d4ed8',
  interface:   '#0e7490',
  requirement: '#92400e',
  system:      '#374151',
};

// ── Parser ──────────────────────────────────────────────────────────────────

export function parseSMD(src: string): SMDModel {
  const elements: SMDElement[] = [];
  let current: SMDElement | null = null;
  let simFile: string | undefined;

  for (const rawLine of src.split('\n')) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('//')) continue;

    const simFileLine = trimmed.match(/^sim\.file:\s*(.+)$/);
    if (simFileLine && !current) { simFile = simFileLine[1].trim(); continue; }

    const heading = trimmed.match(/^#\s+(part|interface|requirement|system)\s+(\S+.*)$/);
    if (heading) {
      if (current) elements.push(current);
      current = {
        kind: heading[1] as SMDElementKind,
        name: heading[2].trim(),
        attributes: [], ports: [], connections: [],
      };
      continue;
    }

    if (!current) continue;

    // ── System connections: Part.port -> Part.port ─────────────────────────
    const conn = trimmed.match(/^(\w+)\.(\w+)\s*->\s*(\w+)\.(\w+)$/);
    if (conn) {
      current.connections.push({ from: conn[1], fromPort: conn[2], to: conn[3], toPort: conn[4] });
      continue;
    }

    // ── provides/requires ──────────────────────────────────────────────────
    const port = trimmed.match(/^(provides|requires):\s*(\w+)(?:\s+as\s+(\w+))?$/);
    if (port) {
      const iface = port[2];
      const name  = port[3] ?? (iface.charAt(0).toLowerCase() + iface.slice(1));
      current.ports.push({ direction: port[1] as 'provides' | 'requires', interfaceName: iface, name });
      continue;
    }

    // ── doc ───────────────────────────────────────────────────────────────
    const doc = trimmed.match(/^doc:\s*(.+)$/);
    if (doc) { current.doc = doc[1]; continue; }

    // ── subject (requirement) ──────────────────────────────────────────────
    const subject = trimmed.match(/^subject:\s*(\w+)$/);
    if (subject) { current.attributes.push({ name: 'subject', type: subject[1] }); continue; }

    // ── directional attribute ──────────────────────────────────────────────
    const dirAttr = trimmed.match(/^(in|out|inout)\s+(\w+):\s*(\w+)(?:\s*=\s*(.+))?$/);
    if (dirAttr) {
      current.attributes.push({
        name: dirAttr[2], type: dirAttr[3],
        direction: dirAttr[1] as 'in' | 'out' | 'inout',
        defaultValue: dirAttr[4]?.trim(),
      });
      continue;
    }

    // ── plain attribute ────────────────────────────────────────────────────
    const attr = trimmed.match(/^(\w+):\s*(\w+)(?:\s*=\s*(.+))?$/);
    if (attr) {
      current.attributes.push({ name: attr[1], type: attr[2], defaultValue: attr[3]?.trim() });
      continue;
    }
  }

  if (current) elements.push(current);
  return { elements, simFile };
}

// ── Model → ParsedGraph adapter ─────────────────────────────────────────────

export function smdToGraph(model: SMDModel): ParsedGraph {
  // Only render part and interface nodes — requirements and system are data-only
  const visibleKinds: SMDElementKind[] = ['part', 'interface'];

  const nodes: SysMLNode[] = model.elements
    .filter(elem => visibleKinds.includes(elem.kind))
    .map(elem => ({
      id: elem.name,
      kind: KIND_MAP[elem.kind],
      name: elem.name,
      parentId: null,
      color: COLOR_MAP[elem.kind],
      attributes: [
        ...elem.attributes.map(a => ({
          name: a.name,
          type: a.type,
          direction: a.direction,
          defaultValue: a.defaultValue,
        })),
        ...elem.ports.map(p => ({
          name: p.name,
          type: p.interfaceName,
          direction: p.direction === 'provides' ? 'out' : 'in',
        })),
      ],
    }));

  const byName = new Map(nodes.map(n => [n.name, n.id]));
  const edges: SysMLEdge[] = [];
  let edgeCount = 0;

  const add = (src: string, tgt: string, label: string, kind: SysMLEdge['edgeKind']) => {
    const srcId = byName.get(src);
    const tgtId = byName.get(tgt);
    if (srcId && tgtId && srcId !== tgtId) {
      edges.push({ id: `e${edgeCount++}`, source: srcId, target: tgtId, label, edgeKind: kind });
    }
  };

  for (const elem of model.elements) {
    if (!visibleKinds.includes(elem.kind)) continue;
    for (const port of elem.ports) {
      const label = port.direction === 'provides' ? `«out» ${port.name}` : `«in» ${port.name}`;
      add(elem.name, port.interfaceName, label, 'usage');
    }
  }

  for (const elem of model.elements) {
    if (elem.kind === 'system') {
      for (const c of elem.connections) {
        add(c.from, c.to, `${c.fromPort} → ${c.toPort}`, 'connection');
      }
    }
  }

  return { nodes, edges };
}
