// Ashby lists currently visible postings. publishedAt is the last publication,
// including reposts. This is a sample of listings, never a headcount or net hires.
// https://developers.ashbyhq.com/docs/public-job-posting-api
const boards = [
  ['OpenAI', 'openai'],
  ['Perplexity', 'Perplexity'],
  ['Cohere', 'cohere'],
  ['ElevenLabs', 'ElevenLabs'],
  ['Notion', 'notion'],
  ['Supabase', 'supabase'],
  ['Replit', 'replit'],
  ['Ramp', 'ramp'],
].map(([name, slug]) => ({ name, url: 'https://jobs.ashbyhq.com/' + slug }));
const roles = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用', 'FDE'];
const day = 86400000;
const beijing = 8 * 3600000;
const dateOf = (ms) => new Date(ms + beijing).toISOString().slice(0, 10);
const validDay = (s) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  dateOf(Date.parse(s)) === s;
const validTitle = (s) =>
  typeof s === 'string' &&
  s.trim() &&
  s.length <= 180 &&
  !/[<>\p{Cc}\p{Cf}]|https?:|www\.|\/\/|\]\s*\(/iu.test(s);
const validUrl = (url, source) =>
  typeof url === 'string' &&
  url.startsWith(source.url + '/') &&
  /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(url.slice(source.url.length + 1));

// Deliberately leave generic software, full-stack and research roles unclassified.
// One explicit title match per URL, with specialist roles taking precedence.
function roleOf(title) {
  if (
    /\b(manager|director|head of|hardware|manufacturing|robotics|electrical|mechanical|pcba|silicon)\b/i.test(
      title,
    )
  )
    return;
  if (/\b(?:fde|forward[ -]?deployed)\b/i.test(title)) return 'FDE';
  if (
    /\b(solutions?|systems?|software|integrations?|technical|enterprise|platform|cloud|security|ai|data) architect\b/i.test(
      title,
    )
  )
    return '架构';
  if (!/\b(engineer|developer|programmer|sdet)\b/i.test(title)) return;
  if (
    /\b(qa|quality assurance|sdet|software test|test automation|test engineer|engineer in test)\b/i.test(
      title,
    )
  )
    return '测试';
  if (/\b(ios|android|mobile|desktop|macos|electron|react native|flutter)\b/i.test(title)) return '客户端';
  if (/\b(front[ -]?end|web developer|web engineer)\b/i.test(title)) return '前端';
  if (/\b(back[ -]?end|server[ -]?side|distributed systems|databases?|api)\b/i.test(title)) return '后端';
  if (
    !/\b(research|infrastructure|infra|policy)\b/i.test(title) &&
    /\b(agents?|agentic|ai(?: (?:solutions?|software|applications?|product))? engineer|applied ai|ai applications?|llm applications?)\b/i.test(
      title,
    )
  )
    return 'AI 应用';
}

async function readBoard(source, fetchImpl, signal) {
  const url = 'https://api.ashbyhq.com/posting-api/job-board/' + source.name.toLowerCase();
  const response = await fetchImpl(url, {
    signal,
    redirect: 'error',
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('招聘源请求失败');
  }
  // OpenAI alone can exceed 10 MB. Bound the *decompressed* response size.
  const chunks = [];
  let bytes = 0;
  for await (const part of response.body) {
    bytes += part.byteLength;
    if (bytes > 24_000_000) throw new Error('招聘源响应过大');
    chunks.push(part);
  }
  const { jobs } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(jobs)) throw new Error('缺少职位列表');
  const posts = new Map();
  for (const job of jobs) {
    if (job?.isListed !== true || !validUrl(job.jobUrl, source) || !validTitle(job.title)) continue;
    if (
      typeof job.publishedAt !== 'string' ||
      !validDay(job.publishedAt.slice(0, 10)) ||
      !/T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(job.publishedAt)
    )
      continue;
    const published = Date.parse(job.publishedAt);
    if (!Number.isFinite(published)) continue;
    const old = posts.get(job.jobUrl);
    if (!old || old.published < published) posts.set(job.jobUrl, { title: job.title.trim(), published });
  }
  if (jobs.length && !posts.size) throw new Error('职位列表无法解析');
  return posts;
}

export async function collectHiring({ date, signal, now = Date.now(), fetchImpl = fetch } = {}) {
  signal?.throwIfAborted();
  if (!validDay(date)) return null;
  const end = Date.parse(date) + day - beijing; // Next midnight in Beijing, exclusive.
  if (!Number.isFinite(now) || now < end) return null;
  const sources = boards.map((b) => ({ ...b, ok: false }));
  const stats = roles.map((name) => ({ name, week: 0, previous: 0, month: 0 }));
  const total = { week: 0, previous: 0, month: 0 };
  const rows = [];
  const queue = [...sources];
  const deadline = AbortSignal.timeout(18_000);
  async function worker() {
    while (queue.length && !deadline.aborted) {
      signal?.throwIfAborted();
      const source = queue.shift();
      const timeout = AbortSignal.any([deadline, AbortSignal.timeout(9_000), ...(signal ? [signal] : [])]);
      let posts;
      try {
        posts = await readBoard(source, fetchImpl, timeout);
      } catch {
        signal?.throwIfAborted();
        continue;
      }
      source.ok = true;
      for (const [url, { title, published }] of posts) {
        if (published < end - 30 * day || published >= end) continue;
        const role = roleOf(title);
        if (!role) continue;
        const counts = stats.find((r) => r.name === role);
        for (const r of [counts, total]) {
          r.month++;
          if (published >= end - 7 * day) r.week++;
          else if (published >= end - 14 * day) r.previous++;
        }
        rows.push({ role, title, company: source.name, url, date: dateOf(published) });
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  signal?.throwIfAborted();
  if (!sources.some((s) => s.ok)) return null;
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.url.localeCompare(b.url));
  const examples = [];
  for (const key of ['role', 'company']) {
    for (const row of rows) {
      if (examples.length === 6) break;
      if (!examples.some((e) => e[key] === row[key])) examples.push(row);
    }
  }
  return { asOf: new Date(now).toISOString(), sources, roles: stats, ...total, examples };
}

export function validHiring(data, date) {
  const validCounts = (r) =>
    r &&
    [r.week, r.previous, r.month].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    r.week + r.previous <= r.month;
  if (
    !validCounts(data) ||
    typeof data.asOf !== 'string' ||
    !Number.isFinite(Date.parse(data.asOf)) ||
    new Date(data.asOf).toISOString() !== data.asOf
  )
    return false;
  if (date !== undefined && (!validDay(date) || date >= dateOf(Date.parse(data.asOf)))) return false;
  const { sources, roles: stats, examples } = data;
  if (
    !Array.isArray(sources) ||
    sources.length > boards.length ||
    !sources.every(
      (s) => s && typeof s.ok === 'boolean' && boards.some((b) => s.name === b.name && s.url === b.url),
    ) ||
    !sources.some((s) => s.ok) ||
    new Set(sources.map((s) => s.name)).size !== sources.length
  )
    return false;
  if (
    !Array.isArray(stats) ||
    (stats.length !== roles.length && stats.length !== roles.length - 1) ||
    !stats.every((r, i) => validCounts(r) && r.name === roles[i]) ||
    !['week', 'previous', 'month'].every((k) => stats.reduce((n, r) => n + r[k], 0) === data[k])
  )
    return false;
  return (
    Array.isArray(examples) &&
    examples.length <= Math.min(6, data.month) &&
    examples.every((e) => {
      const source = sources.find((s) => s.ok && s.name === e?.company);
      return (
        source &&
        validUrl(e.url, source) &&
        validTitle(e.title) &&
        validDay(e.date) &&
        stats.some((r) => r.name === e.role && r.month > 0) &&
        (!date || (e.date <= date && Date.parse(date) - Date.parse(e.date) < 30 * day))
      );
    }) &&
    new Set(examples.map((e) => e.url)).size === examples.length
  );
}

export function currentHiring(data, date) {
  return validHiring(data, date) && data.roles.length === roles.length;
}
