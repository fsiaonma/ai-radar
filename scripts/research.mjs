// Run the Topic Agents once from the local news cache.
//   node scripts/research.mjs [--topic <id>] [--force] [--brief] [--offline]
import { runRadar, runResearch } from '../lib/run.mjs';
import { publicDir } from '../lib/store.mjs';
import { loadTopics, researchSummary, seedCognitionDir } from '../lib/cognition/index.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const value = (name) => (args.includes('--' + name) ? args[args.indexOf('--' + name) + 1] : undefined);
const topics = await loadTopics();
const only = value('topic');
if (only && !topics.some((t) => t.id === only)) {
  console.error('没有这个议题。可用的议题：' + topics.map((t) => t.id).join('、'));
  process.exit(1);
}
if (!flag('offline') && !process.env.RADAR_RESEARCH_API_KEY?.trim())
  console.warn('未设置 RADAR_RESEARCH_API_KEY，本次只同步议题配置并重建页面数据，不会调用模型。');
// Research reads the same ranked, de-duplicated items the site shows.
const news = await runRadar({ offline: true });
const result = await runResearch(
  {
    items: news.items,
    out: publicDir,
    seedDir: seedCognitionDir,
    force: flag('force'),
    only,
    offline: flag('offline'),
  },
  flag('brief') ? 'research-brief' : 'topic-research',
);
console.log(researchSummary(result, topics));
if (result.cycle?.results.some((r) => r.outcome === 'failed')) process.exitCode = 1;
