import type { SMDModel } from './smd-parser';

/** Rhai simulation scaffold derived from parsed SMD parts and requirements. */
export function generateRhaiSkeleton(model: SMDModel, fileName: string): string {
  const lines: string[] = [
    `// ${fileName} — Rhai simulation (Rust-like syntax, runs natively)`,
    '// Signatures:',
    '//   fn {PartName}Step(state, dt)           → new state map',
    '//   fn {PartName}Step(state, ports, t, dt) → new state map (with port values)',
    '//   fn {ReqName}Check(state)               → bool',
    '//   fn {PartName}Init()                    → initial state map (optional)',
    '',
  ];

  for (const elem of model.elements) {
    if (elem.kind === 'part') {
      const numericFields = elem.attributes
        .filter(a => a.type === 'Real' || a.type === 'Integer')
        .map(a => a.name);
      const hasPorts = elem.ports.length > 0;

      lines.push(`fn ${elem.name}Step(state, ${hasPorts ? 'ports, t, ' : ''}dt) {`);
      lines.push(`    // Modify state fields to implement ${elem.name} dynamics, then return state.`);
      if (numericFields.length > 0) {
        for (const f of numericFields) {
          lines.push(`    // state.${f} += ... * dt;`);
        }
      }
      lines.push('    state');
      lines.push('}');
      lines.push('');
    } else if (elem.kind === 'requirement') {
      const subjectAttr = elem.attributes.find(a => a.name === 'subject');
      lines.push(`fn ${elem.name}Check(state) {`);
      if (subjectAttr) {
        lines.push(`    // Check ${subjectAttr.type} state. Return true when satisfied.`);
      } else {
        lines.push('    // Return true when requirement is satisfied.');
      }
      lines.push('    true');
      lines.push('}');
      lines.push('');
    }
  }

  return lines.join('\n');
}
