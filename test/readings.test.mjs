import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runResearch } from '../lib/run.mjs';
import meter from '../lib/meter.cjs';
import { readings } from '../lib/readings.mjs';

test('Elpis editor meters API usage, rejects over-budget requests and reuses the editorial cache', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'editor-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.RADAR_DAILY_API_KEY = 'mock';
  delete process.env.RADAR_RESEARCH_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 1200);
    return Response.json({
      choices: [{ message: { role: 'assistant', content: JSON.stringify({
        rows: [{ n: 0, title: '发布新工具', summary: '工具面向开发者。' }],
      }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 25 },
    });
  });
  const now = Date.parse('2026-12-15T02:00Z');
  const original = { daily: [], trendHistory: [], items: [
    { id: 'a', title: 'New developer tool', publishedAt: '2026-12-15' },
  ] };
  const cache = {};
  const ledger = { modules: {} };
  await meter.run(ledger, () => runResearch({ now, dir, items: [], publishReadings: async (ask) => {
    for (let n = 0; n < 2; n++) {
      const state = structuredClone(original);
      await readings(state, cache, now, ask);
      assert.equal(state.items[0].title, '发布新工具');
      assert.equal(state.items[0].originalTitle, original.items[0].title);
    }
    assert.deepEqual(ledger.modules.news, { input: 100, output: 25, reserved: 0 });
    ledger.modules.news.input = 29990;
    await readings(structuredClone(original), {}, now, ask);
  }}));
  assert.equal(calls, 1);
});

test('weekly assessment needs real sources and project copy is reused across runs', async () => {
  const now = Date.parse('2026-12-21T01:00Z');
  const cache = {};
  const original = { daily: [], items: [{ id: '1', title: '新工具', publishedAt: '2026-12-20' }],
    trendHistory: [], trending: { items: [{ name: 'a/b', description: 'example' }] } };
  const tasks = [];
  for (let n = 0; n < 2; n++) {
    const state = structuredClone(original);
    await readings(state, cache, now, async ({task}) => {
      tasks.push(task);
      return JSON.stringify({ rows: task === 'radar'
        ? [0, 9].map(i => ({ name: 'MCP', reason: '仍需进一步验证。', stage: '待观察', refs: [i] }))
        : [{ n: 0, reading: '示例项目' }] });
    });
    assert.equal(state.trending.items[0].reading, '示例项目');
    assert.deepEqual(state.radar.rows.map(r => r.ids), [['1']]);
  }
  assert.deepEqual(tasks, ['trending', 'radar']);
});
