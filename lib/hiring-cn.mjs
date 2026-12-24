import { cnBoardUrlPattern, cnJobUrlPattern } from './hiring-cn-hosts.mjs';

// Public career-site JSON used by official pages. Counts are visible listings only,
// not net hiring. Time fields differ per board; windows use Beijing calendar days.
const boards = [
  ['腾讯', 'https://careers.tencent.com/search.html', 'tencent'],
  ['阿里巴巴', 'https://talent.alibaba.com/off-campus/position-list', 'alibaba'],
  ['网易', 'https://hr.163.com/position/list.do', 'netease'],
  ['字节跳动', 'https://jobs.bytedance.com/experienced/position', 'bytedance'],
  ['米哈游', 'https://jobs.mihoyo.com/', 'mihoyo'],
  ['拼多多', 'https://careers.pinduoduo.com/campus/grad', 'pinduoduo'],
  ['唯品会', 'https://hr.vip.com/', 'vipshop'],
  ['虎牙', 'https://hr.huya.com/', 'huya'],
  ['欢聚时代', 'https://careers.joyy.com/', 'joyy'],
].map(([name, url, kind]) => ({ name, url, kind }));
const PDD_GRAD = 'https://careers.pinduoduo.com/campus/grad';
const PDD_API = 'https://careers.pinduoduo.com/api/careers';
export const roles = ['前端', '后端', '客户端', '测试', '架构', 'AI 应用', 'FDE'];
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

const pageSize = 80;
const maxPages = 4;

function parseCnDay(text) {
  const n = Number(text);
  if (Number.isFinite(n) && n > 1e11 && n < 2e13) return n;
  if (typeof text !== 'string') return;
  const m = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/.exec(text.trim());
  if (m) {
    const stamp = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return validDay(stamp) ? Date.parse(stamp) : undefined;
  }
  if (validDay(text.slice(0, 10))) return Date.parse(text.slice(0, 10));
}

function secureUrl(url) {
  if (typeof url !== 'string') return '';
  return url.trim().replace(/^http:\/\//i, 'https://');
}

function validJobUrl(url, source) {
  if (typeof url !== 'string' || !cnJobUrlPattern.test(url)) return false;
  switch (source.kind) {
    case 'tencent':
      return /^https:\/\/careers\.tencent\.com\/(?:jobdesc\.html\?postId=\d+|position\/\d+\.html)$/.test(url);
    case 'alibaba':
      return /^https:\/\/talent\.alibaba\.com\/off-campus\/position-detail\?positionId=[^&#]+$/.test(url);
    case 'netease':
      return /^https:\/\/hr\.163\.com\/position\/detail\.html\?id=\d+$/.test(url);
    case 'bytedance':
      return /^https:\/\/jobs\.bytedance\.com\/experienced\/position\/\d+\/detail$/.test(url);
    case 'mihoyo':
      return /^https:\/\/jobs\.mihoyo\.com\/#\/position\/\d+$/.test(url);
    case 'pinduoduo':
      return /^https:\/\/careers\.pinduoduo\.com\/campus\/grad\?id=[^&#]+$/.test(url);
    default:
      return cnBoardUrlPattern.test(url);
  }
}

function roleOf(title) {
  if (/硬件|制造|机器人|工厂|电路|机械|工人|司机|销售(?!运营)|运营(?!平台)|产品(?!工程师)|策划(?!.*工程师)/.test(title))
    return;
  if (/\bFDE\b|前线部署|驻场交付|Forward[ -]?Deployed/i.test(title)) return 'FDE';
  if (/架构师|技术架构|系统架构|Architect/i.test(title)) return '架构';
  if (!/工程师|开发|研发|程序员|架构|SDET|测开|测试开发/.test(title)) return;
  if (/测试|QA|质量保障|测开|SDET|测试开发/.test(title)) return '测试';
  if (/iOS|Android|客户端|移动端|鸿蒙|React Native|Flutter|桌面端|Mac 开发/i.test(title)) return '客户端';
  if (/前端|Web 前端|Web前端|H5|小程序前端/i.test(title)) return '前端';
  if (/后端|服务端|后台|Server|Java|Golang|Go 开发|C\+\+ 开发|分布式|数据库/i.test(title)) return '后端';
  if (
    !/算法研究|基础研究|科研|纯算法/.test(title) &&
    /AI|人工智能|大模型|LLM|AIGC|Agent|智能体|机器学习工程|AI 应用|AI应用/i.test(title)
  )
    return 'AI 应用';
}

async function readJson(fetchImpl, url, init, signal, maxBytes = 8_000_000) {
  const response = await fetchImpl(url, { ...init, signal, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('招聘源请求失败');
  }
  const chunks = [];
  let bytes = 0;
  for await (const part of response.body) {
    bytes += part.byteLength;
    if (bytes > maxBytes) throw new Error('招聘源响应过大');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function readTencent(source, fetchImpl, signal) {
  const posts = new Map();
  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      timestamp: String(Date.now()),
      keyword: '',
      pageIndex: String(page),
      pageSize: String(pageSize),
      language: 'zh-cn',
    });
    const json = await readJson(fetchImpl, `https://careers.tencent.com/tencentcareer/api/post/Query?${params}`, {}, signal);
    const list = json?.Data?.Posts;
    if (!Array.isArray(list) || !list.length) break;
    for (const job of list) {
      const title = job.RecruitPostName?.trim();
      const id = job.PostId;
      const url = secureUrl(job.PostURL || (id ? `https://careers.tencent.com/jobdesc.html?postId=${id}` : ''));
      const published = parseCnDay(job.LastUpdateTime);
      if (!title || !published || !validJobUrl(url, source)) continue;
      const old = posts.get(url);
      if (!old || old.published < published) posts.set(url, { title, published });
    }
    if (list.length < pageSize) break;
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

async function readAlibaba(source, fetchImpl, signal) {
  const xsrf = crypto.randomUUID();
  const posts = new Map();
  const headers = {
    accept: 'application/json',
    'content-type': 'application/json',
    cookie: `XSRF-TOKEN=${xsrf}`,
    'x-xsrf-token': xsrf,
  };
  for (let pageIndex = 1; pageIndex <= maxPages; pageIndex++) {
    const json = await readJson(
      fetchImpl,
      'https://talent.alibaba.com/position/search',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          channel: 'group_official_site',
          language: 'zh',
          key: '',
          pageIndex,
          pageSize,
          batchId: '',
          categories: '',
          deptCodes: [],
          regions: '',
          subCategories: '',
        }),
      },
      signal,
    );
    const list = json?.content?.datas;
    if (!Array.isArray(list) || !list.length) break;
    for (const job of list) {
      const title = job.name?.trim();
      const id = job.id;
      if (!title || id == null) continue;
      const url = `https://talent.alibaba.com/off-campus/position-detail?positionId=${encodeURIComponent(id)}`;
      const published = parseCnDay(job.publishTime ?? job.modifyTime);
      if (!published || !validJobUrl(url, source)) continue;
      const old = posts.get(url);
      if (!old || old.published < published) posts.set(url, { title, published });
    }
    if (list.length < pageSize) break;
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

async function readNetease(source, fetchImpl, signal) {
  const posts = new Map();
  for (let currentPage = 1; currentPage <= maxPages; currentPage++) {
    const json = await readJson(
      fetchImpl,
      'https://hr.163.com/api/hr163/position/queryPage',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ currentPage, pageSize }),
      },
      signal,
    );
    const list = json?.data?.list;
    if (!Array.isArray(list) || !list.length) break;
    for (const job of list) {
      const title = job.name?.trim();
      const id = job.id;
      const url = `https://hr.163.com/position/detail.html?id=${id}`;
      const published = parseCnDay(job.updateTime);
      if (!title || !published || !validJobUrl(url, source)) continue;
      const old = posts.get(url);
      if (!old || old.published < published) posts.set(url, { title, published });
    }
    if (list.length < pageSize) break;
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

async function readBytedance(source, fetchImpl, signal) {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*',
    'Content-Type': 'application/json',
    'portal-channel': 'society',
    'portal-platform': 'pc',
    'website-path': 'society',
    Origin: 'https://jobs.bytedance.com',
    Referer: 'https://jobs.bytedance.com/experienced/position',
  };
  const posts = new Map();
  for (let offset = 0; offset < maxPages * pageSize; offset += pageSize) {
    const json = await readJson(
      fetchImpl,
      'https://jobs.bytedance.com/api/v1/search/job/posts',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          keyword: '',
          limit: pageSize,
          offset,
          portal_type: 3,
          portal_entrance: 1,
          language: 'zh',
          recruitment_id_list: ['101'],
        }),
      },
      signal,
    );
    if (json?.code !== 0 || !Array.isArray(json?.data?.job_post_list)) throw new Error('职位列表无法解析');
    const list = json.data.job_post_list;
    if (!list.length) break;
    for (const job of list) {
      const id = job.id ?? job.post_id;
      const title = job.title?.trim();
      const url = id
        ? `https://jobs.bytedance.com/experienced/position/${encodeURIComponent(id)}/detail`
        : '';
      const published = parseCnDay(job.publish_time ?? job.published_at);
      if (!title || !published || !validJobUrl(url, source)) continue;
      const old = posts.get(url);
      if (!old || old.published < published) posts.set(url, { title, published });
    }
    if (list.length < pageSize) break;
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

async function readMihoyo(source, fetchImpl, signal) {
  const headers = {
    Accept: 'application/json, text/plain, */*',
    'Content-Type': 'application/json',
    Origin: 'https://jobs.mihoyo.com',
    Referer: 'https://jobs.mihoyo.com/',
  };
  const posts = new Map();
  for (let pageNo = 1; pageNo <= maxPages; pageNo++) {
    const json = await readJson(
      fetchImpl,
      'https://ats.openout.mihoyo.com/ats-portal/v1/job/list',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ channelDetailIds: [1], hireType: 0, pageNo, pageSize }),
      },
      signal,
    );
    const list = json?.data?.list;
    if (!Array.isArray(list) || !list.length) break;
    for (const job of list) {
      const id = job.id;
      const title = job.title?.trim();
      const url = id ? `https://jobs.mihoyo.com/#/position/${id}` : '';
      if (!title || !validJobUrl(url, source)) continue;
      posts.set(url, { title, snapshot: true });
    }
    if (list.length < pageSize) break;
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

async function readPinduoduo(source, fetchImpl, signal) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Origin: 'https://careers.pinduoduo.com',
    Referer: PDD_GRAD,
  };
  const posts = new Map();
  for (const path of ['/api/recruit/position/list', '/api/recruit/position/train/list']) {
    for (let page = 1; page <= 4; page++) {
      const json = await readJson(
        fetchImpl,
        PDD_API + path,
        { method: 'POST', headers, body: JSON.stringify({ page, pageSize: 10 }) },
        signal,
      );
      const list = json?.result?.list;
      if (!json?.success || !Array.isArray(list) || !list.length) break;
      for (const job of list) {
        const id = job.id;
        const title = job.name?.trim();
        const url = id ? `${PDD_GRAD}?id=${encodeURIComponent(id)}` : '';
        const published = parseCnDay(job.releaseTime);
        if (!title || !published || !validJobUrl(url, source)) continue;
        const old = posts.get(url);
        if (!old || (old.published ?? 0) < published) posts.set(url, { title, published });
      }
      if (list.length < 10) break;
    }
  }
  if (!posts.size) throw new Error('职位列表无法解析');
  return posts;
}

const readers = {
  tencent: readTencent,
  alibaba: readAlibaba,
  netease: readNetease,
  bytedance: readBytedance,
  mihoyo: readMihoyo,
  pinduoduo: readPinduoduo,
};

export async function collectHiringCn({ date, signal, now = Date.now(), fetchImpl = fetch } = {}) {
  signal?.throwIfAborted();
  if (!validDay(date)) return null;
  const end = Date.parse(date) + day - beijing;
  if (!Number.isFinite(now) || now < end) return null;
  const sources = boards.map((b) => ({ name: b.name, url: b.url, kind: b.kind, ok: false }));
  const stats = roles.map((name) => ({ name, week: 0, previous: 0, month: 0 }));
  const total = { week: 0, previous: 0, month: 0 };
  const rows = [];
  const queue = sources.filter((s) => readers[s.kind]);
  const deadline = AbortSignal.timeout(36_000);
  async function worker() {
    while (queue.length && !deadline.aborted) {
      signal?.throwIfAborted();
      const source = queue.shift();
      const timeout = AbortSignal.any([deadline, AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]);
      let posts;
      try {
        posts = await readers[source.kind](source, fetchImpl, timeout);
      } catch {
        signal?.throwIfAborted();
        continue;
      }
      source.ok = true;
      for (const [url, job] of posts) {
        const { title, published, snapshot } = job;
        const role = roleOf(title);
        if (!role) continue;
        const counts = stats.find((r) => r.name === role);
        if (snapshot) {
          for (const r of [counts, total]) r.month++;
          rows.push({ role, title, company: source.name, url, date });
          continue;
        }
        if (published < end - 30 * day || published >= end) continue;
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
  return {
    asOf: new Date(now).toISOString(),
    sources: sources.map(({ name, url, ok }) => ({ name, url, ok })),
    roles: stats,
    ...total,
    examples,
  };
}

export function validHiringCn(data, date) {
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
    !sources.length ||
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
      const source = boards.find((b) => b.name === e?.company && sources.find((s) => s.name === b.name && s.ok));
      return (
        source &&
        validJobUrl(e.url, source) &&
        validTitle(e.title) &&
        validDay(e.date) &&
        stats.some((r) => r.name === e.role && r.month > 0) &&
        (!date || (e.date <= date && Date.parse(date) - Date.parse(e.date) < 30 * day))
      );
    }) &&
    new Set(examples.map((e) => e.url)).size === examples.length
  );
}

export function currentHiringCn(data, date) {
  return (
    validHiringCn(data, date) &&
    data.roles.length === roles.length &&
    data.sources.length === boards.length &&
    boards.every((b) => data.sources.some((s) => s.name === b.name && s.url === b.url))
  );
}