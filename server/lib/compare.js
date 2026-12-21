import { pageKey } from './urls.js';

/**
 * Compara com o teste anterior. Um problema só conta como corrigido se a verificação que o encontrou
 * rodou de novo nas páginas afetadas; um teste parcial não "resolve" o que não olhou.
 */
export function compareAudits(previous, current) {
  const keys = (issue) => new Set(issue.pages.map(pageKey));
  const now = new Map(current.issues.map((i) => [i.id, i]));
  const before = new Map(previous.issues.map((i) => [i.id, i]));
  const ranOn = (audit, source) => {
    const pages = audit.pages.filter((p) => p.ok || p.error);
    if (source === 'lighthouse') return new Set(pages.filter((p) => Object.values(p.lighthouse ?? {}).some((r) => r.scores)).map((p) => pageKey(p.url)));
    return new Set(pages.map((p) => pageKey(p.url)));
  };
  const covered = (audit, issue) => {
    if (issue.source === 'site' || issue.source === 'cross') return !audit.options.onlyUrls;
    if (issue.source === 'security') return audit.security.checks.length > 0;
    if (issue.source === 'links' && audit.links.skipped) return false;
    if (issue.id.startsWith('axe-') && audit.pages.some((p) => p.ok && !p.axe)) return false;
    const pages = ranOn(audit, issue.source);
    return [...keys(issue)].every((k) => pages.has(k));
  };
  const fresh = [];
  const persisting = [];
  for (const issue of current.issues) {
    if (before.has(issue.id)) persisting.push(issue.id);
    else if (covered(previous, issue)) fresh.push(issue.id);
  }
  const fixed = previous.issues.filter((i) => !now.has(i.id) && covered(current, i)).map(({ id, title, category, severity }) => ({ id, title, category, severity }));
  return { previousId: previous.id, previousAt: previous.createdAt, fresh, persisting, fixed };
}
