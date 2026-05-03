import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow, WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { open } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { SMDEditor, type SMDEditorHandle } from "./components/SMDEditor";
import { SimEditor } from "./components/SimEditor";
import { SMDGraph } from "./components/SMDGraph";
import { SimPanel } from "./components/SimPanel";
import { HomeScreen } from "./components/HomeScreen";
import { parseSMD } from "./lib/smd-parser";
import type { SMDModel } from "./lib/smd-parser";
import { addRecentFile } from "./lib/recent-files";
import "./App.css";

const windowLabel = getCurrentWebviewWindow().label;

// ── Pop-out renders (single component, no tabs) ──────────────────────────────

function GraphPopout() {
  const [content, setSmdContent] = useState("");
  useEffect(() => {
    // Request current state from main window
    void emit("athena:ping", null);
    const unsub = listen<string>("athena:smd", e => setSmdContent(e.payload));
    return () => { void unsub.then(fn => fn()); };
  }, []);
  return <div style={{ width: "100vw", height: "100vh" }}><SMDGraph content={content} /></div>;
}

function SimPopout() {
  const [content, setSmdContent] = useState("");
  const [simScriptContent, setSimScriptContent] = useState<string | null>(null);
  const [simFilePath, setSimFilePath] = useState<string | null>(null);

  const model = useMemo(() => {
    if (!content.trim()) return null;
    try { return parseSMD(content); } catch { return null; }
  }, [content]);

  useEffect(() => {
    void emit("athena:ping", null);
    const unsubSmd = listen<string>("athena:smd", e => setSmdContent(e.payload));
    const unsubSim = listen<{ content: string; path: string | null; isRhai: boolean }>(
      "athena:sim-file", e => {
        setSimFilePath(e.payload.path);
        setSimScriptContent(e.payload.isRhai ? e.payload.content : null);
      });
    return () => {
      void unsubSmd.then(fn => fn());
      void unsubSim.then(fn => fn());
    };
  }, []);

  return (
    <div style={{ width: "100vw", height: "100vh" }}>
      <SimPanel
        model={model}
        simScriptContent={simScriptContent}
        simFilePath={simFilePath}
      />
    </div>
  );
}

// ── Main window ──────────────────────────────────────────────────────────────

type Tab = "code" | "graph" | "sim";

function MainApp() {
  const [screen, setScreen] = useState<"home" | "editor">("home");
  const [editorKey, setEditorKey] = useState(0);
  const [initialEditorContent, setInitialEditorContent] = useState<string | undefined>(undefined);
  const [initialEditorFilePath, setInitialEditorFilePath] = useState<string | null>(null);
  const [activeTab, setActiveTabState] = useState<Tab>("code");
  const [smdContent, setSmdContent] = useState("");
  const [smdFilePath, setSmdFilePath] = useState<string | null>(null);
  const [simScriptContent, setSimScriptContent] = useState<string | null>(null);
  const [simFilePath, setSimFilePath] = useState<string | null>(null);
  const [poppedOut, setPoppedOut] = useState<Set<Tab>>(new Set());
  const editorRef = useRef<SMDEditorHandle>(null);

  const handleHomeOpen = useCallback((path: string, content: string) => {
    setInitialEditorContent(content);
    setInitialEditorFilePath(path);
    setEditorKey(k => k + 1);
    setScreen("editor");
  }, []);

  const handleOpenFile = useCallback(async () => {
    const result = await open({
      filters: [{ name: "System Markdown", extensions: ["smd"] }],
      multiple: false,
    });
    if (!result || Array.isArray(result)) return;
    try {
      const content = await readTextFile(result);
      addRecentFile(result);
      handleHomeOpen(result, content);
    } catch { /* file unreadable — ignore */ }
  }, [handleHomeOpen]);

  const handleFilePathChange = useCallback((path: string | null) => {
    setSmdFilePath(path);
    if (path) addRecentFile(path);
  }, []);

  const model: SMDModel | null = useMemo(() => {
    if (!smdContent.trim()) return null;
    try { return parseSMD(smdContent); } catch { return null; }
  }, [smdContent]);

  // Derive sim file path from model
  const derivedSimFilePath = useMemo(() => {
    if (!model?.simFile || !smdFilePath) return null;
    const dir = smdFilePath.split("/").slice(0, -1).join("/");
    return model.simFile.startsWith("/")
      ? model.simFile
      : `${dir}/${model.simFile.replace(/^\.\//, "")}`;
  }, [model?.simFile, smdFilePath]);

  useEffect(() => { setSimFilePath(derivedSimFilePath); }, [derivedSimFilePath]);

  // Native menu events
  useEffect(() => {
    const unsubNew  = listen("menu:new",  () => setScreen("home"));
    const unsubOpen = listen("menu:open", () => void handleOpenFile());
    return () => {
      void unsubNew.then(fn => fn());
      void unsubOpen.then(fn => fn());
    };
  }, [handleOpenFile]);

  // Broadcast SMD content to pop-out windows
  useEffect(() => {
    void emit("athena:smd", smdContent);
  }, [smdContent]);

  // Respond to ping requests from pop-out windows
  useEffect(() => {
    const unsub = listen("athena:ping", () => {
      void emit("athena:smd", smdContent);
      if (simFilePath) {
        void emit("athena:sim-file", {
          content: simScriptContent ?? "",
          path: simFilePath,
          isRhai: simFilePath.endsWith(".rs"),
        });
      }
    });
    return () => { void unsub.then(fn => fn()); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smdContent, simFilePath, simScriptContent]);

  // Broadcast sim file to pop-out windows when it changes
  useEffect(() => {
    if (simFilePath) {
      void emit("athena:sim-file", {
        content: simScriptContent ?? "",
        path: simFilePath,
        isRhai: simFilePath.endsWith(".rs"),
      });
    }
  }, [simFilePath, simScriptContent]);

  const handleSimFileContent = useCallback((content: string, isRhai: boolean) => {
    setSimScriptContent(isRhai ? content : null);
  }, []);

  const setActiveTab = useCallback((tab: Tab) => {
    setActiveTabState(tab);
    setTimeout(() => window.dispatchEvent(new Event("resize")), 30);
  }, []);

  const popOut = useCallback((tab: "graph" | "sim") => {
    const label = `${tab}-window`;
    const titles: Record<string, string> = { graph: "Athena — Graph", sim: "Athena — Simulation" };
    void WebviewWindow.getByLabel(label).then(existing => {
      if (existing) { void existing.setFocus(); return; }
      const w = new WebviewWindow(label, {
        url: "index.html",
        title: titles[tab],
        width: 1100,
        height: 740,
        decorations: true,
      });
      void w.once("tauri://created", () => {
        setPoppedOut(prev => new Set([...prev, tab]));
        setTimeout(() => {
          void emit("athena:smd", smdContent);
          if (simFilePath) {
            void emit("athena:sim-file", {
              content: simScriptContent ?? "",
              path: simFilePath,
              isRhai: simFilePath.endsWith(".rs"),
            });
          }
        }, 500);
      });
      void w.once("tauri://destroyed", () => {
        setPoppedOut(prev => { const next = new Set(prev); next.delete(tab); return next; });
      });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smdContent, simFilePath, simScriptContent]);

  const handleEdgeAdded = useCallback((srcId: string, tgtId: string) => {
    if (!model || !editorRef.current) return;
    const src = model.elements.find(e => e.name === srcId);
    const tgt = model.elements.find(e => e.name === tgtId);
    if (!src || !tgt) return;
    const { insertLine } = editorRef.current;

    if (src.kind === "part" && tgt.kind === "interface") {
      insertLine(`provides: ${tgt.name}`, "part", src.name);
    } else if (src.kind === "interface" && tgt.kind === "part") {
      insertLine(`requires: ${src.name}`, "part", tgt.name);
    } else if (src.kind === "part" && tgt.kind === "part") {
      const sp = src.ports.find(p => p.direction === "provides");
      const tp = tgt.ports.find(p => p.direction === "requires");
      const spn = sp?.name ?? `${src.name.charAt(0).toLowerCase()}${src.name.slice(1)}Out`;
      const tpn = tp?.name ?? `${tgt.name.charAt(0).toLowerCase()}${tgt.name.slice(1)}In`;
      const sys = model.elements.find(e => e.kind === "system");
      insertLine(`${src.name}.${spn} -> ${tgt.name}.${tpn}`, "system", sys?.name ?? "System");
    }
  }, [model]);

  const tabs: { id: Tab; label: string; canPopOut: boolean }[] = [
    { id: "code",  label: "Code",       canPopOut: false },
    { id: "graph", label: "Graph",      canPopOut: true  },
    { id: "sim",   label: "Simulation", canPopOut: true  },
  ];

  if (screen === "home") {
    return <HomeScreen onOpen={handleHomeOpen} />;
  }

  return (
    <div className="app-root">
      <div className="tab-bar">
        <button className="tab-home-btn" title="Home" onClick={() => setScreen("home")}>⌂</button>
        {tabs.map(t => (
          <div key={t.id} className={`tab-item${activeTab === t.id ? " tab-item--active" : ""}${poppedOut.has(t.id as "graph" | "sim") ? " tab-item--popped" : ""}`}>
            <button className="tab-btn" onClick={() => setActiveTab(t.id)}>
              {t.label}
              {poppedOut.has(t.id as "graph" | "sim") && <span className="tab-popped-indicator"> ↗</span>}
            </button>
            {t.canPopOut && !poppedOut.has(t.id as "graph" | "sim") && (
              <button
                className="tab-popout-btn"
                title={`Open ${t.label} in new window`}
                onClick={() => popOut(t.id as "graph" | "sim")}
              >↗</button>
            )}
          </div>
        ))}
      </div>

      <div className="tab-content">
        {/* Code tab — always mounted, CSS hidden */}
        <div className={`tab-pane${activeTab === "code" ? " tab-pane--active" : ""}`}>
          <div className="code-split">
            <div className="code-editor-pane">
              <SMDEditor
                key={editorKey}
                ref={editorRef}
                onContentChange={setSmdContent}
                onFilePathChange={handleFilePathChange}
                initialContent={initialEditorContent}
                initialFilePath={initialEditorFilePath}
              />
            </div>
            <div className="pane-divider" />
            <div className="code-sim-pane">
              <SimEditor
                filePath={simFilePath}
                model={model}
                onContentChange={handleSimFileContent}
              />
            </div>
          </div>
        </div>

        {/* Graph tab */}
        <div className={`tab-pane${activeTab === "graph" ? " tab-pane--active" : ""}${poppedOut.has("graph") ? " tab-pane--hidden" : ""}`}>
          <SMDGraph content={smdContent} onEdgeAdded={handleEdgeAdded} isActive={activeTab === "graph"} />
        </div>

        {/* Sim tab */}
        <div className={`tab-pane${activeTab === "sim" ? " tab-pane--active" : ""}${poppedOut.has("sim") ? " tab-pane--hidden" : ""}`}>
          <SimPanel
            model={model}
            simScriptContent={simScriptContent}
            simFilePath={simFilePath}
          />
        </div>
      </div>
    </div>
  );
}

// ── Root: route to pop-out or main ───────────────────────────────────────────

export default function App() {
  if (windowLabel === "graph-window") return <GraphPopout />;
  if (windowLabel === "sim-window") return <SimPopout />;
  return <MainApp />;
}
