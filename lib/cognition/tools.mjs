// Network and archive access for the research skills. The model never supplies a URL:
// it can only ask to read a source the system has already listed.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { cleanText, neutralize } from './sanitize.mjs';
import { toSource } from './perceive.mjs';

const MAX_BYTES = 600_000;
const AGENT = 'ai-radar-research/1.0 (+https://github.com/fsiaonma/elpis-radar)';

function privateAddress(address) {
  if (address.includes(':')) {
    const a = address.toLowerCase();
    return a === '::1' || a === '::' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith('::ffff:');
  }
  const [a, b] = address.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
  // 198.18.0.0/15 is deliberately allowed: local proxies in fake-IP mode answer every
  // lookup from that benchmarking range, and it never routes to a real internal host.
}

// Public HTTPS hosts only. Feed items are public, but a redirect or DNS record could
// still point into the runner's network.
export async function assertPublicUrl(value, resolve = lookup) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('来源地址无效');
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
    throw new Error('只读取公开的 HTTPS 页面');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) || !host.includes('.') || /\.(?:local|internal|lan|home|corp|test|localhost)$/i.test(host))
    throw new Error('只读取公开域名');
  const records = await resolve(host, { all: true });
  if (!records.length || records.some((r) => privateAddress(r.address))) throw new Error('只读取公开域名');
  return url;
}

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
};
export function htmlToText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (all, name) => {
      if (name[0] === '#') {
        const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
        return Number.isFinite(code) && code > 31 && code < 0x10ffff ? String.fromCodePoint(code) : ' ';
      }
      return ENTITIES[name.toLowerCase()] ?? ' ';
    })
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\p{Cf}]/gu, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

// `pick` chooses which part of the response to read, before it is turned into text.
export async function fetchPage(value, { fetchImpl = fetch, resolve, signal, timeout = 12_000, pick } = {}) {
  let url = await assertPublicUrl(value, resolve);
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetchImpl(url, {
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      headers: {
        'User-Agent': AGENT,
        Accept: 'text/html,text/plain,application/xhtml+xml,application/json;q=0.8',
      },
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      const next = response.headers.get('location');
      if (!next) throw new Error('页面跳转无效');
      url = await assertPublicUrl(new URL(next, url).href, resolve);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('页面返回 HTTP ' + response.status);
    }
    const type = response.headers.get('content-type') || '';
    if (!/text\/|json|xml/i.test(type)) {
      await response.body?.cancel();
      throw new Error('页面不是可读文本');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      chunks.push(chunk);
      if (size > MAX_BYTES) break;
    }
    const raw = Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8');
    const title = cleanText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? '', 200);
    const part = pick ? pick(raw) : raw;
    const body = /html/i.test(type) || /^\s*</.test(part) ? htmlToText(part) : part;
    const { text, flagged } = neutralize(body.slice(0, 60_000));
    return {
      url: url.href,
      title,
      text: text.replace(/[ \t]+/g, ' ').slice(0, 40_000),
      flagged,
    };
  }
  throw new Error('页面跳转次数过多');
}

// Return the passages around the asked-for terms rather than the top of a long page.
export function passages(text, focus, limit = 3200) {
  const terms = (focus || '')
    .toLowerCase()
    .split(/[\s,，、]+/)
    .filter((t) => t.length > 1)
    .slice(0, 6);
  const lines = text.split('\n').filter((line) => line.trim().length > 30);
  if (!terms.length || !lines.length) return text.slice(0, limit);
  const scored = lines.map((line, index) => ({
    index,
    hits: terms.filter((t) => line.toLowerCase().includes(t)).length,
  }));
  const wanted = new Set();
  for (const { index, hits } of scored.sort((a, b) => b.hits - a.hits || a.index - b.index)) {
    if (!hits && wanted.size) break;
    wanted.add(index);
    if (index + 1 < lines.length) wanted.add(index + 1);
    if ([...wanted].reduce((n, i) => n + lines[i].length, 0) > limit) break;
  }
  return [...wanted]
    .sort((a, b) => a - b)
    .map((i) => lines[i])
    .join('\n')
    .slice(0, limit);
}

export function searchArchive(items, query, { limit = 6, exclude = new Set() } = {}) {
  const terms = cleanText(query, 120)
    .toLowerCase()
    .split(/[\s,，、]+/)
    .filter((t) => t.length > 1)
    .slice(0, 8);
  if (!terms.length) return [];
  return items
    .map((item) => {
      const title = (item.title || '').toLowerCase();
      const body = (item.summary || '').toLowerCase();
      const hits = terms.reduce((n, t) => n + (title.includes(t) ? 2 : body.includes(t) ? 1 : 0), 0);
      return { item, hits };
    })
    .filter(({ item, hits }) => hits > 0 && !exclude.has(item.id))
    .sort((a, b) => b.hits - a.hits || (b.item.publishedAt || '').localeCompare(a.item.publishedAt || ''))
    .slice(0, limit)
    .map(({ item }) =>
      toSource(item, {
        published: Date.parse(item.publishedAt),
        via: 'archive',
      }),
    );
}

async function json(url, { fetchImpl, signal }) {
  const response = await fetchImpl(url, {
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
    headers: {
      'User-Agent': AGENT,
      Accept: 'application/json, application/atom+xml',
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('检索服务返回 HTTP ' + response.status);
  }
  return response;
}

// Keyless public indexes. Results are leads: a claim still needs a verbatim quote.
export async function searchExternal(
  query,
  { source = 'hackernews', fetchImpl = fetch, signal, now = Date.now(), days = 120 } = {},
) {
  const q = cleanText(query, 120);
  if (!q) throw new Error('query 不能为空');
  if (source === 'arxiv') {
    const response = await json(
      'https://export.arxiv.org/api/query?max_results=6&sortBy=submittedDate&sortOrder=descending&search_query=' +
        // Every term must match, or the newest unrelated papers fill the list.
        encodeURIComponent(
          q
            .split(/\s+/)
            .filter((t) => /^[\w.-]{2,}$/.test(t))
            .slice(0, 5)
            .map((t) => 'all:' + t)
            .join(' AND ') || 'all:' + q,
        ),
      { fetchImpl, signal },
    );
    const xml = await response.text();
    return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 6).flatMap(([, entry]) => {
      const pick = (tag) =>
        cleanText(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>').exec(entry)?.[1] ?? '', 1400);
      const url = pick('id').replace(/^http:/, 'https:');
      const title = pick('title');
      const summary = pick('summary');
      if (!/^https:\/\/arxiv\.org\/abs\//.test(url) || !title) return [];
      return [
        {
          url,
          title,
          excerpt: summary.slice(0, 700),
          text: title + '\n' + summary,
          sourceName: 'arXiv',
          tier: 'research',
          publishedAt: pick('published') || null,
          via: 'external',
        },
      ];
    });
  }
  if (source !== 'hackernews') throw new Error('source 只支持 hackernews 或 arxiv');
  const since = Math.floor((now - days * 86_400_000) / 1000);
  const response = await json(
    'https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=8&numericFilters=' +
      encodeURIComponent('created_at_i>' + since + ',points>20') +
      '&query=' +
      encodeURIComponent(q),
    { fetchImpl, signal },
  );
  const data = await response.json();
  return (Array.isArray(data?.hits) ? data.hits : []).slice(0, 8).flatMap((hit) => {
    const title = cleanText(hit?.title, 240);
    const url = typeof hit?.url === 'string' && /^https:\/\//.test(hit.url) ? hit.url : null;
    if (!title || !url) return [];
    const body = cleanText(htmlToText(typeof hit.story_text === 'string' ? hit.story_text : ''), 700);
    return [
      {
        url,
        title,
        excerpt: body,
        text: title + '\n' + body,
        sourceName: 'Hacker News 收录',
        tier: 'web',
        publishedAt: typeof hit.created_at === 'string' ? hit.created_at : null,
        via: 'external',
        points: Number(hit.points) || 0,
      },
    ];
  });
}
