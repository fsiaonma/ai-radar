import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { publicDir } from './lib/store.mjs';
import { runRadar } from './lib/run.mjs';
const port = Number(process.env.PORT || 4187);
const host = '127.0.0.1';
const interval = 30 * 60000;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
let busy = false;
let snapshot = await runRadar({ offline: true });
let next = snapshot.trending?.lastSuccess
  ? Math.min(Date.parse(snapshot.lastAttempt || 0) + interval, Date.now() + interval)
  : Date.now();
let timer;
async function sync() {
  if (busy) return;
  busy = true;
  try {
    snapshot = await runRadar();
    console.log(
      new Date().toLocaleString('zh-CN'),
      '更新完成，采集',
      snapshot.received,
      '条。成功来源',
      snapshot.sources.filter((s) => s.ok).length,
    );
  } catch (error) {
    console.error('本轮采集失败，保留快照', error.message);
  } finally {
    busy = false;
    next = Date.now() + interval;
    clearTimeout(timer);
    timer = setTimeout(sync, interval);
  }
}
const server = createServer(async (req, res) => {
  const send = (code, msg, type = 'application/json; charset=utf-8') => {
    res.writeHead(code, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(typeof msg === 'string' || Buffer.isBuffer(msg) ? msg : JSON.stringify(msg));
  };
  if (![host + ':' + port, 'localhost:' + port].includes(req.headers.host))
    return send(403, { error: '请从本机打开' });
  const path = req.url.split('?')[0];
  if (path === '/api/refresh' && req.method === 'POST') {
    if (req.headers.origin !== 'http://' + req.headers.host || req.headers['x-radar'] !== '1')
      return send(403, { error: '仅限本站操作' });
    if (!busy && Date.now() - Date.parse(snapshot.lastAttempt || 0) < 60000)
      return send(429, { error: '一分钟内已采集过，请稍后再试' });
    if (!busy) void sync();
    return send(202, { busy: true });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: '请求方式不支持' });
  if (path === '/api/status')
    return send(200, { busy, next, lastAttempt: snapshot.lastAttempt, lastSuccess: snapshot.lastSuccess });
  if (path === '/api/news') return send(200, snapshot);
  const file = path === '/' ? '/index.html' : path;
  if (
    !/^\/(?:[a-z0-9_-]+\.(?:html|js|css|svg)|(?:logos|art)\/[a-z0-9_-]+\.(?:svg|png|webp)|news\/(?:index|\d{4}-\d{2}\/ai-news-\d{4}-\d{2}-\d{2})\.md|read\/[0-9a-f]{18}\.html|cognition\.json|research\/[a-z][a-z0-9-]{1,39}\.md|briefs\/\d{4}-\d{2}-\d{2}\.md)$/i.test(
      file,
    )
  )
    return send(404, { error: '页面不存在' });
  try {
    send(200, await readFile(join(publicDir, file)), types[extname(file)]);
  } catch {
    send(404, { error: '资源不存在' });
  }
});
server.listen(port, host, () => {
  console.log('AI Radar  http://' + host + ':' + port + '  · 每 30 分钟检查更新');
  timer = setTimeout(sync, Math.max(0, next - Date.now()));
});
