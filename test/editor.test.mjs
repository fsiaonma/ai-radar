import test from 'node:test';
import assert from 'node:assert/strict';
import { editorial, judge, original } from '../lib/editor.mjs';
import { rank } from '../lib/rank.mjs';

const now = Date.parse('2026-12-16T08:00:00+08:00');
const row = (n, extra = {}) => ({
  title: 'Vendor ships tool ' + n,
  url: 'https://example.org/news/' + n,
  publishedAt: '2026-12-15T0' + n + ':00:00Z',
  summary: 'The release adds a review mode.',
  sourceId: 'source-' + n,
  sourceName: 'Source ' + n,
  category: '编程工具',
  kind: '官方',
  ...extra,
});
const verdictRow = (n, extra = {}) => ({
  n,
  score: 2,
  type: '发布',
  title: '厂商发布工具 ' + n,
  summary: '新版本增加了评审模式。',
  why: '可以在自己的仓库里试用评审模式。',
  ...extra,
});

test('paper listings, per-commit builds and patch releases are background material', () => {
  const items = rank(
    [
      row(1),
      row(2, { sourceId: 'arxiv-ai' }),
      row(3, { sourceId: 'llamacpp', version: 'b9000' }),
      row(4, { version: 'v1.2.3' }),
      row(5, { version: 'v1.3.0' }),
      row(6, { version: 'v1.2.4', curated: true }),
    ],
    { now },
  );
  const background = items.filter((i) => i.background).map((i) => i.sourceId).sort();
  assert.deepEqual(background, ['arxiv-ai', 'llamacpp', 'source-4']);
});

test('the editor judges each new foreground item once and invalid verdicts are retried only once', async () => {
  const items = rank(
    [row(1), row(2), row(3), row(4, { sourceId: 'arxiv-ai' }), row(5, { publishedAt: '2026-12-10' })],
    { now },
  );
  const cache = { judgments: { gone: { s: 2, t: '发布', title: '旧闻', summary: '旧闻。' } } };
  const packets = [];
  const ask = async (packet) => {
    packets.push(packet);
    return '```json\n' + JSON.stringify({
      rows: packet.records.map(({ n, title }) =>
        title.endsWith('1')
          ? verdictRow(n, { score: 3 })
          : title.endsWith('2')
            ? verdictRow(n, { title: 'still English', same: 0 })
            : verdictRow(n, { score: 1, type: '行业', why: undefined }),
      ),
    }) + '\n```';
  };
  assert.equal(await judge({ items, cache, now, ask }), 2);
  // Background and older items are never sent. Stale verdicts leave with their items.
  assert.deepEqual(packets[0].records.map((r) => r.title).sort(), [1, 2, 3].map((n) => 'Vendor ships tool ' + n));
  assert.equal(packets[0].task, 'edit');
  assert.equal(cache.judgments.gone, undefined);
  const id = (n) => items.find((i) => i.sourceId === 'source-' + n).id;
  assert.deepEqual(cache.judgments[id(1)], {
    s: 3, t: '发布', title: '厂商发布工具 ' + packets[0].records.find((r) => r.title.endsWith('1')).n,
    summary: '新版本增加了评审模式。', why: '可以在自己的仓库里试用评审模式。', at: new Date(now).toISOString(),
  });
  assert.equal(cache.judgments[id(3)].s, 1);
  assert.deepEqual(cache.judgments[id(2)], { x: 1 });
  // The rejected one is asked about once more, with the accepted headline offered for merging.
  assert.equal(await judge({ items, cache, now, ask }), 0);
  assert.deepEqual(packets[1].records.map((r) => r.title), ['Vendor ships tool 2']);
  assert.deepEqual(packets[1].known.map((k) => k.e), ['E0']);
  assert.deepEqual(cache.judgments[id(2)], { x: 2 });
  await judge({ items, cache, now, ask });
  assert.equal(packets.length, 2);
  // A reply cut off mid-row keeps the rows that arrived whole.
  const cut = {};
  const whole = JSON.stringify(verdictRow(0));
  assert.equal(await judge({ items, cache: cut, now, ask: async () => '{"rows":[' + whole + ',{"n":1,"score":2,"ti' }), 1);
  assert.equal(Object.values(cut.judgments).filter((j) => j.s === 2).length, 1);
  // Without a model nothing is judged and nothing breaks.
  assert.equal(await judge({ items, cache: {}, now }), 0);
  // A failing model leaves the items for the next run.
  const failing = {};
  assert.equal(await judge({ items, cache: failing, now, ask: async () => 'not json' }), 0);
  assert.ok(Object.values(failing.judgments).every((j) => j.x === 1));
});

test('the published view reads in Chinese, keeps the original excerpt and folds one event into one entry', async () => {
  const items = rank(
    [row(1), row(2, { kind: '媒体' }), row(3, { title: '中文媒体的报道', summary: '原有的中文摘要。' }), row(4)],
    { now },
  );
  const cache = {};
  const ask = async ({ records, known }) =>
    JSON.stringify({
      rows: records.map(({ n, title }) =>
        title.endsWith('2')
          ? verdictRow(n, { same: records.find((r) => r.title.endsWith('1')).n })
          : title.endsWith('4')
            ? verdictRow(n, { score: 0, type: '行业' })
            : verdictRow(n, title === '中文媒体的报道' ? { same: 'E9' } : {}),
      ),
    });
  await judge({ items, cache, now, ask });
  const view = editorial(items, cache.judgments);
  assert.equal(view.length, 3);
  const lead = view.find((i) => i.sourceId === 'source-1');
  assert.equal(lead.title.slice(0, 6), '厂商发布工具');
  assert.equal(lead.originalTitle, 'Vendor ships tool 1');
  assert.equal(lead.originalSummary, 'The release adds a review mode.');
  assert.equal(lead.ai, true);
  assert.equal(lead.worth, 2);
  assert.equal(lead.type, '发布');
  assert.equal(lead.outlets, 2);
  assert.deepEqual(lead.sources.map((s) => s.sourceId), ['source-1', 'source-2']);
  // A Chinese report is tightened the same way. An unknown reference is ignored.
  const local = view.find((i) => i.sourceId === 'source-3');
  assert.equal(local.title.slice(0, 6), '厂商发布工具');
  assert.equal(local.originalTitle, '中文媒体的报道');
  assert.equal(local.originalSummary, '原有的中文摘要。');
  assert.equal(local.why, '可以在自己的仓库里试用评审模式。');
  assert.equal(view.find((i) => i.sourceId === 'source-4').worth, 0);
  // Research is given the publishers' own words, and the input rows were not touched.
  assert.equal(original(lead).title, 'Vendor ships tool 1');
  assert.equal(items.find((i) => i.sourceId === 'source-1').title, 'Vendor ships tool 1');
  assert.equal(items.find((i) => i.sourceId === 'source-1').sources.length, 1);
  assert.deepEqual(editorial(items), items.map((i) => ({ ...i })));
});
