import { runRadar } from './lib/run.mjs';
const offline = process.argv.includes('--offline');
const task = process.argv.includes('--daily') ? 'daily-report'
  : process.argv.includes('--trending') ? 'github-trending' : 'collect-news';
const s = await runRadar({ offline }, task);
if (task === 'daily-report') {
  const latest = s.daily[0];
  console.log(latest ? latest.date + (latest.analysis ? ' · 已有程序员指南' : ' · 基础日报') : '暂无可出刊的资讯。');
} else if (task === 'github-trending') {
  console.log('开源热榜', s.trending?.lastSuccess, s.trending?.error || '');
  if (s.trending?.error) process.exitCode = 1;
}
const good = s.sources.filter((x) => x.ok).length;
console.log(
  '最近采集',
  s.lastAttempt,
  '· 来源成功',
  good + '/' + s.sources.length,
  '· 采集',
  s.received,
  '· 归档',
  s.items.length,
  '· 精选',
  s.items.filter((i) => i.curated).length,
);
for (const i of s.sources) if (i.ok === false) console.log(i.name, i.error);
if (task === 'collect-news' && !offline && !good) process.exitCode = 1;
