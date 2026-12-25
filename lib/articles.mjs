// The reading desk. For each story of the latest edition a model reads the original page
// and writes a short Chinese article, so a pick can be read on the site. What the model
// returns is only a proposal: sentences with figures the page does not contain are cut,
// passages lifted from the page are dropped, and an article that ends up too thin is not
// published. The story's page then shows its summary and the way to the original.
import meter from './meter.cjs';

const han = (s) => /\p{Script=Han}/u.test(s);
const size = (s) => [...s].length;
// Plain text only: no markup, no address, nothing the page could turn into a link.
const line = (value, max) => {
  if (typeof value !== 'string' || /[<>]|https?:|www\./i.test(value)) return '';
  const text = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return text && size(text) <= max ? text : '';
};
const figures = (s) =>
  s.normalize('NFKC').replace(/(?<=\d),(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/g) || [];
const squeeze = (s) => s.replace(/\s+/g, '');
// Bumped when the reader, the model or the brief to it changes enough that what is already
// written should be written again. An older article stays published until a new one is ready.
const VERSION = 3;
const attempts = (entry) => (entry?.v === VERSION ? entry.x || 0 : 0);
const current = (entry) => Boolean(entry?.title) && entry.v === VERSION && !entry.stale;
// Twice the page could not be read or gave nothing to publish. A failure of the model itself
// says nothing about the page.
export const unwritable = (articles, id) =>
  !articles?.[id]?.title && !articles?.[id]?.model && attempts(articles?.[id]) >= 2;
// A first failure of that kind, which is worth one more try straight away.
export const retryable = (articles, id) =>
  !articles?.[id]?.title && !articles?.[id]?.model && attempts(articles?.[id]) === 1;

// Every story with a usable address has a page on the site, with or without an article.
export function hasPage(story) {
  if (!/^[0-9a-f]{18}$/.test(story.id)) return false;
  try {
    const url = new URL(story.url);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

// A finished article. Placeholders left by a failed attempt only carry a retry count.
export const finished = (articles, id) => (articles?.[id]?.title ? articles[id] : null);

// Models sometimes leave a quotation mark or a line break unescaped inside their prose.
function repair(text) {
  let out = '';
  let inside = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (!inside) {
      inside = c === '"';
      out += c;
    } else if (c === '\\') out += c + (text[++i] ?? '');
    else if (c === '\n') out += '\\n';
    else if (c !== '"') out += c;
    // A closing quote is followed by what JSON allows after a string.
    else if (/^\s*(?:[,}\]:]|$)/.test(text.slice(i + 1, i + 40))) {
      inside = false;
      out += c;
    } else out += '\\"';
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
function parse(raw) {
  const text = String(raw);
  const body = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    return JSON.parse(body);
  } catch {
    return JSON.parse(repair(body));
  }
}
// Subscribe prompts and share bars repeat down a page. Prose does not.
function withoutRepeats(text) {
  const lines = text.split('\n');
  const seen = new Map();
  for (const l of lines) seen.set(l, (seen.get(l) || 0) + 1);
  return lines.filter((l) => seen.get(l) === 1).join('\n');
}

/**
 * Turn a model reply into a publishable article, or null.
 * `source` is everything the model was given: the page text and the story's own copy.
 */
export function shape(raw, source, note = () => {}) {
  let data;
  try {
    data = parse(raw);
  } catch {
    note('回复不是 JSON，长度 ' + String(raw).length + (/\}\s*(?:```)?\s*$/.test(String(raw)) ? '' : '，结尾不完整'));
    return null;
  }
  if (!data || typeof data !== 'object') return note('回复不是对象'), null;
  if (data.skip) return note('模型判断原文不是可读正文'), null;
  const known = new Set(figures(source));
  const original = squeeze(source);
  // A single digit counts things ("3 步"). Anything longer has to be in the source.
  const backed = (s) => figures(s).every((n) => n.length === 1 || known.has(n));
  // Forty characters in a row that also appear in the source were copied, not written.
  const lifted = (s) => {
    const chars = [...squeeze(s)];
    for (let i = 0; i + 40 <= chars.length; i += 10)
      if (original.includes(chars.slice(i, i + 40).join(''))) return true;
    return false;
  };
  const prose = (value, max) => {
    const text = line(value, max);
    if (!text || !han(text) || lifted(text)) return '';
    return text
      .split(/(?<=[。！？!?])/u)
      .filter(backed)
      .join('')
      .trim();
  };
  const list = (value) => (Array.isArray(value) ? value : []);
  const title = line(data.title, 48);
  const lede = prose(data.lede, 300);
  const sections = list(data.sections)
    .slice(0, 5)
    .map((s) => ({
      heading: line(s?.heading, 20),
      paragraphs: list(s?.paragraphs)
        .slice(0, 4)
        .map((p) => prose(p, 420))
        .filter(Boolean),
    }))
    .filter((s) => s.heading && backed(s.heading) && s.paragraphs.length);
  const why = prose(data.why, 80);
  const points = list(data.points)
    .slice(0, 4)
    .map((p) => prose(p, 100))
    .filter(Boolean);
  const body = sections.flatMap((s) => s.paragraphs).join('');
  // Only which check failed and a few sizes are reported, never the text itself.
  const failed =
    !title || !han(title) ? '标题无效' : !backed(title) ? '标题里的数字原文没有' : !lede ? '导语无效'
    : sections.length < 2 ? '有效小节不足 2 节' : size(body) < 240 ? '正文不足 240 字' : '';
  if (failed) {
    const given = list(data.sections).flatMap((s) => list(s?.paragraphs)).join('');
    note(`${failed}（收到 ${list(data.sections).length} 节 ${size(String(given))} 字，保留 ${sections.length} 节 ${size(body)} 字）`);
    return null;
  }
  return { title, lede, why, sections, points };
}

/**
 * Write what the latest edition still lacks, a few stories per run. Nothing here throws:
 * a story without an article simply keeps pointing at the original.
 */
export async function writeArticles({ cache, now, write, readPage, signal, perRun = 10, until = Infinity }) {
  const articles = (cache.articles ??= {});
  const live = new Set((cache.daily || []).flatMap((issue) => issue.stories.map((s) => s.id)));
  for (const id of Object.keys(articles)) if (!live.has(id)) delete articles[id];
  const issue = cache.daily?.[0];
  if (!write || !readPage || !issue) return 0;
  // Two failed attempts are enough. An unreadable page does not become readable by asking again.
  const pending = issue.stories
    .filter((s) => !current(articles[s.id]) && attempts(articles[s.id]) < 2)
    .slice(0, perRun);
  let done = 0;
  for (const story of pending) {
    // One article costs up to about fifteen thousand tokens. Stop before a request would be refused,
    // and leave the rest to the next run once this one has used its share of the job's time.
    if (meter.remaining('article') < 18000 || Date.now() > until) break;
    let article = null, why = '', asking = false;
    try {
      const page = await readPage(story.url, { signal });
      const text = withoutRepeats(page.text).slice(0, 10000);
      // A login wall or an error page has nothing to write from.
      if (size(text) >= 400) {
        asking = true;
        const raw = await meter.scope('article', () =>
          write({
            task: 'article',
            title: (story.originalTitle || story.title).slice(0, 160),
            source: story.sourceName,
            text,
          }),
        );
        asking = false;
        article = shape(raw, [story.title, story.originalTitle, story.summary, story.originalSummary, text].join('\n'), (reason) => (why = reason));
      } else why = '原文页面只读到 ' + size(text) + ' 字';
    } catch (error) {
      signal?.throwIfAborted();
      // An exhausted budget says nothing about the page. It is tried again when there is room.
      if (meter.budgetError(error, 'article')) break;
      why = '读取或写作出错：' + String(error?.code || error?.status || error?.name || '未知');
    }
    // The log names the story by id and the check that stopped it, so a bad day can be explained.
    if (!article) console.log('精选解读未生成', story.id, why);
    const old = articles[story.id];
    articles[story.id] = article
      ? { ...article, at: new Date(now).toISOString(), v: VERSION }
      : { ...(old?.title ? { ...old, stale: true } : {}), x: attempts(old) + 1, v: VERSION, ...(asking ? { model: true } : {}) };
    if (article) done++;
  }
  return done;
}

// The published view of an edition: which stories have a page here, and what an article
// changes. The editor judges a feed excerpt, which can open with background and miss what the
// story is about. An article is written from the whole page, so where there is one its title,
// summary and reason are the ones published.
export function withArticles(daily, articles) {
  return daily.map((issue) => {
    const view = { ...issue };
    view.stories = issue.stories.map((story) => {
      if (!hasPage(story)) return story;
      const article = finished(articles, story.id);
      if (!article) return { ...story, page: true };
      // The overview and headline quote story titles.
      for (const key of ['overview', 'headline'])
        if (view[key]) view[key] = view[key].replace(story.title, () => article.title);
      const { why, impact, ...rest } = story;
      return {
        ...rest,
        title: article.title,
        summary: article.lede,
        ...(article.why ? { why: article.why } : {}),
        page: true,
        article: { lede: article.lede, points: article.points },
      };
    });
    return view;
  });
}
