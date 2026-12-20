// Perception: which newly collected items concern this topic. Deterministic and free,
// so it can run every half hour and only wake the agent when there is something to read.
import { cleanText, injectionRisk } from './sanitize.mjs';

const DAY = 86_400_000;
const TIERS = {
  官方: 'official',
  开源: 'project',
  研究: 'research',
  媒体: 'media',
};
export const tierOf = (kind) => TIERS[kind] || 'web';

function matcher(term) {
  // Latin terms match on a word start so "agent" does not fire inside "reagent".
  if (/^[\x20-\x7e]+$/.test(term)) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp('(?:^|[^a-z0-9])' + escaped, 'i');
    return (text) => pattern.test(text);
  }
  return (text) => text.includes(term);
}

export function relevance(topic, item) {
  const title = (item.title || '').toLowerCase();
  const body = ((item.summary || '') + ' ' + (item.tags || []).join(' ')).toLowerCase();
  if (topic.scope.exclude.some((term) => matcher(term)(title + ' ' + body))) return 0;
  let score = 0;
  for (const { term, weight } of topic.scope.include) {
    const match = matcher(term);
    if (match(title)) score += 2 * weight;
    else if (match(body)) score += weight;
  }
  return score;
}

export function perceive({ topic, items, seen, now, limit = topic.maxSignals }) {
  const known = new Set(seen);
  const candidates = [];
  for (const item of items) {
    if (!item?.id || known.has(item.id) || topic.scope.excludeSources.includes(item.sourceId)) continue;
    const published = Date.parse(
      item.publishedAt?.length === 10 ? item.publishedAt + 'T00:00:00+08:00' : item.publishedAt,
    );
    if (!Number.isFinite(published) || now - published > topic.lookbackDays * DAY || published > now + DAY)
      continue;
    const score = relevance(topic, item);
    if (score < topic.scope.minScore) continue;
    // Text that addresses the model is dropped whole, and never retried.
    if (injectionRisk(item.title) || injectionRisk(item.summary)) {
      candidates.push({ item, quarantined: true });
      continue;
    }
    candidates.push({ item, score, published });
  }
  const ranked = candidates
    .filter((c) => !c.quarantined)
    .map((c) => ({ ...c, order: c.score + (c.item.score || 0) / 20 }))
    .sort((a, b) => b.order - a.order || b.published - a.published);
  const perSource = new Map();
  const picked = [];
  for (const candidate of ranked) {
    const count = perSource.get(candidate.item.sourceId) || 0;
    if (count >= 3) continue;
    perSource.set(candidate.item.sourceId, count + 1);
    picked.push(candidate);
    if (picked.length >= limit) break;
  }
  return {
    signals: picked.map(({ item, score, published }) => toSource(item, { relevance: score, published })),
    quarantined: candidates.filter((c) => c.quarantined).map((c) => c.item.id),
    backlog: ranked.length - picked.length,
  };
}

// The shape every research tool shares: a known address plus the text a quote must come from.
export function toSource(item, { relevance: score, published, via = 'signal' } = {}) {
  const title = cleanText(item.title, 240);
  const summary = cleanText(item.summary, 900);
  return {
    itemId: item.id,
    url: item.url,
    title,
    excerpt: summary,
    text: title + '\n' + summary,
    sourceName: cleanText(item.sourceName, 64),
    tier: tierOf(item.kind),
    publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : item.publishedAt,
    via,
    ...(score ? { relevance: score } : {}),
  };
}
