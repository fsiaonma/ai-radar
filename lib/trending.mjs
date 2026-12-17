const feed = 'https://github.com/trending?since=daily';
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

function plain(html = '') {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z]+);/gi, (ref, key) => {
      if (key[0] !== '#') return Object.hasOwn(entities, key) ? entities[key] : ref;
      const code = /^#x/i.test(key) ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function count(value) {
  if (!/^([0-9]+|[0-9]{1,3}(,[0-9]{3})+)$/.test(value)) return null;
  const n = Number(value.replaceAll(',', ''));
  return Number.isSafeInteger(n) ? n : null;
}

// A local keyword filter only. The rank and star counts always come from the daily chart.
const aiPattern =
  /\b(ai|agents?|agentic|artificial intelligence|machine learning|deep learning|neural networks?|foundation models?|language models?|llms?|vlms?|rag|mcp|transformers?|diffusion models?|gpt\d*|openai|anthropic|claude|codex|gemini|deepseek|qwen|llama|pytorch|huggingface|copilot|chatbots?)\b|人工智能|大模型|语言模型|机器学习|深度学习|神经网络|智能体|多模态/i;

function parseChart(html, baseline) {
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const cards = clean.split(/<article\b[^>]*>/i).slice(1);
  const seen = new Set();
  const items = [];
  // Reject a broken page as a unit. Skipping malformed cards would shift the remaining ranks.
  for (const card of cards) {
    const body = card.split(/<\/article>/i, 1)[0];
    if (body === card) return null;
    const heading = body.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1];
    const name = heading?.match(
      /<a\b[^>]*\shref=["'](?:https:\/\/github\.com)?\/([a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100})["']/i,
    )?.[1];
    if (!name || /\/\.{1,2}$/.test(name) || seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    const starsLink = [...body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].find(([, attrs]) => {
      const path = attrs.match(/\shref=["'](?:https:\/\/github\.com)?([^"']+)["']/i)?.[1];
      return path === '/' + name + '/stargazers';
    });
    if (!starsLink) return null;
    const stats = body.slice(starsLink.index + starsLink[0].length);
    const stars = count(plain(starsLink[2]));
    const todayStars = count(stats.match(/>\s*([\d,]+)\s+stars?\s+today\s*<\/span>/i)?.[1]);
    if (stars === null || todayStars === null) return null;
    const description = plain(body.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1]);
    const language = plain(
      body.match(/<span\b[^>]*\sitemprop=["']programmingLanguage["'][^>]*>([^<]*)/i)?.[1],
    );
    const old = baseline.get(name.toLowerCase());
    items.push({
      name,
      url: 'https://github.com/' + name,
      description: [...description].slice(0, 500).join(''),
      language: [...language].slice(0, 50).join(''),
      stars,
      todayStars,
      delta: old ? stars - old.stars : null,
      rank: items.length + 1,
      previousRank: old?.rank ?? null,
      ai: aiPattern.test((name + ' ' + description).replaceAll('_', ' ')),
    });
  }
  return items.length ? items : null;
}

export async function updateTrending({ previous, now = Date.now(), fetchImpl = fetch, signal: parent } = {}) {
  const checkedAt = new Date(now).toISOString();
  const fail = (error) => ({
    checkedAt,
    lastSuccess: previous?.lastSuccess ?? null,
    previousAt: previous?.previousAt ?? null,
    error,
    items: previous?.items ?? [],
  });
  const deadline = AbortSignal.timeout(10_000);
  const signal = parent ? AbortSignal.any([parent, deadline]) : deadline;
  try {
    const response = await fetchImpl(feed, {
      signal,
      redirect: 'error',
      headers: {
        'user-agent': 'AI-Radar/1.0 (+Trending reader)',
        accept: 'text/html',
        'accept-language': 'en',
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      return fail('GitHub 请求失败（HTTP ' + response.status + '）');
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > 2_000_000) return fail('GitHub 榜单响应过大');
      chunks.push(chunk);
    }
    // Compare successful observations only, including when a previous check failed.
    const previousAt = previous?.lastSuccess ?? null;
    const baseline = new Map((previous?.items ?? []).map((i) => [i.name.toLowerCase(), i]));
    const items = parseChart(Buffer.concat(chunks).toString('utf8'), baseline);
    if (!items) return fail('GitHub 榜单数据不完整');
    return { checkedAt, lastSuccess: checkedAt, previousAt, error: null, items };
  } catch (error) {
    return fail(signal.aborted || error?.name === 'TimeoutError' ? 'GitHub 请求超时' : 'GitHub 请求失败');
  }
}
