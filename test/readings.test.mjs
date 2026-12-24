import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runResearch } from '../lib/run.mjs';
import meter from '../lib/meter.cjs';
import { readings } from '../lib/readings.mjs';

test('Elpis editor meters API usage, rejects over-budget requests and reuses project copy', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'editor-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.RADAR_DAILY_API_KEY = 'mock';
  delete process.env.RADAR_RESEARCH_API_KEY;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 900);
    return Response.json({
      choices: [{ message: { role: 'assistant', content: JSON.stringify({
        rows: [{ n: 0, reading: '帮开发者在本地运行模型' }],
      }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 25 },
    });
  });
  const now = Date.parse('2026-12-15T02:00Z');
  const chart = (name) => ({ items: [{ name, description: 'Run models locally' }] });
  const original = { daily: [], items: [], trendHistory: [], trending: chart('a/b') };
  // Caches of the retired translation and radar modules are cleared from the saved state.
  const cache = { news: { stale: {} }, radar: { date: '2026-12-14', rows: [] } };
  const ledger = { modules: { radar: { input: 5, output: 5, reserved: 0 } } };
  await meter.run(ledger, () => runResearch({ now, dir, items: [], publishReadings: async (ask) => {
    for (let n = 0; n < 2; n++) {
      const state = structuredClone(original);
      await readings(state, cache, now, ask);
      assert.equal(state.trending.items[0].reading, '帮开发者在本地运行模型');
      assert.equal(state.radar, undefined);
    }
    assert.deepEqual(cache, { projects: { 'a/b': '帮开发者在本地运行模型' } });
    assert.deepEqual(ledger.modules, { trending: { input: 100, output: 25, reserved: 0 } });
    assert.equal(meter.remaining('trending'), meter.limits.trending - 125);
    ledger.modules.trending.input = meter.limits.trending - 10;
    assert.equal(meter.denied('trending'), false);
    await readings({ ...structuredClone(original), trending: chart('c/d') }, cache, now, ask);
    assert.equal(meter.denied('trending'), true);
  }}));
  assert.equal(calls, 1);
  assert.equal(meter.remaining('trending'), Infinity);
});

test('a reservation counts tokens, so Chinese text is not charged three times over', () => {
  const body = (content) => ({ model: 'm', messages: [{ role: 'user', content }], max_tokens: 100 });
  const chinese = meter.estimate(body('汉'.repeat(3000)));
  assert.ok(chinese > 3100 && chinese < 4000, String(chinese));
  assert.ok(chinese < Buffer.byteLength('汉'.repeat(3000)) / 2);
  const english = meter.estimate(body('word '.repeat(600)));
  assert.ok(english > 700 && english < 1300, String(english));
});
