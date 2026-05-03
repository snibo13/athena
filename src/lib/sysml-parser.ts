export type ElementKind =
  | 'package'
  | 'part_def'
  | 'port_def'
  | 'action_def'
  | 'state_def'
  | 'requirement_def'
  | 'connection_def'
  | 'interface_def'
  | 'allocation_def'
  | 'item_def'
  | 'enum_def';

export interface Attribute {
  name: string;
  type: string;
  direction?: string;
  defaultValue?: string;
}

export interface SysMLNode extends Record<string, unknown> {
  id: string;
  kind: ElementKind;
  name: string;
  parentId: string | null;
  attributes: Attribute[];
  color?: string;
}

export interface SysMLEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  edgeKind: 'usage' | 'connection' | 'satisfy' | 'verify';
}

export interface ParsedGraph {
  nodes: SysMLNode[];
  edges: SysMLEdge[];
}

const KIND_COLORS: Record<ElementKind, string> = {
  package:          '#374151',
  part_def:         '#1d4ed8',
  port_def:         '#065f46',
  action_def:       '#c2410c',
  state_def:        '#6d28d9',
  requirement_def:  '#92400e',
  connection_def:   '#0f766e',
  interface_def:    '#0e7490',
  allocation_def:   '#1e40af',
  item_def:         '#1e3a8a',
  enum_def:         '#4c1d95',
};

export const KIND_LABELS: Record<ElementKind, string> = {
  package:          'pkg',
  part_def:         'part',
  port_def:         'port',
  action_def:       'action',
  state_def:        'state',
  requirement_def:  'req',
  connection_def:   'conn',
  interface_def:    'iface',
  allocation_def:   'alloc',
  item_def:         'item',
  enum_def:         'enum',
};

// Primitive SysML types — don't create edges to these
const PRIMITIVES = new Set([
  'Real', 'Integer', 'String', 'Boolean', 'Date', 'DateTime',
  'Duration', 'NumericalValue', 'ScalarValues', 'MeasurementReference',
]);

const BLOCK_INTRO = new Set([
  'package', 'part', 'port', 'action', 'state', 'requirement',
  'connection', 'allocation', 'item', 'enum', 'interface',
]);

const SKIP_TO_SEMI = new Set([
  'import', 'filter', 'bind', 'redefines', 'subsets', 'about', 'language',
  'expose', 'exhibit', 'perform', 'assert', 'succession',
  'then', 'first', 'refine', 'impose', 'allocate',
]);

const MODIFIERS = new Set([
  'abstract', 'readonly', 'derived', 'private', 'public', 'protected',
  'individual', 'variation', 'variant', 'snapshot', 'timeslice',
]);

// Include '.' for part.port notation, '=' for default values, ':>>' for redefines
function tokenize(src: string): string[] {
  const clean = src
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');
  return clean.match(/::>|==>|:>>|:>|~>|[a-zA-Z_][\w]*|\d+(?:\.\d+)?|[{}:;~,.=]/g) ?? [];
}

interface PendingConnect {
  srcTypeName: string;
  tgtTypeName: string;
  label: string;
}

export function parseSysML(src: string): ParsedGraph {
  const tokens = tokenize(src);
  const nodes: SysMLNode[] = [];
  const edgeSet = new Map<string, SysMLEdge>();
  const pendingConnects: PendingConnect[] = [];
  let edgeCount = 0;

  let pos = 0;
  const peek  = (off = 0): string | undefined => tokens[pos + off];
  const consume = (): string => tokens[pos++] ?? '';
  const skip = (t: string) => { if (peek() === t) consume(); };
  const skipToSemi = () => {
    while (peek() && peek() !== ';' && peek() !== '}') consume();
    skip(';');
  };
  const skipBlock = () => {
    if (peek() !== '{') return;
    consume();
    let depth = 1;
    while (depth > 0 && pos < tokens.length) {
      const t = consume();
      if (t === '{') depth++;
      else if (t === '}') depth--;
    }
  };
  const isIdent = (t: string | undefined) => !!t && /^[a-zA-Z_]/.test(t);

  // null entry = top level (no parent)
  const stack: (SysMLNode | null)[] = [null];

  function addEdge(
    sourceId: string,
    targetName: string,
    label: string,
    kind: SysMLEdge['edgeKind']
  ) {
    const key = `${sourceId}→${targetName}:${kind}:${label}`;
    if (!edgeSet.has(key)) {
      edgeSet.set(key, {
        id: `e${edgeCount++}`,
        source: sourceId,
        target: targetName, // resolved after full parse
        label,
        edgeKind: kind,
      });
    }
  }

  while (pos < tokens.length) {
    const tok = peek();
    if (!tok) break;

    if (tok === '}') { consume(); if (stack.length > 1) stack.pop(); continue; }
    if (tok === ';' || tok === ',' || tok === '~' || tok === '.') { consume(); continue; }

    // ── direction + attribute ────────────────────────────────────
    if ((tok === 'in' || tok === 'out' || tok === 'inout') && peek(1) === 'attribute') {
      const dir = consume();
      consume(); // 'attribute'
      const name = isIdent(peek()) ? consume() : null;
      let type = ''; let defaultValue: string | undefined;
      if (peek() === ':') {
        consume();
        if (peek() === '~') consume();
        type = isIdent(peek()) ? consume() : '';
      }
      if (peek() === '=') {
        consume();
        const val: string[] = [];
        while (peek() && peek() !== ';' && peek() !== '}') val.push(consume());
        defaultValue = val.join(' ');
      }
      const parent = stack[stack.length - 1];
      if (parent && name) parent.attributes.push({ name, type, direction: dir, defaultValue });
      skipToSemi();
      continue;
    }

    // ── attribute / ref / value ──────────────────────────────────
    if (tok === 'attribute' || tok === 'ref' || tok === 'value') {
      consume();
      const name = isIdent(peek()) ? consume() : null;
      let type = ''; let defaultValue: string | undefined;
      if (peek() === ':') {
        consume();
        if (peek() === '~') consume();
        type = isIdent(peek()) ? consume() : '';
      }
      if (peek() === '=') {
        consume();
        const val: string[] = [];
        while (peek() && peek() !== ';' && peek() !== '{' && peek() !== '}') val.push(consume());
        defaultValue = val.join(' ');
      }
      const parent = stack[stack.length - 1];
      if (parent && name) {
        parent.attributes.push({ name, type, defaultValue });
        if (type && !PRIMITIVES.has(type)) addEdge(parent.id, type, `attr:${name}`, 'usage');
      }
      if (peek() === '{') skipBlock(); else skip(';');
      continue;
    }

    // ── connect <src>[.port] to <tgt>[.port] ────────────────────
    if (tok === 'connect') {
      consume();
      const srcPart = isIdent(peek()) ? consume() : null;
      let srcPort: string | null = null;
      if (peek() === '.') { consume(); srcPort = isIdent(peek()) ? consume() : null; }
      if (peek() === 'to') consume();
      const tgtPart = isIdent(peek()) ? consume() : null;
      let tgtPort: string | null = null;
      if (peek() === '.') { consume(); tgtPort = isIdent(peek()) ? consume() : null; }
      // Skip any trailing bind expression
      while (peek() && peek() !== ';' && peek() !== '}') consume();
      skip(';');

      const parent = stack[stack.length - 1];
      if (parent && srcPart && tgtPart) {
        const srcAttr = parent.attributes.find(a => a.name === srcPart);
        const tgtAttr = parent.attributes.find(a => a.name === tgtPart);
        if (srcAttr?.type && tgtAttr?.type) {
          const label = srcPort && tgtPort ? `${srcPort} → ${tgtPort}` : 'connect';
          pendingConnects.push({ srcTypeName: srcAttr.type, tgtTypeName: tgtAttr.type, label });
        }
      }
      continue;
    }

    // ── doc ─────────────────────────────────────────────────────
    if (tok === 'doc') { consume(); skipToSemi(); continue; }

    // ── satisfy / verify ────────────────────────────────────────
    if (tok === 'satisfy' || tok === 'verify') {
      const rel = consume() as 'satisfy' | 'verify';
      const target = isIdent(peek()) ? consume() : null;
      const parent = stack[stack.length - 1];
      if (parent && target) addEdge(parent.id, target, rel, rel);
      skipToSemi();
      continue;
    }

    // ── transition / state usage / entry / exit ─────────────────
    if (tok === 'transition') { consume(); skipToSemi(); continue; }
    if (tok === 'state' && peek(1) !== 'def') {
      consume();
      if (isIdent(peek())) consume();
      if (peek() === '{') skipBlock(); else skip(';');
      continue;
    }

    // ── end (connection def endpoints) ──────────────────────────
    if (tok === 'end') {
      consume();
      const name = isIdent(peek()) ? consume() : null;
      let type = '';
      if (peek() === ':') {
        consume();
        if (peek() === '~') consume();
        type = isIdent(peek()) ? consume() : '';
      }
      const parent = stack[stack.length - 1];
      if (parent && name) {
        parent.attributes.push({ name, type });
        if (type && !PRIMITIVES.has(type)) addEdge(parent.id, type, `end:${name}`, 'connection');
      }
      while (peek() && peek() !== ';' && peek() !== '}') consume();
      skip(';');
      continue;
    }

    // ── keywords to skip wholesale ───────────────────────────────
    if (SKIP_TO_SEMI.has(tok)) { consume(); skipToSemi(); continue; }

    // ── block-intro keywords ─────────────────────────────────────
    if (BLOCK_INTRO.has(tok)) {
      const kw = consume();

      const isDef = peek() === 'def';
      if (isDef) consume();

      while (peek() && MODIFIERS.has(peek()!)) consume();

      const name = isIdent(peek()) ? consume() : null;
      if (!name) { skipToSemi(); continue; }

      // Skip supertype specialization (':>' Type or ':' '>' Type)
      if (peek() === ':') {
        consume();
        if (peek() === '>') consume();
        while (isIdent(peek()) && peek() !== '{') consume();
      }

      const parentNode = stack[stack.length - 1];
      const parentId = parentNode?.id ?? null;
      const id = parentId ? `${parentId}__${name}` : name;

      if (isDef || kw === 'package') {
        let kind: ElementKind = 'package';
        if      (kw === 'part')        kind = 'part_def';
        else if (kw === 'port')        kind = 'port_def';
        else if (kw === 'action')      kind = 'action_def';
        else if (kw === 'state')       kind = 'state_def';
        else if (kw === 'requirement') kind = 'requirement_def';
        else if (kw === 'connection')  kind = 'connection_def';
        else if (kw === 'interface')   kind = 'interface_def';
        else if (kw === 'allocation')  kind = 'allocation_def';
        else if (kw === 'item')        kind = 'item_def';
        else if (kw === 'enum')        kind = 'enum_def';

        const node: SysMLNode = {
          id, kind, name, parentId,
          attributes: [],
          color: KIND_COLORS[kind],
        };
        nodes.push(node);

        if (peek() === '{') { consume(); stack.push(node); }
        else skip(';');
      } else {
        // Usage (e.g. `part engine : Engine;`)
        let type = '';
        if (peek() === ':') {
          consume();
          if (peek() === '>') consume();
          if (peek() === '~') consume();
          type = isIdent(peek()) ? consume() : '';
        }
        if (parentNode && type && !PRIMITIVES.has(type)) {
          parentNode.attributes.push({ name, type, direction: kw });
          addEdge(parentNode.id, type, kw, 'usage');
        }
        if (peek() === '{') skipBlock(); else skip(';');
      }
      continue;
    }

    consume(); // unknown — skip
  }

  // ── Resolve edges ────────────────────────────────────────────
  const byName = new Map(nodes.map(n => [n.name, n.id]));

  const edges: SysMLEdge[] = [];

  for (const e of edgeSet.values()) {
    const targetId = byName.get(e.target);
    if (targetId && targetId !== e.source) {
      edges.push({ ...e, target: targetId });
    }
  }

  for (const pc of pendingConnects) {
    const srcId = byName.get(pc.srcTypeName);
    const tgtId = byName.get(pc.tgtTypeName);
    if (srcId && tgtId && srcId !== tgtId) {
      edges.push({
        id: `ec${edgeCount++}`,
        source: srcId,
        target: tgtId,
        label: pc.label,
        edgeKind: 'connection',
      });
    }
  }

  return { nodes, edges };
}
