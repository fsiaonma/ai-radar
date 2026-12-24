import test from 'node:test';
import assert from 'node:assert/strict';
import { collectHiring, currentHiring, validHiring } from '../lib/hiring.mjs';

const date = '2026-12-17';
const now = Date.parse('2026-12-18T00:00:00Z');
const posting = (id, title, publishedAt = '2026-12-17T15:59:59.999Z') => ({
  isListed: true,
  jobUrl: 'https://jobs.ashbyhq.com/openai/00000000-0000-0000-0000-' + String(id).padStart(12, '0'),
  title,
  publishedAt,
});
const poll = (jobs) =>
  collectHiring({
    date,
    now,
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      if (url === 'https://api.ashbyhq.com/posting-api/job-board/openai') return Response.json({ jobs });
      return new Response(null, { status: 503 });
    },
  });

test('current listings use last publication time, three Beijing windows and one explicit role per URL', async () => {
  const result = await poll([
    posting(1, 'Front-end Developer'),
    posting(1, 'Front-end Developer', '2026-12-05T03:10:00Z'),
    posting(2, 'Backend Engineer, AI', '2026-12-10T16:00:00.000+00:00'),
    posting(3, 'Mobile iOS Engineer', '2026-12-10T15:59:59Z'),
    posting(4, 'QA Engineer, Android', '2026-12-04T00:00:00+08:00'),
    posting(5, 'Solutions Architect', '2026-12-03T15:59:59Z'),
    posting(6, 'Staff Software Engineer, AI Agents', '2026-11-17T16:00:00Z'),
    posting(7, 'API Engineer', '2026-11-17T15:59:59Z'),
    posting(8, 'AI Engineer', '2026-12-17T16:00:00Z'),
    posting(9, 'Mobile Product Designer'),
    posting(10, 'Manufacturing Test Engineer'),
    posting(11, 'Manager, Applied AI Architect'),
    posting(12, 'Engineering Manager, Data API'),
    posting(13, 'Software Engineer'),
    posting(14, 'Forward Deployed Engineer'),
    posting(15, 'FDE, Applied AI'),
  ]);
  assert.ok(validHiring(result, date));
  assert.ok(currentHiring(result, date));
  assert.equal(result.asOf, new Date(now).toISOString());
  assert.deepEqual(
    result.sources.filter((s) => s.ok).map((s) => s.name),
    ['OpenAI'],
  );
  assert.ok(result.sources.some((s) => s.ok === false));
  assert.deepEqual([result.week, result.previous, result.month], [4, 2, 8]);
  assert.deepEqual(
    result.roles.map(({ name, week, previous, month }) => [name, week, previous, month]),
    [
      ['前端', 1, 0, 1],
      ['后端', 1, 0, 1],
      ['客户端', 0, 1, 1],
      ['测试', 0, 1, 1],
      ['架构', 0, 0, 1],
      ['AI 应用', 0, 0, 1],
      ['FDE', 2, 0, 2],
    ],
  );
  assert.equal(result.examples.length, 6);
  assert.ok(result.examples.some((example) => example.role === 'FDE'));
});

test('unlisted, malformed and redirected postings are excluded and archives cannot inject links or corrupt counts', async () => {
  const result = await poll([
    posting(1, 'Applied AI Engineer'),
    { ...posting(2, 'API Engineer'), isListed: false },
    { ...posting(3, 'API Engineer'), jobUrl: 'https://jobs.ashbyhq.com.evil.invalid/openai/abc' },
    { ...posting(4, 'API Engineer'), jobUrl: posting(4).jobUrl + '?bad' },
    posting(5, 'API Engineer', '2026-12-17T01:00:00'),
    posting(6, 'iOS Engineer <img>'),
    posting(7, 'iOS Engineer\n[link](https://bad.invalid)'),
  ]);
  assert.equal(result.month, 1);
  assert.equal(result.examples.length, 1);
  assert.equal(validHiring(result, date), true);
  const legacy = structuredClone(result);
  legacy.roles = legacy.roles.filter((role) => role.name !== 'FDE');
  assert.equal(validHiring(legacy, date), true);
  assert.equal(currentHiring(legacy, date), false);
  for (const damage of [
    (d) => (d.sources[0].url = 'https://bad.invalid'),
    (d) => (d.sources[0].ok = false),
    (d) => (d.examples[0].url = posting(1).jobUrl.replace('openai', 'notion')),
    (d) => (d.examples[0].date = '2026-12-18'),
    (d) => (d.examples[0].title = '<script>'),
    (d) => (d.roles[0].week = -1),
    (d) => (d.roles[0].name = 'unknown'),
    (d) => d.month++,
  ]) {
    const changed = structuredClone(result);
    damage(changed);
    assert.equal(validHiring(changed, date), false);
  }
});

test('unavailable boards never count as evidence of zero hiring and abort cancels the request', async () => {
  assert.equal(await poll([{}]), null);
  assert.equal(await collectHiring({ date, now, fetchImpl: async () => new Response('not JSON') }), null);
  assert.equal(
    await collectHiring({ date: '2026-12-18', now, fetchImpl: async () => Response.json({ jobs: [] }) }),
    null,
  );
  const empty = await poll([]);
  assert.ok(validHiring(empty, date));
  assert.equal(empty.month, 0);
  const controller = new AbortController();
  await assert.rejects(
    collectHiring({
      date,
      now,
      signal: controller.signal,
      fetchImpl: async () => {
        controller.abort();
        throw controller.signal.reason;
      },
    }),
    { name: 'AbortError' },
  );
});
