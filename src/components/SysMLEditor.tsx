import { useRef, useState, useCallback } from "react";
import MonacoEditor, { OnMount } from "@monaco-editor/react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { editor as EditorNS } from "monaco-editor";
import type { Monaco } from "@monaco-editor/react";
import { registerSysMLLanguage } from "../lib/sysml-language";

const SAMPLE = `// Hardware Stack reference model — SysML v2 Crash Course
// Ref: CPU → MotorController → Motor; Battery → MotorController
package HardwareStack {

    // ── Part Definitions ─────────────────────────────────────────

    part def Battery {
        attribute voltage : Real;
        attribute capacity : Real;
        port powerOut : PowerPort;
    }

    part def CPU {
        attribute clockSpeed : Real;
        port signalOut : ControlSignalPort;
    }

    part def MotorController {
        attribute maxCurrent : Real;
        port powerIn : ~PowerPort;
        port signalIn : ~ControlSignalPort;
        port driveOut : DrivePort;
    }

    part def Motor {
        attribute peakTorque : Real;
        attribute efficiency : Real;
        port driveIn : ~DrivePort;
    }

    // ── System Composition ───────────────────────────────────────

    part def EV_System {
        part myBattery : Battery;
        part myCPU : CPU;
        part myController : MotorController;
        part myMotor : Motor;

        connect myBattery.powerOut to myController.powerIn;
        connect myCPU.signalOut to myController.signalIn;
        connect myController.driveOut to myMotor.driveIn;
    }

    // ── Requirements ─────────────────────────────────────────────

    requirement def RangeRequirement {
        doc /* The vehicle must travel 300km on a single charge. */
        attribute targetRange : Real = 300;
    }

    // ── State Machine ────────────────────────────────────────────

    state def MotorState {
        state Idle;
        state Running;
        state Fault;
    }

    // ── Behavior ─────────────────────────────────────────────────

    action def CalculateTorque {
        in attribute speed : Real;
        in attribute voltage : Real;
        out attribute torque : Real;
    }
}
`;

function validateSysML(
  value: string,
  severity: Monaco["MarkerSeverity"]
): EditorNS.IMarkerData[] {
  const markers: EditorNS.IMarkerData[] = [];
  const lines = value.split("\n");
  let inBlockComment = false;
  let inString = false;
  let braceDepth = 0;
  let firstOpenLine = 1;
  let firstOpenCol = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let j = 0;
    while (j < line.length) {
      if (inBlockComment) {
        if (line[j] === "*" && line[j + 1] === "/") {
          inBlockComment = false;
          j += 2;
        } else {
          j++;
        }
      } else if (inString) {
        if (line[j] === "\\") {
          j += 2;
        } else if (line[j] === '"') {
          inString = false;
          j++;
        } else {
          j++;
        }
      } else {
        if (line[j] === "/" && line[j + 1] === "/") {
          break;
        } else if (line[j] === "/" && line[j + 1] === "*") {
          inBlockComment = true;
          j += 2;
        } else if (line[j] === '"') {
          inString = true;
          j++;
        } else if (line[j] === "{") {
          if (braceDepth === 0) {
            firstOpenLine = i + 1;
            firstOpenCol = j + 1;
          }
          braceDepth++;
          j++;
        } else if (line[j] === "}") {
          braceDepth--;
          if (braceDepth < 0) {
            markers.push({
              severity: severity.Error,
              startLineNumber: i + 1,
              startColumn: j + 1,
              endLineNumber: i + 1,
              endColumn: j + 2,
              message: "Unexpected '}' — no matching '{'",
            });
            braceDepth = 0;
          }
          j++;
        } else {
          j++;
        }
      }
    }

    if (inString) {
      markers.push({
        severity: severity.Error,
        startLineNumber: i + 1,
        startColumn: 1,
        endLineNumber: i + 1,
        endColumn: line.length + 1,
        message: "Unterminated string literal",
      });
      inString = false;
    }
  }

  if (inBlockComment) {
    markers.push({
      severity: severity.Error,
      startLineNumber: lines.length,
      startColumn: 1,
      endLineNumber: lines.length,
      endColumn: 1,
      message: "Unterminated block comment",
    });
  }

  if (braceDepth > 0) {
    markers.push({
      severity: severity.Error,
      startLineNumber: firstOpenLine,
      startColumn: firstOpenCol,
      endLineNumber: firstOpenLine,
      endColumn: firstOpenCol + 1,
      message: `${braceDepth} unclosed block${braceDepth > 1 ? "s" : ""} — missing '}'`,
    });
  }

  return markers;
}

interface SysMLEditorProps {
  onContentChange?: (content: string) => void;
}

export function SysMLEditor({ onContentChange }: SysMLEditorProps) {
  const [content, setContent] = useState(SAMPLE);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const editorRef = useRef<EditorNS.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const handleSaveRef = useRef<() => Promise<void>>(async () => {});

  const runValidation = useCallback((value: string) => {
    const ed = editorRef.current;
    const monaco = monacoRef.current;
    if (!ed || !monaco) return;
    const model = ed.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(
      model,
      "sysml",
      validateSysML(value, monaco.MarkerSeverity)
    );
  }, []);

  const handleSaveAs = useCallback(async () => {
    const path = await save({
      filters: [{ name: "SysML v2", extensions: ["sysml"] }],
      defaultPath: "model.sysml",
    });
    if (!path) return;
    await writeTextFile(path, content);
    setFilePath(path);
    setIsDirty(false);
  }, [content]);

  const handleSave = useCallback(async () => {
    if (filePath) {
      await writeTextFile(filePath, content);
      setIsDirty(false);
    } else {
      await handleSaveAs();
    }
  }, [filePath, content, handleSaveAs]);

  // Keep ref current so the keyboard shortcut (registered once) always calls
  // the latest version of handleSave with up-to-date closure state.
  handleSaveRef.current = handleSave;

  const handleMount: OnMount = (ed, monaco) => {
    editorRef.current = ed;
    monacoRef.current = monaco;
    registerSysMLLanguage(monaco);
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void handleSaveRef.current();
    });
    const initial = ed.getValue();
    runValidation(initial);
    onContentChange?.(initial);
  };

  const handleChange = useCallback(
    (value: string | undefined) => {
      if (value === undefined) return;
      setContent(value);
      setIsDirty(true);
      runValidation(value);
      onContentChange?.(value);
    },
    [runValidation, onContentChange]
  );

  const handleOpen = async () => {
    const result = await open({
      filters: [{ name: "SysML v2", extensions: ["sysml", "sysl"] }],
      multiple: false,
    });
    if (!result || Array.isArray(result)) return;
    const text = await readTextFile(result);
    setContent(text);
    setFilePath(result);
    setIsDirty(false);
    runValidation(text);
    onContentChange?.(text);
  };

  const fileName = filePath
    ? (filePath.split("/").pop() ?? filePath)
    : "untitled.sysml";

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
        language="sysml"
        value={content}
        onChange={handleChange}
        onMount={handleMount}
        theme="vs-dark"
        options={{
          fontSize: 14,
          minimap: { enabled: true },
          wordWrap: "on",
          lineNumbers: "on",
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 4,
          renderWhitespace: "boundary",
        }}
      />
    </div>
  );
}
