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

function beijingTime(value) {
  return new Date(Date.parse(value) + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
}

function citations(stories) {
  const sources = new Map(
    stories.map((story, i) => [
      story.id,
      `[原文 ${String(i + 1).padStart(2, '0')}](${articleURL(story.url)})`,
    ]),
  );
  return (ids) =>
    sources.size === stories.length && Array.isArray(ids) && ids.length && ids.every((id) => sources.has(id))
      ? ids.map((id) => sources.get(id)).join(' ')
      : '';
}

function careerBlocks({ analysis, stories, reviewedAt }) {
  const career = analysis?.career;
  if (!career || !Number.isFinite(Date.parse(analysis.generatedAt))) return [];
  const links = citations(stories);
  const { outlook, skills, plan, refs, roles } = career;
  if (
    !outlook || !skills || !plan || !links(refs) ||
    !Array.isArray(roles) || !roles.length ||
    !roles.every((r) => r?.name && r.impact && r.project && links(r.refs))
  )
    return [];
  return [
    `AI 解读 · ${beijingTime(analysis.generatedAt)}（北京时间）`,
    Number.isFinite(Date.parse(reviewedAt)) && `校订于 ${beijingTime(reviewedAt)}（北京时间）`,
    `${plain(outlook)} ${links(refs)}`,
    `**技能取舍**　${plain(skills)} ${links(refs)}`,
    `**求职行动**　${plain(plan)} ${links(refs)}`,
    '### 各岗位的影响与实践建议',
    [
      '| 岗位 | 工作变化 | 可以展示的项目 | 依据 |',
      '| --- | --- | --- | --- |',
      ...roles.map((r) => `| ${plain(r.name)} | ${plain(r.impact)} | ${plain(r.project)} | ${links(r.refs)} |`),
    ].join('\n'),
  ];
}

function boardLink(label, url) {
  // Restrict links to known public recruiting sites.
  const ok =
    /^https:\/\/jobs\.ashbyhq\.com\/[\w-]+(?:\/[\w-]+)?\/?$/.test(url) ||
    /^https:\/\/(?:careers\.tencent\.com|talent\.alibaba\.com|hr\.163\.com|jobs\.bytedance\.com)\//.test(url) ||
    /^https:\/\/(?:careers\.tencent\.com|talent\.alibaba\.com|hr\.163\.com|jobs\.bytedance\.com)$/.test(url);
  return ok ? `[${plain(label)}](${articleURL(url)})` : plain(label);
}

function hiringCnBlocks({ hiringCn, date }) {
  const heading = '### 国内科技公司在招公告样本';
  const ok = hiringCn?.sources?.filter((s) => s.ok);
  if (!ok?.length) return [heading, '本期未取得有效招聘样本。'];
  const failed = hiringCn.sources.filter((s) => !s.ok);
  const row = (label, r) => `| ${label} | ${plain(r.week)} | ${plain(r.previous)} | ${plain(r.month)} |`;
  return [
    heading,
    `采集于 ${beijingTime(hiringCn.asOf)}（北京时间），成功读取 ${ok.length} 家企业的公开招聘页。`,
    `仅统计采集时仍在招、可按标题归类的社招公告。按最近一次更新日期分组，统计窗口截至北京时间 ${date}。近 30 天包含近 7 天。样本不能代表国内全行业就业市场，也不能用于推算新增就业人数。`,
    [
      '| 岗位 | 近 7 天 | 此前 7 天 | 近 30 天 |',
      '| --- | ---: | ---: | ---: |',
      ...hiringCn.roles.map((r) => row(plain(r.name), r)),
      row('**合计**', hiringCn),
    ].join('\n'),
    `**样本来源**　${ok.map((s) => boardLink(s.name, s.url)).join('、')}`,
    failed.length > 0 && `**未计入**　${failed.map((s) => plain(s.name)).join('、')} 的招聘数据暂不可用。`,
    hiringCn.examples.length > 0 && '#### 职位示例',
    hiringCn.examples.map((e) =>
      `- ${plain(e.date)} · ${plain(e.role)} · ${plain(e.company)} · ${boardLink(e.title, e.url)}`
    ).join('\n'),
  ];
}

function hiringBlocks({ hiring, date }) {
  const heading = '### 海外科技公司在招公告样本';
  const ok = hiring?.sources?.filter((s) => s.ok);
  if (!ok?.length) return [heading, '本期未取得有效招聘样本。'];
  const failed = hiring.sources.filter((s) => !s.ok);
  const row = (label, r) => `| ${label} | ${plain(r.week)} | ${plain(r.previous)} | ${plain(r.month)} |`;
  return [
    heading,
    `采集于 ${beijingTime(hiring.asOf)}（北京时间），成功读取 ${ok.length} 家企业的公开招聘页。`,
    `仅统计采集时仍在招、可按标题归类的公告。按最近一次发布日期分组，统计窗口截至北京时间 ${date}。近 30 天包含近 7 天，也可能包含重发公告。样本不能代表中国就业市场，也不能用于推算新增就业人数。`,
    [
      '| 岗位 | 近 7 天 | 此前 7 天 | 近 30 天 |',
      '| --- | ---: | ---: | ---: |',
      ...hiring.roles.map((r) => row(plain(r.name), r)),
      row('**合计**', hiring),
    ].join('\n'),
    `**样本来源**　${ok.map((s) => boardLink(s.name, s.url)).join('、')}`,
    failed.length > 0 && `**未计入**　${failed.map((s) => plain(s.name)).join('、')} 的招聘数据暂不可用。`,
    hiring.examples.length > 0 && '#### 职位示例',
    hiring.examples.map((e) =>
      `- ${plain(e.date)} · ${plain(e.role)} · ${plain(e.company)} · ${boardLink(e.title, e.url)}`
    ).join('\n'),
  ];
}

function marketBlocks({ market }) {
  const heading = '### 美国软件开发在招职位指数';
  const { dates, values } = market ?? {};
  if (dates?.length !== 31 || values?.length !== 31 || !values.every(Number.isFinite))
    return [heading, '本期暂无完整的指数数据。'];
  const current = values.at(-1);
  const delta = (days) => {
    const points = current - values.at(-1 - days);
    return (points > 0 ? '+' : '') + points.toFixed(2);
  };
  return [
    heading,
    `统计截至 ${plain(dates.at(-1))}，数据按周更新，可能滞后。指数经季节调整并采用过去 7 天的移动平均值，以 2020-02-01 为 100。`,
    [
      '| 最新指数 | 较 7 天前（点） | 较 30 天前（点） |',
      '| ---: | ---: | ---: |',
      `| ${current.toFixed(2)} | ${delta(7)} | ${delta(30)} |`,
    ].join('\n'),
    '数据节选自 [Indeed Hiring Lab 美国分行业数据](https://github.com/hiring-lab/job_postings_tracker/blob/master/US/job_postings_by_sector_US.csv)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），由 AI Radar 计算指数点差。',
  ];
}

function employmentBlocks(issue) {
  const career = careerBlocks(issue);
  if (!career.length && !issue.hiring && !issue.hiringCn && !issue.market) return [];
  return [
    '## 程序员就业趋势',
    issue.employmentReading && '**招聘数据速读**　' + plain(issue.employmentReading),
    ...career,
    ...hiringBlocks(issue),
    ...hiringCnBlocks(issue),
    ...marketBlocks(issue),
    '---',
  ];
}

function guideBlocks({ analysis, stories }) {
  if (
    !analysis?.summary ||
    !Number.isFinite(Date.parse(analysis.generatedAt)) ||
    !Array.isArray(analysis.actions)
  )
    return [];
  const { actions, refs, summary, watch } = analysis;
  const links = citations(stories);
  if (
    !links(refs) ||
    !actions.length ||
    actions.length > 3 ||
    !actions.every((item) => item?.audience && item.action && item.verify && links(item.refs))
  )
    return [];
  return [
    '## 程序员指南',
    `AI 解读 · ${beijingTime(analysis.generatedAt)}（北京时间）`,
    '解读基于资讯摘录，具体版本和适用范围请核对原文。',
    `${plain(summary)} ${links(refs)}`,
    ...actions.flatMap((item) => [
      `### ${plain(item.audience)}`,
      `${plain(item.action)} ${links(item.refs)}`,
      `**验收标准** ${plain(item.verify)}`,
    ]),
    watch && `**暂时观望** ${plain(watch)}`,
    '---',
  ];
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

  const generated = beijingTime(generatedAt);
  const month = date.slice(0, 7);
  const path = `${month}/ai-news-${date}.md`;
  const blocks = [
    `# AI 行业日报 · ${date}`,
    `本期从 ${Number(sourceCount)} 个来源的 ${Number(total)} 条资讯中精选 ${stories.length} 条。`,
    plain(issue.overview),
    ...employmentBlocks(issue),
    ...guideBlocks(issue),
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
