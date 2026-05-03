import type { SMDModel } from './smd-parser';

export interface PartState {
  [attr: string]: number | string | boolean;
}

export interface SimState {
  time: number;
  step: number;
  parts: Record<string, PartState>;
  ports: Record<string, PartState>;
  log: string[];
}

export interface RequirementResult {
  name: string;
  pass: boolean | null;
  message?: string;
}

/** Initial simulation state from declared part attributes only (simulation logic lives in Rhai `.sim.rs`). */
export function createInitialState(model: SMDModel): SimState {
  const parts: Record<string, PartState> = {};
  const ports: Record<string, PartState> = {};

  for (const elem of model.elements) {
    if (elem.kind !== 'part') continue;

    const initState: PartState = {};

    for (const attr of elem.attributes) {
      if (attr.defaultValue !== undefined) {
        const n = Number(attr.defaultValue);
        initState[attr.name] = isNaN(n) ? attr.defaultValue : n;
      } else if (attr.type === 'Real' || attr.type === 'Integer') {
        initState[attr.name] = 0;
      } else if (attr.type === 'Boolean') {
        initState[attr.name] = false;
      } else {
        initState[attr.name] = '';
      }
    }

    parts[elem.name] = initState;
    ports[elem.name] = {};
  }

  return { time: 0, step: 0, parts, ports, log: ['Simulation initialized.'] };
}
