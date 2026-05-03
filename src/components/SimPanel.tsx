import { useState, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { SMDModel } from "../lib/smd-parser";
import {
  createInitialState,
  type SimState,
  type RequirementResult,
  type PartState,
} from "../lib/smd-simulator";

interface SimCall {
  fn_name: string;
  state: Record<string, unknown>;
  ports: Record<string, unknown>;
  t: number;
  dt: number;
}

interface SimCallResult {
  fn_name: string;
  value: unknown;
  error: string | null;
}

interface SimPanelProps {
  model: SMDModel | null;
  simScriptContent?: string | null;
  simFilePath?: string | null;
}

const DT = 0.1;
const RUN_INTERVAL_MS = 100;

interface BuildStatus {
  ok: boolean;
  msg: string;
}

export function SimPanel({ model, simScriptContent, simFilePath }: SimPanelProps) {
  const [simState, setSimState] = useState<SimState | null>(null);
  const [requirements, setRequirements] = useState<RequirementResult[]>([]);
  const [running, setRunning] = useState(false);
  const [buildStatus, setBuildStatus] = useState<BuildStatus | null>(null);
  const [building, setBuilding] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stateRef = useRef<SimState | null>(null);
  const modelRef = useRef<SMDModel | null>(null);
  const simScriptRef = useRef<string | null>(null);
  const isSteppingRef = useRef(false);

  stateRef.current = simState;
  modelRef.current = model;
  simScriptRef.current = simScriptContent ?? null;

  const stopRunning = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setRunning(false);
  }, []);

  const doRhaiStep = useCallback(async () => {
    const s = stateRef.current;
    const m = modelRef.current;
    const script = simScriptRef.current;
    if (!s || !m || !script) return;

    const calls: SimCall[] = [];
    for (const elem of m.elements) {
      if (elem.kind === 'part') {
        calls.push({
          fn_name: `${elem.name}Step`,
          state: s.parts[elem.name] ?? {},
          ports: s.ports[elem.name] ?? {},
          t: s.time,
          dt: DT,
        });
      } else if (elem.kind === 'requirement') {
        const subjectAttr = elem.attributes.find(a => a.name === 'subject');
        const subjectState = subjectAttr ? (s.parts[subjectAttr.type] ?? {}) : {};
        calls.push({
          fn_name: `${elem.name}Check`,
          state: subjectState as Record<string, unknown>,
          ports: {},
          t: s.time,
          dt: DT,
        });
      }
    }

    let results: SimCallResult[];
    try {
      results = await invoke<SimCallResult[]>('run_rhai_sim', { script, calls });
    } catch (e) {
      stateRef.current = { ...s, log: [...s.log, `invoke error: ${String(e)}`] };
      setSimState(stateRef.current);
      return;
    }

    const nextParts = { ...s.parts };
    const reqResults: RequirementResult[] = [];
    const stepErrors: string[] = [];

    for (const r of results) {
      if (r.fn_name.endsWith('Step')) {
        if (r.error) {
          stepErrors.push(`${r.fn_name}: ${r.error}`);
        } else if (r.value && typeof r.value === 'object') {
          const partName = r.fn_name.slice(0, -4);
          nextParts[partName] = r.value as PartState;
        }
      } else if (r.fn_name.endsWith('Check')) {
        const reqName = r.fn_name.slice(0, -5);
        reqResults.push({
          name: reqName,
          pass: r.value === true ? true : r.value === false ? false : null,
          message: r.error ?? undefined,
        });
      }
    }

    for (const elem of m.elements) {
      if (elem.kind === 'requirement' && !reqResults.find(r => r.name === elem.name)) {
        const matched = results.find(r => r.fn_name === `${elem.name}Check`);
        if (!matched) reqResults.push({ name: elem.name, pass: null, message: 'Function not found in script' });
      }
    }

    const newLog = stepErrors.length > 0
      ? [...s.log, ...stepErrors.filter(e => !s.log.includes(e))]
      : s.log;

    const next: SimState = {
      time: +(s.time + DT).toFixed(6),
      step: s.step + 1,
      parts: nextParts,
      ports: s.ports,
      log: newLog,
    };

    stateRef.current = next;
    setSimState(next);
    setRequirements(reqResults);
  }, []);

  const canSim = !!simScriptContent;
  const simFilePathRef = useRef<string | null>(null);
  simFilePathRef.current = simFilePath ?? null;

  const fetchLatestScript = useCallback(async (): Promise<string | null> => {
    const path = simFilePathRef.current;
    if (!path) return simScriptRef.current;
    try {
      const fresh = await invoke<string>('read_file', { path });
      simScriptRef.current = fresh;
      return fresh;
    } catch {
      return simScriptRef.current;
    }
  }, []);

  const handleBuild = useCallback(async () => {
    if (!simFilePath && !simScriptContent) return;
    setBuilding(true);
    setBuildStatus(null);
    try {
      const script = await fetchLatestScript() ?? simScriptContent ?? '';
      const msg = await invoke<string>('check_rhai_script', { script });
      setBuildStatus({ ok: true, msg });
    } catch (e) {
      setBuildStatus({ ok: false, msg: String(e) });
    } finally {
      setBuilding(false);
    }
  }, [simFilePath, simScriptContent, fetchLatestScript]);

  const handleReset = useCallback(async () => {
    stopRunning();
    if (!model) return;
    await fetchLatestScript();
    const s = createInitialState(model);
    stateRef.current = s;
    setSimState(s);
    setRequirements([]);
  }, [model, stopRunning, fetchLatestScript]);

  const handleStep = useCallback(() => {
    if (!canSim) return;
    void doRhaiStep();
  }, [canSim, doRhaiStep]);

  const handleRun = useCallback(async () => {
    if (running) { stopRunning(); return; }
    if (!canSim) return;
    await fetchLatestScript();
    if (!stateRef.current && model) {
      const s = createInitialState(model);
      stateRef.current = s;
      setSimState(s);
    }
    setRunning(true);

    intervalRef.current = setInterval(() => {
      if (isSteppingRef.current) return;
      isSteppingRef.current = true;
      doRhaiStep().finally(() => { isSteppingRef.current = false; });
    }, RUN_INTERVAL_MS);
  }, [running, model, stopRunning, canSim, doRhaiStep, fetchLatestScript]);

  const parts = model?.elements.filter(e => e.kind === 'part') ?? [];

  return (
    <div className="sim-panel">
      <div className="sim-toolbar">
        <span className="sim-title">
          Simulation{simState ? ` — t = ${simState.time.toFixed(2)}s  step ${simState.step}` : ''}
          {simFilePath && (
            <span className="sim-file-badge" title={simFilePath}>
              {' '}· {simFilePath.split('/').pop()}
            </span>
          )}
        </span>
        <div className="toolbar-actions">
          {canSim && (
            <button
              onClick={() => void handleBuild()}
              disabled={building}
              className="sim-btn-build"
            >
              {building ? 'Building…' : 'Build'}
            </button>
          )}
          <button onClick={() => void handleReset()} disabled={!model}>Reset</button>
          <button onClick={handleStep} disabled={!simState || running || !canSim}>Step</button>
          <button
            onClick={() => void handleRun()}
            disabled={!model || !canSim}
            className={running ? 'sim-btn-active' : ''}
          >
            {running ? 'Pause' : 'Run'}
          </button>
        </div>
      </div>

      {buildStatus && (
        <div className={`sim-build-status ${buildStatus.ok ? 'sim-build-status--ok' : 'sim-build-status--err'}`}>
          <span className="sim-build-icon">{buildStatus.ok ? '✓' : '✗'}</span>
          <span className="sim-build-msg">{buildStatus.msg}</span>
          <button className="sim-build-dismiss" onClick={() => setBuildStatus(null)}>✕</button>
        </div>
      )}

      {!model && (
        <div className="sim-empty">Load a .smd model to start simulation</div>
      )}

      {model && !canSim && (
        <div className="sim-empty">
          Link a Rhai simulation script with <code style={{ color: '#93c5fd' }}>sim.file: ./YourModel.sim.rs</code> in the Code pane (same folder as the .smd).
        </div>
      )}

      {model && canSim && !simState && (
        <div className="sim-empty">Press Reset to initialize, then Step or Run</div>
      )}

      {simState && canSim && (
        <div className="sim-body">
          {requirements.length > 0 && (
            <div className="sim-section">
              <div className="sim-section-title">Requirements</div>
              <div className="sim-req-list">
                {requirements.map(r => (
                  <div
                    key={r.name}
                    className={`sim-req ${r.pass === true ? 'sim-req--pass' : r.pass === false ? 'sim-req--fail' : 'sim-req--unknown'}`}
                  >
                    <span className="sim-req-badge">
                      {r.pass === true ? '✓' : r.pass === false ? '✗' : '?'}
                    </span>
                    <span className="sim-req-name">{r.name}</span>
                    {r.message && <span className="sim-req-msg">{r.message}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {parts.map(part => {
            const state = simState.parts[part.name];
            if (!state) return null;
            const entries = Object.entries(state);
            if (entries.length === 0) return null;
            return (
              <div key={part.name} className="sim-section">
                <div className="sim-section-title">{part.name}</div>
                <table className="sim-table">
                  <tbody>
                    {entries.map(([k, v]) => (
                      <tr key={k}>
                        <td className="sim-attr-name">{k}</td>
                        <td className="sim-attr-value">
                          {typeof v === 'number' ? v.toFixed(4) : String(v)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}

          {simState.log.length > 1 && (
            <div className="sim-section">
              <div className="sim-section-title">Log</div>
              <div className="sim-log">
                {simState.log.slice(-5).map((l, i) => (
                  <div key={i} className="sim-log-line">{l}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
