import { useState, useEffect, useCallback } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  getRecentFiles,
  addRecentFile,
  removeRecentFile,
  clearRecentFiles,
  timeAgo,
  type RecentFile,
} from "../lib/recent-files";
import { TEMPLATES, type Template } from "../lib/templates";
import { parseSMD } from "../lib/smd-parser";
import { generateRhaiSkeleton } from "../lib/sim-rhai-skeleton";

interface HomeScreenProps {
  onOpen: (path: string, content: string) => void;
}

const ICONS: Record<string, string> = {
  empty:        '□',
  'ev-powertrain': '⚡',
  drone:        '◈',
  spacecraft:   '◉',
};

export function HomeScreen({ onOpen }: HomeScreenProps) {
  const [recents, setRecents] = useState<RecentFile[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setRecents(getRecentFiles());
  }, []);

  // Menu bar: "New" triggers empty template, "Open" opens dialog
  useEffect(() => {
    const unsubNew  = listen("menu:new",  () => void handleNew(TEMPLATES[0]));
    const unsubOpen = listen("menu:open", () => void handleOpenDialog());
    return () => {
      void unsubNew.then(fn => fn());
      void unsubOpen.then(fn => fn());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNew = useCallback(async (template: Template) => {
    // Ask the user where to save — the chosen filename becomes the folder name
    const savePath = await save({
      filters: [{ name: 'System Markdown', extensions: ['smd'] }],
      defaultPath: `${template.id === 'empty' ? 'model' : template.id}.smd`,
    });
    if (!savePath) return;

    const parts = savePath.split('/');
    const smdFileName = parts.pop()!;
    const baseName = smdFileName.replace(/\.smd$/i, '');
    const parentDir = parts.join('/');
    const folderPath = `${parentDir}/${baseName}`;
    const simFileName = `${baseName}.sim.rs`;

    // Add or replace sim.file directive
    let content = template.content;
    if (/^sim\.file:/m.test(content)) {
      content = content.replace(/^sim\.file:.*$/m, `sim.file: ./${simFileName}`);
    } else {
      const lines = content.split('\n');
      let i = 0;
      while (i < lines.length && lines[i].trimStart().startsWith('//')) i++;
      lines.splice(i, 0, `sim.file: ./${simFileName}`, '');
      content = lines.join('\n');
    }

    let simContent: string;
    try {
      simContent = generateRhaiSkeleton(parseSMD(content), simFileName);
    } catch {
      simContent = [
        `// ${simFileName}`,
        '// Rhai simulation — skeleton could not be generated from the template.',
        '// Fix any .smd issues, then use Save in the sim editor to overwrite, or delete this file to regenerate.',
        '',
      ].join('\n');
    }

    try {
      const finalPath = await invoke<string>('create_project', {
        folderPath,
        smdFilename: smdFileName,
        smdContent: content,
        simFilename: simFileName,
        simContent,
      });
      addRecentFile(finalPath);
      onOpen(finalPath, content);
    } catch (e) {
      setErrorMsg(`Could not create project: ${String(e)}`);
    }
  }, [onOpen]);

  const handleOpenDialog = useCallback(async () => {
    const result = await open({
      filters: [{ name: 'System Markdown', extensions: ['smd'] }],
      multiple: false,
    });
    if (!result || Array.isArray(result)) return;
    try {
      const content = await readTextFile(result);
      addRecentFile(result);
      onOpen(result, content);
    } catch {
      setErrorMsg(`Could not read file: ${result}`);
    }
  }, [onOpen]);

  const handleOpenRecent = useCallback(async (file: RecentFile) => {
    try {
      const content = await readTextFile(file.path);
      addRecentFile(file.path);
      onOpen(file.path, content);
    } catch {
      removeRecentFile(file.path);
      setRecents(getRecentFiles());
      setErrorMsg(`File not found: ${file.path}`);
    }
  }, [onOpen]);

  const handleRemoveRecent = useCallback((e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    removeRecentFile(path);
    setRecents(getRecentFiles());
  }, []);

  const handleClearRecents = useCallback(() => {
    clearRecentFiles();
    setRecents([]);
  }, []);

  return (
    <div className="home">
      {/* Hero */}
      <div className="home-hero">
        <div className="home-logo">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
            <polygon points="24,4 44,36 4,36" stroke="#60a5fa" strokeWidth="2.5" fill="none" strokeLinejoin="round"/>
            <polygon points="24,14 36,34 12,34" fill="#1e3a5f" stroke="#3b82f6" strokeWidth="1.5" strokeLinejoin="round"/>
            <circle cx="24" cy="24" r="3" fill="#60a5fa"/>
          </svg>
          <span className="home-logo-text">Athena</span>
        </div>
        <p className="home-tagline">Model-Based Systems Engineering</p>
      </div>

      {/* Primary actions */}
      <div className="home-actions">
        <button className="home-action-btn home-action-btn--primary" onClick={() => void handleNew(TEMPLATES[0])}>
          <span className="home-action-icon">+</span>
          <span>New Model</span>
        </button>
        <button className="home-action-btn" onClick={() => void handleOpenDialog()}>
          <span className="home-action-icon">↑</span>
          <span>Open File</span>
        </button>
      </div>

      {errorMsg && (
        <div className="home-error" onClick={() => setErrorMsg(null)}>
          {errorMsg} <span className="home-error-dismiss">✕</span>
        </div>
      )}

      {/* Template grid */}
      <section className="home-section">
        <h2 className="home-section-title">New from template</h2>
        <div className="home-templates">
          {TEMPLATES.map(t => (
            <button
              key={t.id}
              className="home-template-card"
              onClick={() => void handleNew(t)}
            >
              <span className="home-template-icon">{ICONS[t.id] ?? '□'}</span>
              <span className="home-template-name">{t.name}</span>
              <span className="home-template-desc">{t.description}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Recent files */}
      {recents.length > 0 && (
        <section className="home-section">
          <div className="home-section-header">
            <h2 className="home-section-title">Recent</h2>
            <button className="home-clear-btn" onClick={handleClearRecents}>Clear</button>
          </div>
          <ul className="home-recents">
            {recents.map(f => (
              <li
                key={f.path}
                className="home-recent-item"
                onClick={() => void handleOpenRecent(f)}
              >
                <span className="home-recent-icon">◻</span>
                <div className="home-recent-info">
                  <span className="home-recent-name">{f.name}</span>
                  <span className="home-recent-path">
                    {f.path.split('/').slice(0, -1).join('/')}
                  </span>
                </div>
                <span className="home-recent-time">{timeAgo(f.lastOpened)}</span>
                <button
                  className="home-recent-remove"
                  title="Remove from recents"
                  onClick={e => handleRemoveRecent(e, f.path)}
                >✕</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recents.length === 0 && (
        <section className="home-section">
          <p className="home-empty-recents">No recent files</p>
        </section>
      )}

      <div className="home-footer">
        <span>Athena MBSE · System Markdown v1</span>
      </div>
    </div>
  );
}
