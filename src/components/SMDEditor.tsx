import { useRef, useState, useCallback, forwardRef, useImperativeHandle } from "react";
import MonacoEditor, { OnMount } from "@monaco-editor/react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import type { editor as EditorNS } from "monaco-editor";
import type { Monaco } from "@monaco-editor/react";
import { registerSMDLanguage } from "../lib/smd-language";

const SAMPLE = `// EV Powertrain — System Markdown demo
// Simulation: implement parts in a sibling Rhai file (sim.file below).

sim.file: ./EVPowertrain.sim.rs

# interface PowerPort
in voltage: Real
in current: Real

# interface ControlPort
in throttle: Real

# interface DrivePort
out torque: Real
out rpm: Real

# part Battery
voltage: Real = 400
capacity: Real = 100
stateOfCharge: Real = 1.0
provides: PowerPort

# part CPU
clockSpeed: Real = 1000
provides: ControlPort

# part MotorController
maxCurrent: Real = 200
efficiency: Real = 0.95
requires: PowerPort
requires: ControlPort as controlIn
provides: DrivePort

# part Motor
peakTorque: Real = 250
efficiency: Real = 0.92
requires: DrivePort

# requirement BatteryLife
doc: Battery must retain > 20% charge after sustained operation
subject: Battery

# requirement TorqueOutput
doc: Motor controller must produce meaningful torque at full throttle
subject: MotorController

# system EVPowertrain
Battery.powerPort -> MotorController.powerPort
CPU.controlPort -> MotorController.controlIn
MotorController.drivePort -> Motor.drivePort
`;

export interface SMDEditorHandle {
  insertLine(line: string, sectionKind: string, sectionName: string): void;
}

interface SMDEditorProps {
  onContentChange?: (content: string) => void;
  onFilePathChange?: (path: string | null) => void;
  initialContent?: string;
  initialFilePath?: string | null;
}

export const SMDEditor = forwardRef<SMDEditorHandle, SMDEditorProps>(
  function SMDEditor({ onContentChange, onFilePathChange, initialContent, initialFilePath }, ref) {
    const [content, setContent] = useState(initialContent ?? SAMPLE);
    const [filePath, setFilePath] = useState<string | null>(initialFilePath ?? null);
    const [isDirty, setIsDirty] = useState(false);
    const editorRef = useRef<EditorNS.IStandaloneCodeEditor | null>(null);
    const monacoRef = useRef<Monaco | null>(null);
    const handleSaveRef = useRef<() => Promise<void>>(async () => {});

    useImperativeHandle(ref, () => ({
      insertLine(line: string, sectionKind: string, sectionName: string) {
        const ed = editorRef.current;
        if (!ed) return;
        const mdl = ed.getModel();
        if (!mdl) return;

        const text = mdl.getValue();
        const lines = text.split('\n');

        // Find section heading (case-sensitive exact match)
        const re = new RegExp(`^#\\s+${sectionKind}\\s+${sectionName}(\\s|$)`);
        let secStart = -1;
        for (let i = 0; i < lines.length; i++) {
          if (re.test(lines[i].trim())) { secStart = i; break; }
        }

        if (secStart === -1) {
          if (sectionKind === 'system') {
            // Append a new system block at end of file
            const lastLine = lines.length;
            const lastCol = lines[lastLine - 1].length + 1;
            ed.executeEdits('edge-connect', [{
              range: { startLineNumber: lastLine, startColumn: lastCol, endLineNumber: lastLine, endColumn: lastCol },
              text: `\n\n# system System\n${line}\n`,
            }]);
          }
          return;
        }

        // Find end of section (next heading or EOF)
        let secEnd = lines.length;
        for (let i = secStart + 1; i < lines.length; i++) {
          if (/^#\s+/.test(lines[i].trim())) { secEnd = i; break; }
        }

        // Skip trailing blank lines
        let insertAt = secEnd;
        while (insertAt > secStart + 1 && lines[insertAt - 1].trim() === '') {
          insertAt--;
        }

        // De-duplicate: skip if line already exists in section
        for (let i = secStart + 1; i < secEnd; i++) {
          if (lines[i].trim() === line.trim()) return;
        }

        if (insertAt < lines.length) {
          ed.executeEdits('edge-connect', [{
            range: { startLineNumber: insertAt + 1, startColumn: 1, endLineNumber: insertAt + 1, endColumn: 1 },
            text: `${line}\n`,
          }]);
        } else {
          ed.executeEdits('edge-connect', [{
            range: { startLineNumber: lines.length, startColumn: lines[lines.length - 1].length + 1, endLineNumber: lines.length, endColumn: lines[lines.length - 1].length + 1 },
            text: `\n${line}`,
          }]);
        }
      },
    }));

    const handleSaveAs = useCallback(async () => {
      const path = await save({
        filters: [{ name: "System Markdown", extensions: ["smd"] }],
        defaultPath: "model.smd",
      });
      if (!path) return;
      await invoke('write_file', { path, content });
      setFilePath(path);
      setIsDirty(false);
      onFilePathChange?.(path);
    }, [content, onFilePathChange]);

    const handleSave = useCallback(async () => {
      if (filePath) {
        await invoke('write_file', { path: filePath, content });
        setIsDirty(false);
      } else {
        await handleSaveAs();
      }
    }, [filePath, content, handleSaveAs]);

    handleSaveRef.current = handleSave;

    const handleMount: OnMount = (ed, monaco) => {
      editorRef.current = ed;
      monacoRef.current = monaco;
      registerSMDLanguage(monaco);
      ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
        void handleSaveRef.current();
      });
      const initial = ed.getValue();
      onContentChange?.(initial);
      if (initialFilePath !== undefined) onFilePathChange?.(initialFilePath ?? null);
    };

    const handleChange = useCallback(
      (value: string | undefined) => {
        if (value === undefined) return;
        setContent(value);
        setIsDirty(true);
        onContentChange?.(value);
      },
      [onContentChange]
    );

    const handleOpen = async () => {
      const result = await open({
        filters: [{ name: "System Markdown", extensions: ["smd"] }],
        multiple: false,
      });
      if (!result || Array.isArray(result)) return;
      const text = await readTextFile(result);
      setContent(text);
      setFilePath(result);
      setIsDirty(false);
      onContentChange?.(text);
      onFilePathChange?.(result);
    };

    const fileName = filePath
      ? (filePath.split("/").pop() ?? filePath)
      : "untitled.smd";

    return (
      <div className="editor-shell">
        <div className="editor-toolbar">
          <span className="editor-title">
            {fileName}
            {isDirty ? " •" : ""}
          </span>
          <div className="toolbar-actions">
            <button onClick={() => void handleOpen()}>Open</button>
            <button onClick={() => void handleSave()}>Save</button>
            <button onClick={() => void handleSaveAs()}>Save As</button>
          </div>
        </div>
        <MonacoEditor
          height="calc(100% - 38px)"
          language="smd"
          value={content}
          onChange={handleChange}
          onMount={handleMount}
          theme="vs-dark"
          options={{
            fontSize: 14,
            minimap: { enabled: false },
            wordWrap: "on",
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 2,
            renderWhitespace: "boundary",
          }}
        />
      </div>
    );
  }
);
