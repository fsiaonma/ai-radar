export { runResearchCycle, failureReason, beijingDay } from './cycle.mjs';
export { runBrief, briefMarkdown, SECTIONS } from './brief.mjs';
export { cognitionSnapshot, writeCognitionFiles, validateCognition, topicMarkdown } from './publish.mjs';
export { loadTopics, loadSettings, loadHumanInput, validateTopic, topicsDir } from './topics.mjs';
export { loadTopicState } from './state.mjs';

import { cp, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Local runs keep their working copy here. Pages builds use .radar/cognition instead.
export const defaultCognitionDir = fileURLToPath(new URL('../../data/cognition', import.meta.url));
export const seedCognitionDir = fileURLToPath(new URL('../../data/cognition-seed', import.meta.url));

const exists = (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

// A new deployment starts from the research shipped with the project instead of from nothing.
export async function bootstrapCognition(dir, seed) {
  if (!seed || (await exists(join(dir, 'manifest.json'))) || !(await exists(join(seed, 'manifest.json'))))
    return false;
  await cp(seed, dir, { recursive: true });
  return true;
}

const LABELS = {
  updated: '认知已更新',
  no_update: '暂无足够证据更新认知',
  failed: '研究失败，状态未变',
  idle: '没有新的相关信息',
  disabled: '未配置研究模型',
  deferred: '排到下一轮',
  budget: '当日 Token 预算已用完',
  backoff: '当日失败次数已达上限',
};

export function researchSummary(result, topics = []) {
  const title = (id) => topics.find((t) => t.id === id)?.title || id;
  const lines = (result?.cycle?.results || []).map(
    (r) =>
      '- ' +
      title(r.topic) +
      '：' +
      (LABELS[r.outcome] || r.outcome) +
      (r.outcome === 'updated' || r.outcome === 'no_update'
        ? '（采纳 ' +
          r.applied +
          ' 项，拦截 ' +
          r.rejected +
          ' 项，新证据 ' +
          r.evidence +
          ' 条，' +
          r.tokens +
          ' tokens）'
        : r.error
          ? '（' + r.error + '）'
          : ''),
  );
  if (!lines.length) lines.push('- 本轮没有到期的议题。');
  const usage = result?.cycle?.usage;
  if (usage) lines.push('', '当日研究用量 ' + usage.tokens + ' tokens，共 ' + usage.runs + ' 轮。');
  if (result?.brief) lines.push('研究简报 ' + result.brief.date + ' 第 ' + result.brief.revision + ' 版。');
  return lines.join('\n');
}
