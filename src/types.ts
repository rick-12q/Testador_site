export type Severity = 'critical' | 'serious' | 'moderate' | 'minor';
export type Category = 'performance' | 'accessibility' | 'best-practices' | 'seo';
export type LhDevice = 'mobile' | 'desktop';
export type Scores = Partial<Record<Category, number>>;

export type AuditSummary = {
  id: string; createdAt: string; url: string; durationMs: number; preset: string;
  scores: Scores; scoresByDevice: Partial<Record<LhDevice, Scores>>;
  issueCount: number; severity: Record<Severity, number>; pageCount: number; foundCount: number;
  partial: boolean; cover: string | null; diff: { fresh: number; fixed: number } | null;
};
export type Project = { id: string; name: string; url: string; folderId: string | null; createdAt: string; updatedAt: string; audits: AuditSummary[] };
export type Folder = { id: string; name: string };

export type Evidence = { page: string | null; selector: string; html: string; detail: string };
export type Issue = { id: string; category: string; severity: Severity; title: string; description: string; fix: string; helpUrl: string | null; pages: string[]; count: number; evidence: Evidence[] };
export type Metric = { title: string; display: string; value: number; score: number };
export type LhResult = { scores?: Scores; metrics?: Record<string, Metric>; error?: string };
export type Shot = { device: string; name: string; width: number; height: number; file: string };
export type Page = {
  url: string; path: string; ok: boolean; status: number | null; title: string; description: string | null; error: string | null;
  sources: string[]; screenshots: Shot[]; lighthouse: Partial<Record<LhDevice, LhResult>>;
  issueCount: number; worst: Severity | null; loadMs?: number; requests?: number; words?: number;
};
export type Audit = {
  id: string; projectId: string; projectName: string; url: string; title: string; createdAt: string; durationMs: number;
  options: { preset: string; onlyUrls: string[] | null };
  scores: Partial<Record<LhDevice, Scores>>; severity: Record<Severity, number>;
  crawl: { found: number; tested: number; complete: boolean; sitemapCount: number; hasRobots: boolean; pending: string[]; skipped: { url: string; reason: string }[] };
  pages: Page[];
  links: { found: number; checked: number; inconclusive: number; broken: { url: string }[]; skipped?: boolean };
  security: { checks: { id: string; name: string; ok: boolean; detail: string; fix: string }[]; framable: boolean };
  issues: Issue[]; warnings: string[];
  diff: { previousAt: string; fresh: string[]; persisting: string[]; fixed: { id: string; title: string; category: string; severity: Severity }[] } | null;
};

export type Cell = { url: string; path: string; state: 'running' | 'done' | 'error'; worst: Severity | null };
export type Job = {
  id: string; projectId: string; projectName: string; url: string; status: 'queued' | 'running' | 'done' | 'error' | 'canceled'; createdAt: string; maxPages: number;
  progress: { phase: string; message: string; pages: Cell[]; found?: number; done?: number; total?: number }; error: string | null;
};
export type Device = { id: string; name: string; kind: 'mobile' | 'tablet' | 'desktop'; width: number; height: number };
export type Preset = 'rapido' | 'completo' | 'total';
export type RunOptions = { preset: Preset; maxPages?: number; lighthousePages?: number; exclude?: string[]; onlyUrls?: string[] };
export type Config = { version: string; presets: Record<Preset, { maxPages: number; lighthousePages: number }>; devices: Device[] };
