import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const code = await readFile(new URL('../public/reports.js', import.meta.url), 'utf8');
const at = '2026-12-17T11:17:00Z';
const before = '2026-12-17T10:17:00Z';
const elpis = 'fsiaonma/elpis';
const repo = (name, rank, language = 'TypeScript') => ({
  name,
  rank,
  url: 'https://github.com/' + name,
  language,
  ai: language === 'TypeScript',
  stars: 100 + rank,
  todayStars: 10 + rank,
  delta: rank,
  previousRank: rank,
});
const first = repo('example/alpha', 1, 'Go');
const second = repo('example/beta', 2);
function reader(items, old = []) {
  const data = {
    trending: items && { items, lastSuccess: at, previousAt: before },
    trendHistory: [{ items: old, lastSuccess: before }],
  };
  return runInNewContext(code + '\nreports', { data, esc: String, stamp: String, icon: () => '' });
}
const projects = (html) =>
  [...html.matchAll(/href="https:\/\/github\.com\/([\w.-]+\/[\w.-]+)"/g)].map((match) =>
    match[1].toLowerCase(),
  );

test('Elpis leads the chart and homepage without consuming a rank or inventing statistics', () => {
  const items = [first, second, repo('third/elpis', 3)];
  const reports = reader(items);
  const chart = reports.trending();
  for (const html of [chart, reports.preview()]) {
    assert.deepEqual(projects(html), [elpis, ...items.map((item) => item.name)]);
    assert.equal(html.match(/置顶/g).length, 1);
  }
  assert.match(chart, /全部项目 <span>3<\/span>/);
  assert.match(chart, /<b>01<\/b>/);
  assert.doesNotMatch(chart.split('<article')[0], /star-total|star-today|star-delta|<b>01/);
  assert.deepEqual(projects(reader(null).trending()), [elpis]);
});

test('a real Elpis observation keeps its original rank and stars and appears just once', () => {
  const items = Object.freeze([first, second, repo('FSIAONMA/Elpis', 3)]);
  const reports = reader(items);
  const chart = reports.trending();
  for (const html of [chart, reports.preview()]) {
    assert.deepEqual(projects(html), [elpis, first.name, second.name]);
    assert.match(html, /\+13/);
  }
  const pinned = chart.split('</article>')[0];
  assert.match(pinned, /置顶.*<b>03<\/b>/);
  assert.match(pinned, /累计<\/small>103/);
  assert.deepEqual(
    items.map((i) => i.rank),
    [1, 2, 3],
  );
});

test('filters, manual sorting and historical views only use actual chart entries', () => {
  const reports = reader([first, second], [second, repo(elpis, 2)]);
  reports.filter('ai');
  assert.deepEqual(projects(reports.trending()), [second.name]);
  reports.filter('all');
  reports.select('projectLang', 'Go');
  assert.deepEqual(projects(reports.trending()), [first.name]);
  reports.select('projectLang', '');
  reports.select('projectSort', 'stars');
  assert.deepEqual(projects(reports.trending()), [second.name, first.name]);
  reports.select('projectSort', 'rank');
  reports.navigate('trending', before);
  assert.deepEqual(projects(reports.trending()), [second.name, elpis]);
  assert.doesNotMatch(reports.trending(), /置顶/);
  reports.navigate('trending', '');
  assert.deepEqual(projects(reports.trending()), [elpis, first.name, second.name]);
});
