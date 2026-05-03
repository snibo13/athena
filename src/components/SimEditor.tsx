import { useRef, useState, useCallback, useEffect } from "react";
import MonacoEditor, { OnMount } from "@monaco-editor/react";
import { invoke } from "@tauri-apps/api/core";
import type { editor as EditorNS } from "monaco-editor";
import type { Monaco } from "@monaco-editor/react";
import type { SMDModel } from "../lib/smd-parser";
import { generateRhaiSkeleton } from "../lib/sim-rhai-skeleton";

interface SimEditorProps {
  filePath: string | null;
  model: SMDModel | null;
  onContentChange?: (content: string, isRhai: boolean) => void;
}

export function SimEditor({ filePath, model, onContentChange }: SimEditorProps) {
  const [content, setContent] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [exists, setExists] = useState(true);
  const editorRef = useRef<EditorNS.IStandaloneCodeEditor | null>(null);
  const saveRef = useRef<() => Promise<void>>(async () => {});

  // Load or auto-create skeleton when filePath changes
  useEffect(() => {
    if (!filePath) { setContent(''); return; }

    const rhai = filePath.endsWith('.rs');
    invoke<string>('read_file', { path: filePath })
      .then(text => {
        setContent(text);
        setExists(true);
        setIsDirty(false);
        onContentChange?.(text, rhai);
      })
      .catch(() => {
        setExists(false);
        if (model) {
          const skel = generateRhaiSkeleton(model, filePath.split('/').pop() ?? 'sim.rs');
          setContent(skel);
          // Auto-write skeleton to disk
          invoke('write_file', { path: filePath, content: skel }).then(() => {
            setExists(true);
            setIsDirty(false);
            onContentChange?.(skel, rhai);
          }).catch(() => {
            onContentChange?.(skel, rhai);
          });
        }
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  const handleSave = useCallback(async () => {
    if (!filePath || !content) return;
    await invoke('write_file', { path: filePath, content });
    setIsDirty(false);
    setExists(true);
  }, [filePath, content]);

  saveRef.current = handleSave;

  const handleMount: OnMount = (ed: EditorNS.IStandaloneCodeEditor, monaco: Monaco) => {
    editorRef.current = ed;
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void saveRef.current();
    });
  };

  const handleChange = useCallback((value: string | undefined) => {
    if (value === undefined) return;
    setContent(value);
    setIsDirty(true);
    onContentChange?.(value, filePath?.endsWith('.rs') ?? false);
  }, [onContentChange, filePath]);

  if (!filePath) {
    return (
      <div className="sim-editor-empty">
        <div className="sim-editor-hint">
          <p>No sim file linked.</p>
          <p>Add to your <code>.smd</code> file:</p>
          <code className="sim-editor-hint-code">sim.file: ./model.sim.rs</code>
          <p className="sim-editor-hint-sub">
            Skeleton will be generated automatically.
          </p>
        </div>
      </div>
    );
  }

  const fileName = filePath.split('/').pop() ?? filePath;

  return (
    <div className="editor-shell">
      <div className="editor-toolbar">
        <span className="editor-title">
          {fileName}{isDirty ? ' •' : ''}
          {!exists && <span className="editor-title-new"> (new)</span>}
        </span>
        <div className="toolbar-actions">
          <button onClick={() => void handleSave()}>Save</button>
        </div>
      </div>
      <MonacoEditor
        height="calc(100% - 38px)"
        language="rust"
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
          tabSize: 4,
        }}
      />
    </div>
  );
}
