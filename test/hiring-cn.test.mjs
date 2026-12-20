import test from 'node:test';
import assert from 'node:assert/strict';
import { collectHiringCn, currentHiringCn, validHiringCn } from '../lib/hiring-cn.mjs';

const date = '2026-12-17';
const now = Date.parse('2026-12-18T00:00:00Z');

test('Chinese boards aggregate by Beijing windows and classify titles', async () => {
  const result = await collectHiringCn({
    date,
    now,
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      if (url.startsWith('https://careers.tencent.com/tencentcareer/api/post/Query')) {
        return Response.json({
          Data: {
            Posts: [
              {
                PostId: '1',
                RecruitPostName: '前端开发工程师',
                LastUpdateTime: '2026年12月17日',
                PostURL: 'http://careers.tencent.com/jobdesc.html?postId=1',
              },
              {
                PostId: '2',
                RecruitPostName: '测试开发工程师',
                LastUpdateTime: '2026年12月10日',
                PostURL: 'https://careers.tencent.com/jobdesc.html?postId=2',
              },
            ],
          },
        });
      }
      if (url === 'https://talent.alibaba.com/position/search') {
        return Response.json({
          content: {
            datas: [
              {
                id: '42',
                name: '大模型应用开发工程师',
                publishTime: Date.parse('2026-12-17T10:00:00+08:00'),
              },
            ],
          },
        });
      }
      throw new Error('unexpected ' + url);
    },
  });
  assert.ok(validHiringCn(result, date));
  assert.equal(result.month, 3);
  assert.ok(result.sources.some((s) => s.name === '腾讯' && s.ok));
  assert.ok(result.sources.some((s) => s.name === '阿里巴巴' && s.ok));
  assert.equal(result.roles.find((r) => r.name === '前端').month, 1);
  assert.equal(result.roles.find((r) => r.name === 'AI 应用').month, 1);
});

test('invalid archives and mismatched job links are rejected', async () => {
  const good = await collectHiringCn({
    date,
    now,
    fetchImpl: async (url) => {
      if (url.startsWith('https://careers.tencent.com/')) {
        return Response.json({
          Data: {
            Posts: [
              {
                PostId: '9',
                RecruitPostName: '后端开发工程师',
                LastUpdateTime: '2026年12月17日',
                PostURL: 'https://careers.tencent.com/jobdesc.html?postId=9',
              },
            ],
          },
        });
      }
      return new Response(null, { status: 503 });
    },
  });
  assert.ok(validHiringCn(good, date));
  assert.ok(currentHiringCn(good, date));
  const archived = structuredClone(good);
  archived.sources = archived.sources.filter((s) =>
    ['腾讯', '阿里巴巴', '网易', '字节跳动'].includes(s.name),
  );
  assert.ok(validHiringCn(archived, date));
  assert.equal(currentHiringCn(archived, date), false);
  for (const damage of [
    (d) => (d.sources[0].url = 'https://evil.invalid/'),
    (d) => (d.examples[0].url = 'https://careers.tencent.com.evil.test/x'),
    (d) => (d.roles[0].month = 99),
  ]) {
    const broken = structuredClone(good);
    damage(broken);
    assert.equal(validHiringCn(broken, date), false);
  }
});