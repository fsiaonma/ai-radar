import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Headlines and excerpts are untrusted text, never Markdown or inline HTML.
function plain(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]~|]/g, '\\$&')
    .replace(/^[-#+=]/, '\\$&')
    .replace(/^(\d+)([.)])(?= )/, '$1\\$2');
}

function articleURL(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('日报原文链接无效');
  return url.href.replace(/[()\\]/g, (c) => '%' + c.charCodeAt(0).toString(16)).replaceAll('&', '&amp;');
}

function issueFile(issue) {
  const { date, generatedAt, total, sourceCount, stories } = issue;
  if (
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new Error('日报日期无效');

  const generated = new Date(Date.parse(generatedAt) + 8 * 3600_000)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ');
  const month = date.slice(0, 7);
  const path = `${month}/ai-news-${date}.md`;
  const blocks = [
    `# AI 行业日报 · ${date}`,
    `本期从 ${Number(sourceCount)} 个来源的 ${Number(total)} 条资讯中精选 ${stories.length} 条。`,
    plain(issue.overview),
  ];
  for (const [i, story] of stories.entries()) {
    blocks.push(
      `## ${i + 1}. ${plain(story.title)}`,
      plain(story.summary),
      `${plain(story.category)} · ${date} · [${plain(story.sourceName)} 原文](${articleURL(story.url)})`,
    );
  }
  blocks.push('---', `生成于 ${generated}（北京时间）`);
  return {
    month,
    path,
    body: blocks.filter(Boolean).join('\n\n') + '\n',
    entry: `- [${date} · ${plain(issue.headline)}](${path})`,
  };
}

export async function writeDailyFiles(out, daily = []) {
  if (!daily.length) return;
  const root = join(out, 'news');
  const files = daily.map(issueFile).sort((a, b) => b.path.localeCompare(a.path));
  for (const file of files) {
    await mkdir(join(root, file.month), { recursive: true });
    await writeFile(join(root, file.path), file.body);
  }
  await writeFile(
    join(root, 'index.md'),
    '# AI 行业日报归档\n\n' + files.map((f) => f.entry).join('\n') + '\n',
  );
}
