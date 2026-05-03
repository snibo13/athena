import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import type { SysMLNode } from '../lib/sysml-parser';
import { KIND_LABELS } from '../lib/sysml-parser';

export function SysMLBlockNode({ data, selected }: NodeProps) {
  const node = data as unknown as SysMLNode;
  const { kind, name, attributes = [], color = '#374151' } = node;

  return (
    <div
      className={`sysml-block${selected ? ' sysml-block--selected' : ''}`}
      style={{ '--node-color': color } as React.CSSProperties}
    >
      <Handle type="target" position={Position.Top} />

      <div className="sysml-block-header">
        <span className="sysml-block-kind">«{KIND_LABELS[kind]}»</span>
        <span className="sysml-block-name">{name}</span>
      </div>

      {attributes.length > 0 && (
        <div className="sysml-block-attrs">
          {attributes.map((attr, i) => (
            <div key={i} className="sysml-block-attr">
              {attr.direction && (
                <span className="attr-dir">{attr.direction} </span>
              )}
              <span className="attr-name">{attr.name}</span>
              {attr.type && (
                <span className="attr-type"> : {attr.type}</span>
              )}
              {attr.defaultValue && (
                <span className="attr-default"> = {attr.defaultValue}</span>
              )}
            </div>
          ))}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
