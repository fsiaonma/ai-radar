import { build } from './lib/store.mjs';
const offline = process.argv.includes('--offline');
const s = await build({ offline });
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
if (!offline && !good) process.exitCode = 1;
