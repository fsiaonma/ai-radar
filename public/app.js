'use strict';
const $ = (id) => document.getElementById(id);
const root = $('root'),
  reader = $('reader'),
  search = $('query');
const paths = {
  search: 'M20.8 20.8 16 16 M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 0 1 15 0',
  moon: 'M21 13.2A9.2 9.2 0 0 1 10.7 3a9.2 9.2 0 1 0 10.3 10.2Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0',
  bookmark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  next: 'm9 6 6 6-6 6',
  prev: 'm15 6-6 6 6 6',
  down: 'm6 9 6 6 6-6',
  close: 'M6 6 18 18M6 18 18 6',
  external: 'M7 17 17 7M7 7h10v10',
  rss: 'M5 18h.1M3 11q10 0 10 10M3 4q17 0 17 17M6 19a1 1 0 1 0-2 0 1 1 0 1 0 2 0',
  refresh: 'M20 10a8 8 0 0 0-14-3L4 10M4 5v5h5m-5 4a8 8 0 0 0 14 3l2-3m0 5v-5h-5',
  flame:
    'M12 2c0 5-8 8-8 13a8 8 0 1 0 16 0c0-3-2-5-3-6 0 2-1 3-2 3 1-4 0-7-3-10ZM9 19c0-2 2-3 3-5 0 2 3 3 3 5 0 4-6 4-6 0Z',
  activity: 'M2 12h5l3-9 4 18 3-9h5',
  trending: 'M2 17 9 10l4 4 8-9m-6 0h6v6',
  sparkle: 'M10 3Q10 11 2 12Q10 13 10 21Q11 13 19 12Q11 11 10 3ZM19 1V7M16 4H22',
  arrow: 'M3 12H21m-7-7 7 7-7 7',
  filter: 'M4 6h5m4 0h7M4 12h11m4 0h1M4 18h2m4 0h10M9 4v4m6 2v4M7 16v4',
  check: 'm5 12 4 4 10-10',
  clock: 'M12 7v5l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  stack: 'm12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  sort: 'M4 6h10M4 12h7M4 18h5M18 5v14m-3-3 3 3 3-3',
  newspaper: 'M5 19H4a2 2 0 0 1-2-2V8h4m0-5h16v14a2 2 0 0 1-2 2H4a2 2 0 0 0 2-2V3Zm4 4h8m-8 4h8m-8 4h4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  star: 'm12 2 3.1 6.5 7.1 1-5.1 5 .9 7-6-3.3-6.3 3.3 1.2-7-5.1-5 7.1-1Z',
};
function icon(k, n = 18) {
  return (
    '<svg width="' +
    n +
    '" height="' +
    n +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    paths[k] +
    '"/></svg>'
  );
}
function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
function read(k, d) {
  try {
    return JSON.parse(localStorage.getItem('radar:' + k)) ?? d;
  } catch {
    return d;
  }
}
function store(k, v) {
  try {
    localStorage.setItem('radar:' + k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}
let timer;
function toast(msg) {
  if (reader.open) reader.append($('toast'));
  else document.body.append($('toast'));
  $('toast').textContent = msg;
  $('toast').classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}
// Some archives carry a link prompt in place of the actual source excerpt.
function hasSummary(i) {
  return Boolean(i.summary) && !/^点击查看原文[>＞]*$/.test(i.summary);
}
// A version tag from a GitHub releases feed. Its notes are written for maintainers, not readers.
const release = (i) => Boolean(i.version) && !i.curated && /\/releases\/tag\//.test(i.url);
const semver = (i) => String(i.version).match(/(\d+)\.(\d+)\.(\d+)/);
// Patch releases, per-commit builds and single-package tags of a monorepo are routine.
function routine(i) {
  if (!release(i)) return false;
  const v = semver(i);
  return !v || Number(v[3]) > 0 || /@[^/]+@/.test(i.version);
}
// The news list leaves routine releases out. They stay on the project's source page and in search.
const news = (items) => items.filter((i) => !routine(i));
function headline(i) {
  if (!routine(i)) return i.title;
  const version = String(i.version).replace(/^v/, '');
  return i.sourceName + ' 发布 ' + version;
}
// Routine notes are commit subjects run together. Name what they contain instead of pasting them.
function digest(i) {
  if (!routine(i) || !hasSummary(i)) return i.summary;
  const text = i.summary;
  const count = (re) => (text.match(re) || []).length;
  const feats = count(/(?:^|\s)feat(?:\([^)]*\))?!?:/gi);
  const fixes = count(/(?:^|\s)fix(?:\([^)]*\))?!?:/gi);
  const breaking = /breaking changes?|⚠/i.test(text);
  const parts = [feats && feats + ' 项新功能', fixes && fixes + ' 项修复'].filter(Boolean);
  return (
    (breaking ? '含不兼容改动，升级前请看说明。' : '') +
    (parts.length ? '本次更新包括 ' + parts.join('、') + '。' : '本次为常规更新。') +
    '完整改动见发布说明。'
  );
}
const listed = (i) => (release(i) ? digest(i) : i.summary);
let data = window.RADAR;
// Only the local Node server exposes the collector. A Pages deployment can
// live under any path and is always read-only, including a local subpath preview.
const live =
  location.protocol === 'http:' &&
  ['127.0.0.1', 'localhost'].includes(location.hostname) &&
  ['/', '/index.html'].includes(location.pathname);
const mirror = !live && ['http:', 'https:'].includes(location.protocol);
const online = live || mirror;
const mirrorInterval = 5 * 60000;
let mirrorFailed = false;
const DAY = 86400000,
  time = (v) => Date.parse(v?.length === 10 ? v + 'T00:00:00+08:00' : v);
const cn = (t) => new Date(t + 28800000).toISOString();
const day = (t) => cn(t).slice(0, 10);
const date = (t) => cn(t).slice(5, 10).replace('-', ' 月 ') + ' 日';
const stamp = (v) => (v ? cn(time(v)).slice(5, 16).replace('-', '/').replace('T', ' ') : '未采集');
const dated = (i) =>
  i.publishedAt.length === 10 || (['deepseek', 'cursor', 'anthropic'].includes(i.sourceId) && !i.curated)
    ? date(time(i.publishedAt))
    : stamp(i.publishedAt) + (i.version && !i.curated ? ' 更新' : '');
const categories = ['全部', '编程工具', '模型与 API', '开源项目', '研究', '行业动态'];
const images = {
  'claude-code': 'claude-color',
  anthropic: 'anthropic',
  codex: 'openai',
  openai: 'openai',
  deepseek: 'deepseek-color',
  qwen: 'qwen-color',
  cursor: 'cursor',
  'google-ai': 'gemini-color',
  'gemini-cli': 'gemini-color',
  'github-copilot': 'githubcopilot',
  huggingface: 'huggingface-color',
  'aws-ml': 'aws-color',
  'ms-research': 'microsoft-color',
  nvidia: 'nvidia-color',
  kimi: 'kimi-color',
  dify: 'dify-color',
  ollama: 'ollama',
  langchain: 'langchain',
  deepmind: 'google-color',
};
function logo(id, name) {
  const file =
    images[id] ||
    (/^https:\/\/github.com\//.test(data.sources.find((s) => s.id === id)?.url) ? 'github' : '');
  if (file)
    return (
      '<img class="logo ' + (file.includes('color') ? '' : 'mono') + '" alt="" src="logos/' + file + '.svg">'
    );
  return (
    '<span class="letter" style="--tone:' +
    ((id.charCodeAt(0) * 13 + id.length * 21) % 360) +
    '">' +
    esc(name[0]) +
    '</span>'
  );
}
let saved = read('saved', {}),
  follows = new Set(read('follows', [])),
  seen = new Set(read('seen', []));
const previous = read('visit', null);
const firstVisit = Date.now();
store('visit', firstVisit);
const dark = read('dark', false);
function theme(mode) {
  document.documentElement.classList.toggle('dark', mode);
  $('theme').innerHTML = icon(mode ? 'sun' : 'moon', 20);
  $('theme').title = mode ? '切换到浅色' : '切换到深色';
  $('theme').setAttribute('aria-label', $('theme').title);
}
theme(dark);
$('theme').onclick = () => {
  const d = !document.documentElement.classList.contains('dark');
  store('dark', d);
  theme(d);
};
$('lens').innerHTML = icon('search', 17);
let detailId = '';
let route = 'home',
  cat = '全部',
  sort = '推荐',
  filter = '',
  limit = 12,
  page = 0,
  range = 7,
  period = 0,
  busy = false,
  updating = false;
const sourceCount = () => data.sources.filter((s) => s.ok).length;
const isNew = (i) => time(i.firstSeenAt || i.publishedAt) > (previous || firstVisit) && !seen.has(i.id);
function find(id) {
  return data.items.find((i) => i.id === id) || saved[id];
}
function bookmark(i) {
  const yes = !!saved[i.id];
  return (
    '<button class="iconbtn bookmark ' +
    (yes ? 'marked' : '') +
    '" aria-label="' +
    (yes ? '取消收藏' : '收藏') +
    '" title="' +
    (yes ? '取消收藏' : '收藏') +
    '" aria-pressed="' +
    yes +
    '" data-save="' +
    i.id +
    '">' +
    icon('bookmark', 18) +
    '</button>'
  );
}
function source(i) {
  return '<span class="source">' + logo(i.sourceId, i.sourceName) + esc(i.sourceName) + '</span>';
}
function follow(id) {
  const yes = follows.has(id);
  return (
    '<button class="follow ' +
    (yes ? 'on' : '') +
    '" data-follow="' +
    esc(id) +
    '" aria-pressed="' +
    yes +
    '">' +
    (yes ? '已关注' : '＋ 关注') +
    '</button>'
  );
}
function related(i, q) {
  const t = [i.title, i.summary, i.originalTitle, i.sourceName, i.category, ...i.tags]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((part) => t.includes(part));
}
function fresh() {
  const now = time(data.lastSuccess) || Date.now();
  const pool = data.items.filter((i) => time(i.publishedAt) > now - 7 * DAY);
  const recent = news(pool.length >= 3 ? pool : data.items);
  const picks = [];
  const add = (i) => {
    if (i && !picks.some((j) => i.sourceId === j.sourceId)) picks.push(i);
  };
  // Three distinct areas first. Hand-picked covers give way to later news automatically.
  for (const id of ['claude-code', 'deepseek', 'gradium'])
    add(recent.find((i) => i.sourceId === id && i.curated && now - time(i.publishedAt) < 3 * DAY));
  for (const i of [...recent.filter((i) => i.curated || i.ai), ...recent]) {
    add(i);
    if (picks.length >= 9) break;
  }
  return picks;
}
function art(i, k) {
  let label = i.sourceName,
    theme = ['iris', 'mint', 'red', 'aqua', 'clay', 'sea'][k % 6],
    mark = '';
  if (i.sourceId === 'gradium') {
    theme = 'voice';
    label = 'Phonon';
    mark =
      '<span class="wave">' +
      [9, 20, 31, 16, 26, 12].map((v) => '<i style="height:' + v + 'px"></i>').join('') +
      '</span>';
  } else if (i.sourceId === 'deepseek') {
    theme = 'sea';
    label = '';
    mark =
      '<img src="logos/deepseek-color.svg" alt=""><img class="word" src="logos/deepseek-text.svg" alt="DeepSeek">';
  } else {
    if (i.sourceId === 'claude-code') theme = 'clay';
    if (images[i.sourceId]) mark = '<img src="logos/' + images[i.sourceId] + '.svg" alt="">';
  }
  return '<div class="art ' + theme + '"><div class="graphic">' + mark + esc(label) + '</div></div>';
}
function highlights() {
  const picks = fresh(),
    count = Math.min(3, picks.length);
  if (!count) return '';
  const current = data.lastSuccess && Date.now() - time(data.lastSuccess) < DAY;
  const offset = page * (matchMedia('(max-width:700px)').matches ? 1 : 3);
  let cards = '';
  for (let k = 0; k < count; k++) {
    const index = (offset + k) % picks.length,
      i = picks[index];
    cards +=
      '<article class="feature clickable" data-id="' +
      i.id +
      '">' +
      art(i, index) +
      '<div class="copy"><h3><button class="story">' +
      esc(i.title) +
      '</button></h3><div class="meta">' +
      source(i) +
      '<span class="dot"></span>' +
      date(time(i.publishedAt)) +
      bookmark(i) +
      '</div></div></article>';
  }
  return (
    '<section class="featured"><div class="headline"><h1>' +
    icon('sparkle', 24) +
    (current ? '今日精选' : '近期精选') +
    '</h1><span class="calendar">' +
    date(Date.now()) +
    ' · 星期' +
    '日一二三四五六'[new Date(Date.now() + 28800000).getUTCDay()] +
    '</span><div class="switch"><button class="iconbtn" aria-label="上一组精选" data-page="-1">' +
    icon('prev', 17) +
    '</button><button class="iconbtn" aria-label="下一组精选" data-page="1">' +
    icon('next', 17) +
    '</button></div></div><div class="cards">' +
    cards +
    '</div></section>'
  );
}
function tabs() {
  return (
    '<div class="tabs">' +
    categories
      .map(
        (c) => '<button data-cat="' + c + '" class="' + (c === cat ? 'active' : '') + '">' + c + '</button>',
      )
      .join('') +
    '</div>'
  );
}
function story(i) {
  const note = i.ai ? 'AI 摘要' : i.curated ? '精选解读' : i.kind;
  return (
    '<article class="row clickable ' +
    (seen.has(i.id) ? 'read' : '') +
    '" data-id="' +
    i.id +
    '"><div class="meta">' +
    source(i) +
    '<span class="dot"></span><time>' +
    dated(i) +
    '</time><span class="type">' +
    esc(i.category) +
    '</span>' +
    (isNew(i) ? '<span class="new">新</span>' : '') +
    bookmark(i) +
    '</div>' +
    '<h3><button class="story">' +
    esc(headline(i)) +
    '</button></h3>' +
    (hasSummary(i) ? '<p>' + esc(listed(i)) + '</p>' : '') +
    '<div class="details"><span class="score" title="根据实用性、来源、变化程度、时效与佐证评分">' +
    icon('activity', 15) +
    i.score +
    '</span><span class="note">' +
    esc(note) +
    '</span>' +
    '<a class="original" target="_blank" rel="noopener noreferrer" href="' +
    esc(i.url) +
    '">原文' +
    icon('external', 15) +
    '</a></div></article>'
  );
}
function list() {
  let items =
    route === 'saved'
      ? Object.keys(saved).reverse().map(find)
      : filter && data.sources.some((s) => s.id === filter)
        ? data.items.slice()
        : news(data.items);
  const query = search.value.trim();
  // Search covers every release, including the routine ones the news list leaves out.
  if (query && route !== 'saved') items = data.items.slice();
  if (query) items = items.filter((i) => related(i, query));
  if (period) items = items.filter((i) => inPeriod(i, period) && mentions(i, query));
  if (cat !== '全部') items = items.filter((i) => i.category === cat);
  if (filter === 'follow') items = items.filter((i) => follows.has(i.sourceId));
  else if (filter === 'new') items = items.filter(isNew);
  else if (filter === 'cn') items = items.filter((i) => /\p{Script=Han}/u.test(i.title));
  else if (filter) items = items.filter((i) => i.sourceId === filter);
  if (sort === '最新') items.sort((a, b) => time(b.publishedAt) - time(a.publishedAt));
  else
    items.sort(
      (a, b) => b.score - a.score || time(b.publishedAt) - time(a.publishedAt) || a.id.localeCompare(b.id),
    );
  if (route === 'home' && sort === '推荐' && !query && !filter && cat === '全部') {
    const ids = new Set(
      fresh()
        .slice(0, 3)
        .map((i) => i.id),
    );
    const duplicate = items.filter((i) => ids.has(i.id));
    items = items.filter((i) => !ids.has(i.id));
    // Keep features near the top after rotating the carousel, without repeating them in the first screen.
    items.splice(6, 0, ...duplicate);
  }
  return items;
}
function feed() {
  const items = list();
  const opt = route === 'saved' ? ['收藏时间', '最新'] : ['推荐', '最新'];
  const title =
    route === 'saved'
      ? '我的收藏'
      : search.value.trim()
        ? period
          ? '近 ' + period + ' 天'
          : '搜索结果'
        : '资讯动态';
  const newCount = news(data.items).filter(isNew).length;
  const opts = [
    ['', '全部内容'],
    ['cn', '中文标题'],
    ['follow', '已关注'],
    ['new', '上次访问后新增 ' + newCount + ' 条'],
  ];
  const extra = data.sources.find((s) => s.id === filter);
  if (extra) opts.push([extra.id, extra.name]);
  const controls =
    '<label class="select">' +
    icon('filter', 16) +
    '<select id="filter" aria-label="筛选资讯">' +
    opts
      .map(
        ([id, name]) =>
          '<option value="' +
          esc(id) +
          '" ' +
          (id === filter ? 'selected' : '') +
          '>' +
          esc(name) +
          '</option>',
      )
      .join('') +
    '</select>' +
    icon('down', 13) +
    '</label>';
  const more =
    items.length > limit ? '<button class="more" id="more">加载更多 ' + icon('down', 16) + '</button>' : '';
  let empty = '没有找到匹配的资讯',
    hint = '调整筛选条件或换个关键词。',
    link = '<button class="pill" data-clear>清空筛选</button>';
  if (route === 'saved' && !Object.keys(saved).length) {
    empty = '还没有收藏';
    hint = '点击资讯旁的书签，将内容保存在这台设备上。';
    link = '<a class="pill" href="#home">浏览资讯</a>';
  } else if (filter === 'follow' && !follows.size) {
    empty = '还没有关注信息源';
    hint = '从信息源列表选几个你感兴趣的产品。';
    link = '<a class="pill" href="#sources">选择信息源</a>';
  }
  return (
    '<div class="feed"><div class="listhead"><h2>' +
    title +
    '</h2>' +
    (queryActive() ? '<span class="total">' + items.length + ' 条</span>' : '') +
    '<div class="order">' +
    opt
      .map(
        (o, n) =>
          '<button data-sort="' +
          o +
          '" class="' +
          ((sort === '最新') === !!n ? 'active' : '') +
          '">' +
          o +
          '</button>',
      )
      .join('') +
    '</div></div><div class="filters">' +
    tabs() +
    controls +
    '</div>' +
    (items.length
      ? items.slice(0, limit).map(story).join('') + more
      : '<div class="empty">' +
        icon('bookmark', 26) +
        '<h3>' +
        empty +
        '</h3><p>' +
        hint +
        '</p>' +
        link +
        '</div>') +
    '</div>'
  );
}
function queryActive() {
  return search.value.trim() || filter || cat !== '全部' || route === 'saved';
}
function inPeriod(i, days) {
  const end = time(data.lastSuccess) || Date.now();
  return time(i.publishedAt) >= time(day(end)) - (days - 1) * DAY && time(i.publishedAt) <= end;
}
function mentions(i, name) {
  if (!['CLI', 'SDK', 'MCP', 'OCR', 'RAG'].includes(name)) return related(i, name);
  return [i.title, i.summary, i.originalTitle, i.sourceName, ...i.tags]
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .includes(name.toLowerCase());
}
function topics(days) {
  const end = time(data.lastSuccess) || Date.now();
  const start = time(day(end)) - (days - 1) * DAY;
  const periodItems = data.items.filter((i) => time(i.publishedAt) >= start && time(i.publishedAt) <= end);
  const names = [
    'Agent',
    'Claude',
    'OpenAI',
    'Codex',
    'Gemini',
    'Qwen',
    'GPT',
    'Copilot',
    'DeepSeek',
    'MCP',
    'RAG',
    'Cursor',
    'Llama',
    'LangChain',
    '多模态',
    'Dify',
    'OCR',
    'OpenCode',
    'ChatGPT',
    'Vercel',
    'NVIDIA',
    'PyTorch',
    'Hugging Face',
    'Google',
    'Ollama',
    'Anthropic',
    'vLLM',
    '语音',
    '推理',
    'SDK',
    'CLI',
  ];
  return names
    .map((name) => {
      const vals = Array(days).fill(0);
      const items = periodItems.filter((i) => mentions(i, name));
      for (const i of items) vals[Math.floor((time(i.publishedAt) - start) / DAY)]++;
      return { name, vals, count: items.length };
    })
    .filter((t) => t.count)
    .sort((a, b) => b.count - a.count);
}
function chart(vals) {
  const max = Math.max(...vals, 1);
  const points = vals.map((y, i) => [2 + (i * 92) / (vals.length - 1), 26 - (22 * y) / max]);
  let d = 'M' + points[0].join(' ');
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [x, y] = points[i],
      dx = (x - a) / 2;
    d += ' C' + (a + dx) + ' ' + b + ' ' + (x - dx) + ' ' + y + ' ' + x + ' ' + y;
  }
  return (
    '<svg class="sparkline" viewBox="0 0 96 30" aria-label="按日统计 ' +
    vals.join('，') +
    '"><path d="' +
    d +
    ' V30H2Z" fill="currentColor" opacity=".08"/><path d="' +
    d +
    '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
  );
}
function topic(t, n) {
  return (
    '<button class="topic" data-topic="' +
    esc(t.name) +
    '"><b>' +
    String(n + 1).padStart(2, '0') +
    '</b><strong>' +
    esc(t.name) +
    '</strong>' +
    chart(t.vals) +
    '<span>' +
    t.count +
    ' 篇</span></button>'
  );
}
function status() {
  const ok = sourceCount();
  const mode = live ? '本机服务 · 约 30 分钟' : mirror ? 'GitHub Pages · 约 30 分钟' : '离线快照';
  return (
    '<section class="panel collection"><h2>' +
    icon('rss', 18) +
    '采集状态</h2><p><span>更新方式</span><strong>' +
    mode +
    '</strong></p><p><span>成功来源</span><strong>' +
    ok +
    ' / ' +
    data.sources.length +
    '</strong></p><p><span>本轮采集</span><strong>' +
    (data.received ?? 0) +
    ' 条</strong></p><p><span>最近成功</span><strong>' +
    stamp(data.lastSuccess) +
    '</strong></p><a href="#sources">查看全部信息源 ' +
    icon('arrow', 15) +
    '</a></section>'
  );
}
function side() {
  return (
    '<aside>' +
    (route === 'home' && !queryActive() ? reports.preview() : '') +
    '<section class="panel"><div class="listhead"><h2>' +
    icon('trending', 21) +
    '热门话题</h2><span>近 7 日</span></div>' +
    topics(7).slice(0, 6).map(topic).join('') +
    '<a class="full" href="#radar">查看技术雷达 ' +
    icon('arrow', 15) +
    '</a></section>' +
    status() +
    '</aside>'
  );
}
function radar() {
  const ts = topics(range),
    count = ts.length;
  return (
    '<div class="sectiontitle"><h1>技术雷达</h1><div class="order">' +
    [7, 30, 90]
      .map(
        (x) =>
          '<button data-range="' +
          x +
          '" class="' +
          (x === range ? 'active' : '') +
          '">' +
          x +
          ' 天</button>',
      )
      .join('') +
    '</div></div>' +
    '<p class="intro">近 ' +
    range +
    ' 天的资讯中有 ' +
    count +
    ' 个跟踪词出现。曲线表示每天提及该词的本站文章数，未收录时计为 0。点击话题查看相关文章。</p>' +
    '<div class="trends">' +
    ts.map(topic).join('') +
    '</div>'
  );
}
function sources() {
  const ok = sourceCount();
  const subset = data.sources.filter((i) => cat === '全部' || i.category === cat);
  const inf = live
    ? '本机服务运行期间约每 30 分钟采集一次。'
    : mirror
      ? 'GitHub Actions 约每 30 分钟采集一次，完成后发布到 GitHub Pages，排队时可能延迟。页面打开时约每 5 分钟检查新版本。'
      : '当前为本地快照，运行启动脚本可持续更新。';
  return (
    '<div class="sectiontitle"><h1>信息源</h1>' +
    (online
      ? '<button class="pill" data-update ' +
        (busy ? 'disabled' : '') +
        '>' +
        icon('refresh', 15) +
        (live ? (busy ? '采集中…' : '立即采集') : busy ? '检查中…' : '检查更新') +
        '</button>'
      : '') +
    '</div><p class="intro">' +
    inf +
    (mirrorFailed ? '暂时无法读取最新版本，当前保留上次数据。' : '') +
    '最近成功采集于 ' +
    stamp(data.lastSuccess) +
    '。最近一次检查于 ' +
    stamp(data.lastAttempt) +
    '，' +
    ok +
    ' / ' +
    data.sources.length +
    ' 个来源成功响应。采集失败时保留历史内容。</p>' +
    tabs() +
    '<div class="sources">' +
    subset
      .map(
        (s) =>
          '<article class="sourceitem"><div class="meta">' +
          source({ sourceId: s.id, sourceName: s.name }) +
          follow(s.id) +
          '</div><p class="muted">' +
          esc(s.category) +
          ' · ' +
          esc(s.kind) +
          '</p><div class="meta"><span class="health ' +
          (s.ok ? '' : 'error') +
          '">' +
          (s.ok ? '已连接 · ' + s.count + ' 条' : esc(s.error || '尚未检查')) +
          '</span><a class="original" href="' +
          esc(s.url) +
          '" target="_blank" rel="noopener noreferrer">官网' +
          icon('external', 15) +
          '</a></div><button class="timeline" data-source="' +
          s.id +
          '">查看更新记录 ' +
          icon('arrow', 15) +
          '</button></article>',
      )
      .join('') +
    '</div>'
  );
}
function screen() {
  document.querySelectorAll('nav a').forEach((a) => {
    const on = a.hash === '#' + (route === 'topic' ? 'insight' : route);
    a.classList.toggle('current', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const h = route === 'home' && !search.value.trim() && !filter;
  const count = news(data.items).filter(isNew).length;
  const changes =
    route === 'home' && !queryActive() && count
      ? '<button class="changes" data-new>上次访问后新增 ' +
        count +
        ' 条资讯 ' +
        icon('arrow', 16) +
        '</button>'
      : '';
  const updated = online
    ? busy
      ? live
        ? '正在更新'
        : '检查更新中'
      : data.lastSuccess
        ? '更新于 ' + stamp(data.lastSuccess)
        : '尚未采集'
    : '快照 ' + stamp(data.lastSuccess);
  const sync =
    '<button class="sync" ' +
    (online ? 'data-update' : 'data-about') +
    (busy ? ' disabled' : '') +
    ' title="' +
    (live ? '重新采集' : mirror ? '检查 GitHub Pages 更新' : '查看采集状态') +
    '"><span class="led ' +
    (!online ||
    mirrorFailed ||
    !sourceCount() ||
    !data.lastSuccess ||
    Date.now() - time(data.lastSuccess) > DAY
      ? 'off'
      : '') +
    '"></span>' +
    updated +
    (online ? icon('refresh', 14) : '') +
    '</button>';
  const study =
    route === 'insight'
      ? cognition.home()
      : route === 'topic'
        ? cognition.topic(detailId)
        : route === 'brief'
          ? cognition.brief(detailId)
          : '';
  root.innerHTML =
    study ||
    (route === 'daily'
      ? reports.daily()
      : route === 'trending'
        ? reports.trending()
        : route === 'radar'
          ? radar()
          : route === 'sources'
            ? sources()
            : (h ? highlights().replace('<div class="switch">', sync + '<div class="switch">') : '') +
              changes +
              '<div class="layout">' +
              feed() +
              side() +
              '</div>');
  const tab = root.querySelector('.tabs .active');
  if (tab)
    tab.parentElement.scrollLeft = Math.max(
      0,
      tab.getBoundingClientRect().right - tab.parentElement.getBoundingClientRect().right + 16,
    );
  const sel = $('filter');
  if (sel)
    sel.style.width = Math.min(155, Math.max(53, sel.options[sel.selectedIndex].text.length * 13 + 5)) + 'px';
}
function detail(i) {
  if (!i) return;
  seen.add(i.id);
  store('seen', [...seen].slice(-5000));
  document.querySelector('[data-id="' + i.id + '"].row')?.classList.add('read');
  const others = data.items
    .filter((j) => j.id !== i.id && j.sourceId === i.sourceId)
    .sort((a, b) => time(b.publishedAt) - time(a.publishedAt))
    .slice(0, 4);
  const followable = data.sources.some((s) => s.id === i.sourceId);
  if (reader.contains($('toast'))) document.body.append($('toast'));
  reader.innerHTML =
    '<div class="readerbar">' +
    source(i) +
    (followable ? follow(i.sourceId) : '') +
    bookmark(i) +
    '<button class="iconbtn" aria-label="关闭" data-close>' +
    icon('close', 20) +
    '</button></div><div class="bodycopy">' +
    '<div class="meta">' +
    esc(i.category) +
    ' · ' +
    esc(i.kind) +
    ' · ' +
    esc(
      i.publishedAt.length === 10 ? i.publishedAt : cn(time(i.publishedAt)).slice(0, 16).replace('T', ' '),
    ) +
    (i.version && !i.curated ? ' 更新' : '') +
    '</div>' +
    '<h2 id="article-title">' +
    esc(headline(i)) +
    '</h2>' +
    (headline(i) !== i.title ? '<p class="meta">' + esc(i.title) + '</p>' : '') +
    '<div class="keywords">'
    i.tags.map((t) => '<button data-topic="' + esc(t) + '"># ' + esc(t) + '</button>').join('') +
    '</div>' +
    (hasSummary(i)
      ? '<h3>' +
        (i.ai ? 'AI 摘要' : i.curated ? '发生了什么' : release(i) ? '更新内容' : '原文摘录') +
        '</h3><p>' +
        esc(listed(i)) +
        '</p>' +
        (listed(i) !== i.summary
          ? '<details><summary>查看原始更新说明</summary><p>' + esc(i.summary) + '</p></details>'
          : '')
      : '<p>此来源没有提供可用摘要，详情请查看原文。</p>') +
    (i.impact
      ? '<div class="take"><h3>对开发者的影响</h3><p>' +
        esc(i.impact) +
        '</p><h3>建议尝试</h3><p>' +
        esc(i.action) +
        '</p></div>'
      : '') +
    (i.ai
      ? '<details><summary>查看原始摘录</summary><p>' +
        esc(i.originalTitle) +
        '<br>' +
        esc(i.originalSummary) +
        '</p></details>'
      : '') +
    '<h3>原始来源</h3>' +
    i.sources
      .map(
        (s) =>
          '<a class="ref" href="' +
          esc(s.url) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(s.sourceName) +
          ' · ' +
          esc(new URL(s.url).hostname) +
          icon('external', 17) +
          '</a>',
      )
      .join('') +
    '<details><summary>推荐分 ' +
    i.score +
    ' · 评分依据</summary><p>按开发实用性、来源类型、变化程度、时效、补充证据分别计入最高 30、25、20、15、10 分。旧内容与小补丁降权。推荐分仅供排序，不能代表事实可信度或全网人气。</p></details>' +
    (others.length
      ? '<h3>同一来源的其他更新</h3>' +
        others
          .map(
            (j) =>
              '<button class="related" data-id="' +
              j.id +
              '"><span>' +
              date(time(j.publishedAt)) +
              '</span>' +
              esc(j.title) +
              '</button>',
          )
          .join('')
      : '') +
    '</div>';
  if (!reader.open) reader.showModal();
  reader.scrollTop = 0;
  reader.querySelector('[data-close]').focus({ preventScroll: true });
}
function reset() {
  cat = '全部';
  sort = '推荐';
  filter = '';
  limit = 12;
  page = 0;
  period = 0;
}
function jump(hash) {
  if (reader.open) reader.close();
  // Some file: readers block History API writes. A fragment change still fires hashchange.
  if (location.protocol === 'file:') {
    if (location.hash !== hash) location.hash = hash;
    else navigate();
    return;
  }
  history.pushState(null, '', hash);
  navigate();
}
function navigate() {
  if (reader.open) reader.close();
  reset();
  const [section, param, days] = location.hash.slice(1).split('/');
  let value = '';
  try {
    value = decodeURIComponent(param || '');
  } catch {}
  search.value = section === 'find' ? value : '';
  if (section === 'find' && [7, 30, 90].includes(Number(days))) period = Number(days);
  // Cognition is the landing view; the news feed stays one tap away.
  route = ['home', 'sources', 'saved', 'radar', 'daily', 'trending', 'insight', 'topic', 'brief'].includes(section)
    ? section
    : section || !cognition.available()
      ? 'home'
      : 'insight';
  detailId = value;
  reports.navigate(route, value);
  if (section === 'source' && data.sources.some((s) => s.id === value)) {
    filter = value;
    sort = '最新';
  }
  if (section === 'new') {
    filter = 'new';
    sort = '最新';
  }
  screen();
  if (
    ((section === 'daily' && ['career', 'roles', 'stories'].includes(days)) || section === 'topic') &&
    /^[a-z]+$/.test(days || '') &&
    $(days)
  ) {
    $(days).scrollIntoView({ block: 'start' });
  } else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', navigate);
document.addEventListener('click', (e) => {
  const target = e.target.closest('button,a,[data-id]');
  if (!target) {
    if (e.target === reader) {
      const r = reader.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        reader.close();
    }
    return;
  }
  if (target.tagName === 'A') {
    if (target.hash && target.getAttribute('href') === location.hash) navigate();
    return;
  }
  const d = target.dataset;
  if (d.projects) {
    reports.filter(d.projects);
    screen();
    root.querySelector('[data-projects="' + d.projects + '"]')?.focus({ preventScroll: true });
    return;
  }
  if ('close' in d) {
    reader.close();
    return;
  }
  if (d.save) {
    const i = find(d.save),
      adding = !saved[d.save];
    if (adding) saved[i.id] = i;
    else delete saved[i.id];
    if (!store('saved', saved)) toast('浏览器本地存储不可用，本次更改仅当前页面有效');
    else toast(adding ? '已添加到我的收藏' : '已取消收藏');
    document.querySelectorAll('[data-save="' + i.id + '"]').forEach((b) => (b.outerHTML = bookmark(i)));
    if (reader.open) reader.querySelector('[data-save]')?.focus({ preventScroll: true });
    if (route === 'saved') screen();
    return;
  }
  if (d.follow) {
    if (follows.has(d.follow)) follows.delete(d.follow);
    else follows.add(d.follow);
    const ok = store('follows', [...follows]);
    toast(
      !ok ? '关注仅当前页面有效' : follows.has(d.follow) ? '已关注，可在首页筛选「已关注」' : '已取消关注',
    );
    document
      .querySelectorAll('[data-follow="' + d.follow + '"]')
      .forEach((b) => (b.outerHTML = follow(d.follow)));
    if (filter === 'follow') screen();
    return;
  }
  if ('page' in d) {
    const picks = fresh(),
      step = matchMedia('(max-width:700px)').matches ? 1 : 3;
    const pages = Math.ceil(picks.length / step);
    page = (page + Number(d.page) + pages) % pages;
    screen();
    document.querySelector('[data-page="' + d.page + '"]')?.focus({ preventScroll: true });
    return;
  }
  if (d.topic)
    return jump(
      '#find/' +
        encodeURIComponent(d.topic) +
        (target.classList.contains('topic') ? '/' + (route === 'radar' ? range : 7) : ''),
    );
  if (d.source) return jump('#source/' + encodeURIComponent(d.source));
  if ('new' in d) return jump('#new');
  if ('about' in d) return jump('#sources');
  if ('update' in d) {
    void update();
    return;
  }
  if ('clear' in d) {
    jump('#' + route);
    return;
  }
  if (d.cat) {
    cat = d.cat;
    limit = 12;
    screen();
    return;
  }
  if (d.sort) {
    sort = d.sort;
    limit = 12;
    screen();
    return;
  }
  if (d.range) {
    range = Number(d.range);
    screen();
    return;
  }
  if (target.id === 'more') {
    limit += 12;
    screen();
    return;
  }
  const article = target.closest('[data-id]');
  if (article) detail(find(article.dataset.id));
});
root.addEventListener('change', (e) => {
  if (e.target.id === 'edition' || e.target.id === 'observation') {
    jump('#' + route + (e.target.value ? '/' + encodeURIComponent(e.target.value) : ''));
    return;
  }
  if (e.target.id === 'projectSort' || e.target.id === 'projectLang') {
    reports.select(e.target.id, e.target.value);
    screen();
    $(e.target.id)?.focus({ preventScroll: true });
    return;
  }
  if (e.target.id === 'filter') {
    filter = e.target.value;
    limit = 12;
    screen();
  }
});
search.addEventListener('input', () => {
  reset();
  if (route !== 'saved') route = 'home';
  const hash = route === 'saved' ? '#saved' : search.value ? '#find/' + encodeURIComponent(search.value) : '#home';
  try {
    history.replaceState(null, '', hash);
  } catch (error) {
    if (location.protocol !== 'file:' || error.name !== 'SecurityError') throw error;
    // Keep search usable in offline readers that forbid changing the URL.
  }
  screen();
  window.scrollTo(0, 0);
});
document.addEventListener('keydown', (e) => {
  if (reader.open) return;
  if (e.key === '/' && document.activeElement !== search) {
    e.preventDefault();
    search.focus();
  }
  if (e.key === 'Escape' && document.activeElement === search) {
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.blur();
  }
});
async function request(url, opt) {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000), ...opt });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || '更新失败');
  return result;
}
function validSnapshot(next) {
  const text = (s) => typeof s === 'string' && s.length > 0;
  const strings = (row, keys) => keys.every((key) => row[key] == null || typeof row[key] === 'string');
  const id = (s) => text(s) && /^[a-zA-Z0-9_-]+$/.test(s) && !(s in Object.prototype);
  const timestamp = (s) => text(s) && /^\d{4}-\d\d-\d\d(?:T|$)/.test(s) && Number.isFinite(time(s));
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  const link = (s) => {
    if (!text(s) || !/^https?:\/\//i.test(s)) return false;
    try {
      const u = new URL(s);
      return !u.username && !u.password;
    } catch {
      return false;
    }
  };
  const records = (a) => Array.isArray(a) && a.length > 0;
  return (
    timestamp(next?.lastAttempt) &&
    reports.valid(next) &&
    timestamp(next.lastSuccess) &&
    count(next.received) &&
    records(next.sources) &&
    next.sources.every(
      (s) =>
        id(s?.id) &&
        text(s.name) &&
        link(s.url) &&
        (!s.ok || count(s.count)) &&
        strings(s, ['category', 'kind', 'error']),
    ) &&
    records(next.items) &&
    next.items.every(
      (i) =>
        id(i?.id) &&
        id(i.sourceId) &&
        text(i.title) &&
        text(i.sourceName) &&
        timestamp(i.publishedAt) &&
        link(i.url) &&
        count(i.score) &&
        i.score <= 99 &&
        strings(i, [
          'category',
          'kind',
          'summary',
          'firstSeenAt',
          'originalTitle',
          'originalSummary',
          'impact',
          'action',
        ]) &&
        Array.isArray(i.tags) &&
        i.tags.every(text) &&
        records(i.sources) &&
        i.sources.every((s) => text(s?.sourceName) && link(s.url)),
    )
  );
}
let lastCheck = 0;
// Research is published with the same build, so it is refreshed alongside the news snapshot.
async function checkCognition() {
  try {
    const next = await request('cognition.json', {
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    return cognition.update(next) && ['insight', 'topic', 'brief'].includes(route);
  } catch {
    return false;
  }
}
async function checkMirror(manual = false) {
  if (!mirror || updating || document.hidden) return;
  lastCheck = Date.now();
  updating = true;
  const wasFailed = mirrorFailed;
  if (manual) {
    busy = true;
    screen();
  }
  let changed = false;
  try {
    const next = await request('latest.json', {
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    // A CDN may briefly serve an older build than the initial snapshot.js.
    if (
      !validSnapshot(next) ||
      time(next.lastAttempt) < time(data.lastAttempt) ||
      time(next.lastSuccess) < time(data.lastSuccess)
    )
      throw new Error();
    mirrorFailed = false;
    changed = next.lastAttempt !== data.lastAttempt || JSON.stringify(next) !== JSON.stringify(data);
    if (changed) data = window.RADAR = next;
    // Redraw only when nothing is being read: an open quotation would otherwise snap shut.
    if ((await checkCognition()) && !root.querySelector('details[open]')) changed = true;
    if (manual)
      toast(changed ? '已同步最新版本，最近成功采集于 ' + stamp(data.lastSuccess) : '当前已是最新发布版本');
  } catch {
    mirrorFailed = true;
    if (manual) toast('暂时无法检查更新，继续显示上次数据');
  } finally {
    busy = updating = false;
    if (manual || changed || wasFailed !== mirrorFailed) screen();
  }
}
async function update() {
  if (mirror) return checkMirror(true);
  if (busy || !live || updating) return;
  try {
    await request('api/refresh', { method: 'POST', headers: { 'X-Radar': '1' } });
    busy = true;
    screen();
    toast('正在检查信息源，可继续阅读');
    poll(2000);
  } catch (e) {
    toast(e.message || '本地服务暂时不可用');
  }
}
let watcher;
function poll(delay = 45000) {
  clearTimeout(watcher);
  watcher = setTimeout(async () => {
    if (document.hidden || updating) return poll(5000);
    updating = true;
    try {
      const state = await request('api/status');
      const changed = state.lastAttempt !== data.lastAttempt;
      if (changed) data = await request('api/news');
      if (changed || busy !== state.busy) {
        busy = state.busy;
        screen();
        if (changed) toast('采集结束，' + sourceCount() + ' 个来源响应，收到 ' + data.received + ' 条记录');
        else if (!busy) toast('此次采集未完成，保留上次数据');
      }
    } catch {
      if (busy) {
        busy = false;
        screen();
        toast('服务连接中断，保留上次数据');
      }
    } finally {
      updating = false;
      poll(busy ? 2200 : 45000);
    }
  }, delay);
}
reader.addEventListener('close', () => {
  if (reader.contains($('toast'))) {
    $('toast').classList.remove('show');
    document.body.append($('toast'));
  }
});
navigate();
if (live) poll(1000);
if (mirror) {
  void checkMirror();
  setInterval(() => void checkMirror(), mirrorInterval);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastCheck >= mirrorInterval) void checkMirror();
  });
}
