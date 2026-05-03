export interface RecentFile {
  path: string;
  name: string;
  lastOpened: number;
}

const KEY = 'athena:recent-files';
const MAX = 12;

export function getRecentFiles(): RecentFile[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as RecentFile[]) : [];
  } catch {
    return [];
  }
}

export function addRecentFile(path: string): void {
  const files = getRecentFiles().filter(f => f.path !== path);
  files.unshift({ path, name: path.split('/').pop() ?? path, lastOpened: Date.now() });
  localStorage.setItem(KEY, JSON.stringify(files.slice(0, MAX)));
}

export function removeRecentFile(path: string): void {
  const files = getRecentFiles().filter(f => f.path !== path);
  localStorage.setItem(KEY, JSON.stringify(files));
}

export function clearRecentFiles(): void {
  localStorage.removeItem(KEY);
}

export function timeAgo(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
