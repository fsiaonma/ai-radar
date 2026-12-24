import { createHash } from 'node:crypto';

const DAY = 86_400_000;
const productTypes = {
  编程工具: 23,
  '模型与 API': 22,
  开源项目: 20,
  研究: 16,
  行业动态: 15,
};
const sourcePoints = { 官方: 25, 开源: 23, 研究: 21, 媒体: 16 };

const clean = (text) => (typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : '');
const dayInChina = (time) => new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);
const hash = (key) => createHash('sha256').update(key).digest('hex').slice(0, 18);
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Calendar dates describe a local publication day, not a midnight UTC timestamp.
function timestamp(value) {
  if (typeof value !== 'string') return NaN;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d(?:$|T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$)/i.test(value)) return NaN;
  const day = Date.parse(date);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(value.length === 10 ? date + 'T00:00:00+08:00' : value);
}

function linkInfo(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid|igshid)$/i.test(name)) url.searchParams.delete(name);
  }
  url.searchParams.sort();
  const path = url.pathname.replace(/\/+$/, '');
  const rolling =
    !path ||
    /\/(?:change-?log|releases?|release-notes|updates?|news|blog|whats-new)(?:\.(?:md|html))?$/i.test(path);
  const host = url.host.replace(/^www\./, '').replace(/^blog\.github\.com$/, 'github.blog');
  return {
    url: url.href,
    rolling,
    key: host + path + url.search,
    hash: url.hash,
    path,
  };
}

// Only use versions as cross-site identifiers for an explicit product release.
// Never equate unrelated projects or news mentioning the same model family.
const products = [
  ['codex', /\bcodex(?:\s+cli)?\b/i],
  ['claude-code', /\bclaude[- ]code\b/i],
  ['cursor', /\bcursor\b/i],
  ['gemini-cli', /\bgemini[- ]cli\b/i],
  ['qwen', /\bqwen[- ]code\b/i],
  ['kimi', /\bkimi[- ]cli\b/i],
  ['cline', /\bcline\b/i],
  ['opencode', /\bopencode\b/i],
  ['aider', /\baider\b/i],
];
const semver = /(?:^|[^a-z\d.])v?(\d{1,3}\.\d+\.\d+(?:-[a-z]+[.\d]*)?)(?![a-z\d.-])/i;
function versionKey(item, link) {
  const title = item.title.normalize('NFKC');
  const relevant = products.filter(([id, pattern]) => id === item.sourceId || pattern.test(title));
  if (relevant.length !== 1) return '';
  const [product] = relevant;
  const version = (clean(item.version) || title).match(semver)?.[1];
  if (!version) return '';
  // A desktop build and a CLI can share the same product and semantic version.
  // Keep namespaced tags separate and only cross-match plain version releases.
  const tag = link.path.split('/releases/tag/')[1];
  if (tag && !/^(?:rust-)?v?\d+\.\d+\.\d+(?:[-+].*)?$/i.test(tag)) return '';
  const direct = item.sourceId === product[0] || /\/releases\/tag\//.test(link.path);
  const announced = /发布|推出|上线|升级|更新|released?|announces?|launch(?:es)?/i.test(title);
  if (!direct && !announced) return '';
  if (!direct && /测评|体验|解读|教程|评测|对比|review|hands-on|how to|tips/i.test(title)) return '';
  return `release:${product[0]}:${version.toLowerCase()}`;
}

function identify(item, link, time) {
  const day = dayInChina(time);
  const heading = item.title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, (ch) => (ch === '.' ? '.' : ''));
  const release = versionKey(item, link);
  // Repeated use of a changelog URL does not imply a repeated announcement.
  // In particular, two patch versions may ship on the very same day.
  const datedSection = /\d{4}-\d\d-\d\d/.test(link.hash) ? link.hash : '';
  const revision = clean(item.version).toLowerCase() || release || datedSection || heading;
  const at = link.rolling ? ':' + day + ':' + revision : '';
  const linkKey = 'link:' + link.key + at;
  const keys = [linkKey];
  if (release) keys.push(release);
  // DeepSeek publishes one dated API log section and a separate regional news page.
  const stamp = day.slice(2).replaceAll('-', '');
  if (
    link.key.startsWith('api-docs.deepseek.com/') &&
    !item.version &&
    (link.path.endsWith('/news/news' + stamp) ||
      (link.path.endsWith('/updates') && datedSection.includes(day)))
  ) {
    keys.push('deepseek:' + day);
  }
  // Long, identical same-day headlines can be syndicated under different URLs.
  if (
    !release &&
    !item.version &&
    (heading.length >= 34 || (heading.match(/\p{Script=Han}/gu) || []).length >= 15)
  ) {
    keys.push('title:' + day + ':' + heading);
  }
  return { key: release || linkKey, keys, linkKey };
}

function candidate(row, now) {
  const link = linkInfo(row?.url);
  const time = timestamp(row?.publishedAt);
  const title = clean(row?.title);
  if (!link || !title || !Number.isFinite(time) || time > now) return;
  const kind = Object.hasOwn(sourcePoints, row.kind) ? row.kind : '媒体';
  const category = Object.hasOwn(productTypes, row.category) ? row.category : '行业动态';
  const sourceId = clean(row.sourceId) || new URL(link.url).hostname;
  const sourceName = clean(row.sourceName) || sourceId;
  const item = {
    ...row,
    title,
    summary: clean(row.summary),
    url: link.url,
    sourceId,
    sourceName,
    kind,
    category,
  };
  const firstSeen = timestamp(item.firstSeenAt);
  delete item.firstSeenAt;
  return {
    item,
    time,
    seen: firstSeen <= now ? firstSeen : Infinity,
    ...identify(item, link, time),
    preference: (item.curated ? 100 : 0) + sourcePoints[kind] + (/\p{Script=Han}/u.test(title) ? 2 : 0),
  };
}

function tagsFor(item) {
  const tags = new Set(Array.isArray(item.tags) ? item.tags.map(clean).filter(Boolean) : []);
  const text = item.title + ' ' + item.summary.slice(0, 200);
  for (const [tag, match] of [
    ['Claude Code', /claude[- ]code/i],
    ['Codex', /\bcodex\b/i],
    ['Cursor', /\bcursor\b/i],
    ['DeepSeek', /deepseek/i],
    ['Gemini', /gemini/i],
    ['MCP', /\bmcp\b/i],
    ['Agent', /\bagents?\b|智能体/i],
    ['API', /\bapi\b/i],
    ['CLI', /\bcli\b/i],
    ['多模态', /multimodal|多模态/i],
    ['成本', /pricing|计费|降价|定价/i],
  ])
    if (match.test(text)) tags.add(tag);
  if (tags.size < 2) tags.add(item.sourceName);
  if (tags.size < 2) tags.add(item.category);
  return [...tags].slice(0, 4);
}

// 30 utility + 25 source + 20 material change + 15 recency + 10 supporting evidence.
// No click, view or follower counts are inferred. Old entries remain searchable.
function value(item, age, sources) {
  const major =
    /弃用|停用|下线|迁移|涨价|降价|价格|定价|配额|限额|正式可用|开源|全量开放|breaking changes?|deprecat|sunset|pricing|migration|general availability|open.source/i.test(
      item.title,
    );
  const update =
    /发布|上线|推出|支持|开放|更新|升级|introducing|release|launch|support|announc|introduce/i.test(
      item.title,
    );
  const practical =
    /\b(?:API|IDE|CLI|SDK|MCP|agents?|coding)\b|编程|开发者|工具调用|代码|智能体|推理/i.test(item.title);
  const version = (clean(item.version) || item.title).match(semver)?.[1];
  const patch = version && parseInt(version.split('.')[2], 10) > 0;
  const minor =
    !major && !item.curated && (patch || /^(fix|bump|chore|docs)\b|修复|小幅调整/i.test(item.title));
  const utility = Math.min(30, productTypes[item.category] + (practical ? 4 : 0) + (item.action ? 4 : 0));
  const increment = major ? 20 : update ? 15 : version ? 10 : 7;
  const recent = Math.round(15 / (1 + age / 3));
  const independent = new Set(sources.map((s) => s.sourceId)).size;
  const evidence = Math.min(10, (item.curated ? 5 : 0) + (item.impact ? 2 : 0) + 3 * (independent - 1));
  // arXiv listings and llama.cpp's per-commit builds arrive by the dozen each day.
  const bulk = !item.curated && /^(?:arxiv-|llamacpp$)/.test(item.sourceId);
  const penalty = Math.min(65, Math.max(0, Math.floor(age) - 7) * 2) + (minor ? 16 : 0) + (bulk ? 12 : 0);
  return Math.min(
    99,
    Math.max(1, utility + sourcePoints[item.kind] + increment + recent + evidence - penalty),
  );
}

// Material that arrives by the dozen: paper listings, per-commit builds and patch releases.
// It stays in the archive for search and research, but is kept out of the reading list.
export function background(item) {
  if (item.curated) return false;
  if (/^(?:arxiv-|llamacpp$)/.test(item.sourceId)) return true;
  const version = clean(item.version);
  if (!version) return false;
  const parts = version.match(/(\d+)\.(\d+)\.(\d+)/);
  return !parts || Number(parts[3]) > 0 || /@[^/]+@/.test(version);
}

function resolve(rows, now) {
  // Keep the original identity when a later source becomes the better display record.
  const id = hash(rows[0].key);
  rows.sort((a, b) => b.preference - a.preference || a.time - b.time || compare(a.linkKey, b.linkKey));
  const { item, time } = rows[0];
  const seen = Math.min(...rows.map((row) => row.seen));
  const links = new Set();
  const sources = [];
  for (const {
    item: { sourceId, sourceName, title, url, kind },
    linkKey,
  } of rows) {
    if (links.has(linkKey)) continue;
    links.add(linkKey);
    sources.push({ sourceId, sourceName, title, url, kind });
  }
  return {
    ...item,
    id,
    tags: tagsFor(item),
    sources,
    ...(background(item) ? { background: true } : {}),
    ...(Number.isFinite(seen) ? { firstSeenAt: new Date(seen).toISOString() } : {}),
    score: value(item, (now - time) / DAY, sources),
  };
}

export function rank(items, { now = Date.now() } = {}) {
  now = typeof now === 'string' ? timestamp(now) : Number(now);
  if (!Number.isFinite(now)) throw new TypeError('Invalid ranking time');
  const rows = items.map((item) => candidate(item, now)).filter(Boolean);
  rows.sort(
    (a, b) =>
      a.seen - b.seen ||
      a.time - b.time ||
      compare(a.key, b.key) ||
      compare(a.item.title, b.item.title) ||
      compare(a.item.url, b.item.url),
  );

  // Union indexed matches, including records that bridge an exact link and a version.
  const aliases = new Map();
  const parent = rows.map((_, i) => i);
  function find(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  rows.forEach(({ keys }, i) => {
    for (const key of keys) {
      if (!aliases.has(key)) aliases.set(key, i);
      const a = find(i),
        b = find(aliases.get(key));
      parent[Math.max(a, b)] = Math.min(a, b);
    }
  });
  const groups = new Map();
  rows.forEach((row, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(row);
  });
  return [...groups.values()]
    .map((group) => resolve(group, now))
    .sort(
      (a, b) =>
        b.score - a.score || timestamp(b.publishedAt) - timestamp(a.publishedAt) || compare(a.id, b.id),
    );
}
