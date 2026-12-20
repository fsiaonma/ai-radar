// Evidence is a verbatim quotation from a fetched source. The registry refuses anything
// it cannot find in the source text, so a judgment can never cite an invented passage.
import { createHash } from 'node:crypto';
import { cleanText } from './sanitize.mjs';

const DAY = 86_400_000;
const MULTI = /\.(?:com|net|org|gov|edu|ac|co)\.[a-z]{2}$/;
export const KINDS = ['fact', 'inference', 'prediction', 'opinion'];
export const STANCES = ['supports', 'extends', 'challenges', 'refutes'];

// Two posts on one site are one voice. Code hosts and preprint servers host many.
export function independenceKey(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/^blog\.github\.com$/, 'github.blog');
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (host === 'github.com' && parts[0]) return 'github.com/' + parts[0].toLowerCase();
  if (host === 'arxiv.org' && parts[1]) return 'arxiv.org/' + parts[1].replace(/v\d+$/, '');
  if (host === 'news.ycombinator.com') return host + '/' + (parsed.searchParams.get('id') || '');
  if (host === 'huggingface.co' && parts[0] && parts[0] !== 'blog')
    return host + '/' + parts[0].toLowerCase();
  const labels = host.split('.');
  return labels.slice(MULTI.test(host) ? -3 : -2).join('.');
}

export const normalizeQuote = (text) =>
  (typeof text === 'string' ? text : '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”„‟"'‘’`]/g, '')
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ')
    .trim();

export function verifyQuote(quote, source) {
  const needle = normalizeQuote(quote);
  if ([...needle].length < 8 || [...needle].length > 320) return false;
  return normalizeQuote(source).includes(needle);
}

export function evidenceId(url, quote) {
  return (
    'E' +
    createHash('sha256')
      .update(url + '\n' + normalizeQuote(quote))
      .digest('hex')
      .slice(0, 10)
  );
}

export function validUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export class EvidenceRegistry {
  constructor(records = []) {
    this.map = new Map();
    for (const record of records) if (record?.id) this.map.set(record.id, record);
  }
  get(id) {
    return this.map.get(id);
  }
  has(id) {
    return this.map.has(id);
  }
  list() {
    return [...this.map.values()];
  }
  // Returns { record, created }. The same quotation from the same page is one record.
  add({ source, quote, claim, kind, relation, runId, now, freshnessDays = 365 }) {
    if (!source || !validUrl(source.url)) throw new Error('来源缺少有效地址');
    if (!KINDS.includes(kind)) throw new Error('kind 必须是 ' + KINDS.join('、') + ' 之一');
    const exact = cleanText(quote, 320);
    if (!verifyQuote(exact, source.text)) throw new Error('quote 不是该来源的原文片段，请逐字摘录');
    const statement = cleanText(claim, 200);
    if (!statement) throw new Error('claim 不能为空');
    const id = evidenceId(source.url, exact);
    const existing = this.map.get(id);
    if (existing) {
      if (
        relation &&
        !existing.relations.some((r) => r.judgment === relation.judgment && r.stance === relation.stance)
      )
        existing.relations.push(relation);
      return { record: existing, created: false };
    }
    const published = Date.parse(source.publishedAt);
    const ageDays = Number.isFinite(published) ? Math.max(0, Math.floor((now - published) / DAY)) : null;
    const record = {
      id,
      url: source.url,
      title: cleanText(source.title, 200),
      sourceName: cleanText(source.sourceName, 64),
      tier: source.tier || 'web',
      independence: independenceKey(source.url),
      publishedAt: Number.isFinite(published) ? new Date(published).toISOString() : null,
      quote: exact,
      claim: statement,
      kind,
      relations: relation ? [relation] : [],
      via: source.via,
      ...(source.itemId ? { itemId: source.itemId } : {}),
      recordedAt: new Date(now).toISOString(),
      runId,
      verified: {
        quote: true,
        ageDays,
        stale: ageDays !== null && ageDays > freshnessDays,
      },
    };
    this.map.set(id, record);
    return { record, created: true };
  }
}

// How many separate voices stand behind a set of evidence. Stale items do not count.
export function independentSources(records) {
  return new Set(
    records
      .filter((r) => r && !r.verified?.stale)
      .map((r) => r.independence)
      .filter(Boolean),
  ).size;
}

export const LEVELS = ['low', 'medium', 'high'];
export const confidenceCap = (independent) => LEVELS[Math.min(2, Math.max(0, independent - 1))];
export const minLevel = (a, b) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))];
