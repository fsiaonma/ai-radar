'use strict';
// Takes an edition or one article outside the site: a poster whose QR code leads back, and
// for the site's owner rich text for the WeChat Official Account editor. Nothing here runs
// until a share button is pressed, and the page renders the same without this file.
const share = (() => {
  const site = 'https://fsiaonma.github.io/elpis-radar/';
  // Article pages load this file without the app, so it brings its own helpers.
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const glyph = (name, size) => (typeof icon === 'function' ? icon(name, size) : '');
  const say = (text) => {
    const foot = typeof document !== 'undefined' && document.querySelector('#share-dialog[open].publish .share-foot span');
    if (foot) foot.textContent = text;
    else if (typeof toast === 'function') toast(text);
    else alert(text);
  };
  // Laying an edition out for an Official Account is the owner's chore, not a reader's.
  // Opening the site once with ?owner=1 turns the button on in that browser, ?owner=0 off.
  // It only reformats what the page already shows, so it is a switch and not a lock.
  const owner = (() => {
    try {
      const asked = new URLSearchParams(location.search).get('owner');
      if (asked === '1') localStorage.setItem('radar:owner', '1');
      if (asked === '0') localStorage.removeItem('radar:owner');
      return localStorage.getItem('radar:owner') === '1';
    } catch {
      return false;
    }
  })();
  const tagline = '给程序员的 AI 资讯与职业洞察';
  const rank = (n) => String(n).padStart(2, '0');
  const fullDate = (d) => `${d.slice(0, 4)} 年 ${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`;
  const weekday = (d) => '星期' + '日一二三四五六'[new Date(d).getUTCDay()];
  const count = (issue) =>
    `从 ${issue.sourceCount} 个来源的 ${issue.total} 条资讯中精选 ${issue.stories.length} 条`;
  // Some archives carry a link prompt in place of the actual source excerpt.
  const blurb = (s) => (s.summary && !/^点击查看原文[>＞]*$/.test(s.summary) ? s.summary : '');
  const when = (value) => {
    const at = Date.parse(value);
    if (!Number.isFinite(at)) return '';
    const t = new Date(at + 8 * 3600_000).toISOString();
    const day = `${Number(t.slice(5, 7))} 月 ${Number(t.slice(8, 10))} 日`;
    return /^\d{4}-\d\d-\d\d(?:T00:00:00(?:\.000)?Z)?$/.test(value) ? day : `${day} ${t.slice(11, 16)}`;
  };
  const meta = (s) =>
    [s.sourceName, s.type || s.category, when(s.publishedAt), s.outlets > 1 && s.outlets + ' 家报道']
      .filter(Boolean)
      .join(' · ');
  const angle = (s) => (s.section ? '为什么值得看' : '为何关注');
  const releases = (issue) =>
    (Array.isArray(issue.releases) ? issue.releases : []).filter((r) => r && typeof r.title === 'string');
  // Where the site lives. A poster made on a developer's machine still has to lead somewhere public.
  function home() {
    const local =
      !/^https?:$/.test(location.protocol) || ['127.0.0.1', 'localhost'].includes(location.hostname);
    return local ? site : location.origin + location.pathname.replace(/(?:read\/)?[^/]*$/, '');
  }
  const edition = (base, date) => base + '#daily/' + date;
  const page = (base, id) => base + 'read/' + id + '.html';
  const points = (s) => (Array.isArray(s.article?.points) ? s.article.points : []);

  // The editor keeps inline styles and drops style sheets, classes and scripts. An Official
  // Account article has to stand on its own: the site's domain is not one WeChat lets readers
  // reach smoothly, so nothing here links to it, and originals are given as text.
  const p = (style, html) => `<p style="margin:0;${style}">${html}</p>`;
  const part = (title) =>
    `<section style="margin:32px 0 18px;"><span style="display:inline-block;padding:2px 12px;border-radius:4px;background:#008962;color:#ffffff;font-size:14px;line-height:1.7;font-weight:bold;">${esc(title)}</span></section>`;
  const note = (label, text) =>
    `<section style="margin-top:10px;padding:10px 14px;border-left:3px solid #09ae78;background:#f1faf6;font-size:15px;line-height:1.8;color:#505968;"><strong style="color:#008962;">${label}</strong>　${esc(text)}</section>`;
  // Only an address may break inside a word.
  const address = (value) => `<span style="word-break:break-all;">${esc(value)}</span>`;
  const bullet = (text) =>
    p('margin-top:6px;padding-left:1em;text-indent:-1em;font-size:15px;line-height:1.8;color:#505968;', `<span style="color:#09ae78;">·</span> ${esc(text)}`);
  const wrapped = (inner) =>
    `<section style="font-size:16px;line-height:1.8;color:#505968;letter-spacing:0.3px;">${inner}</section>`;
  const signature = () =>
    '<section style="margin-top:32px;padding-top:16px;border-top:1px solid #e4e8ed;text-align:center;font-size:13px;line-height:1.8;color:#747f8e;">' +
    p('', `<strong style="color:#008962;">AI 智探</strong> · ${tagline}`) +
    '</section>';

  // One push of the Official Account holds eight articles at most: the first three headlines
  // and industry stories each get one, and engineering and models share one.
  function plan(issue) {
    const of = (name) => issue.stories.filter((s) => s.section === name);
    const alone = [...of('头条').slice(0, 3), ...of('行业与职业').slice(0, 3)];
    const rest = issue.stories.filter((s) => s.section !== '头条' && s.section !== '行业与职业');
    const day = `${Number(issue.date.slice(5, 7))} 月 ${Number(issue.date.slice(8, 10))} 日`;
    return [
      ...alone.map((story) => ({ title: story.title, label: story.section, story })),
      ...(rest.length
        ? [{ title: `${day}工程与模型：${rest.length} 条值得看`, label: '合集 · ' + rest.length + ' 条', stories: rest }]
        : []),
    ];
  }

  // With a heading the layout is a roundup of one part, otherwise the whole edition.
  function wechat(issue, heading) {
    const { date, stories } = issue;
    const list = releases(issue);
    return wrapped(
      '<section style="padding:14px 16px;border-left:4px solid #09ae78;background:#f1faf6;">' +
      p('font-size:15px;line-height:1.6;font-weight:bold;color:#008962;', 'AI 智探 · ' + esc(heading || '今日精选')) +
      p('margin-top:4px;font-size:13px;line-height:1.6;color:#747f8e;', `${fullDate(date)} ${weekday(date)} · ${heading ? stories.length + ' 条' : count(issue)}`) +
      '</section>' +
      (issue.overview && !heading ? p('margin-top:18px;font-size:15px;line-height:1.8;color:#505968;', esc(issue.overview)) : '') +
      stories
        .map((s, i) => [s, i, !heading && s.section && s.section !== stories[i - 1]?.section ? part(s.section) : ''])
        .map(
          ([s, i, label]) =>
            label +
            `<section style="margin:${label ? 0 : 26}px 0 0;">` +
            p('font-size:13px;line-height:1.6;color:#747f8e;', `<strong style="font-size:15px;color:#09ae78;">${rank(i + 1)}</strong>　${esc(meta(s))}`) +
            p('margin-top:4px;font-size:18px;line-height:1.5;font-weight:bold;color:#141b25;', esc(s.title)) +
            (s.article?.lede || blurb(s)
              ? p('margin-top:8px;font-size:15px;line-height:1.8;color:#505968;', esc(s.article?.lede || blurb(s)))
              : '') +
            points(s).map(bullet).join('') +
            (s.why ? note(angle(s), s.why) : '') +
            (s.impact ? note('开发者影响', s.impact) : '') +
            '</section>',
        )
        .join('') +
      (list.length
        ? part('版本速览') + p('font-size:14px;line-height:1.8;color:#505968;', list.map((r) => esc(r.title)).join(' · '))
        : '') +
      part('原文链接') +
      '<section style="font-size:13px;line-height:1.7;color:#747f8e;">' +
      stories.map((s, i) => p('margin-bottom:8px;', `[${rank(i + 1)}] ${esc(s.title)}<br>${address(s.url)}`)).join('') +
      '</section>' +
      signature(),
    );
  }
  // One article by itself, for an Official Account post of its own. The title goes in the
  // editor's title field, so the body starts with the opening.
  function wechatArticle(piece) {
    return wrapped(
      p('font-size:13px;line-height:1.6;color:#747f8e;', esc([piece.meta, piece.time].filter(Boolean).join(' · '))) +
      (piece.lede
        ? `<section style="margin-top:14px;padding:12px 16px;border-left:4px solid #09ae78;background:#f1faf6;font-size:16px;line-height:1.8;color:#141b25;">${esc(piece.lede)}</section>`
        : '') +
      piece.sections
        .map(
          (part) =>
            '<section style="margin-top:28px;">' +
            p('font-size:18px;line-height:1.5;font-weight:bold;color:#141b25;', esc(part.heading)) +
            part.paragraphs.map((text) => p('margin-top:12px;font-size:16px;line-height:1.9;color:#505968;', esc(text))).join('') +
            '</section>',
        )
        .join('') +
      (piece.points.length
        ? '<section style="margin-top:28px;">' +
          p('font-size:18px;line-height:1.5;font-weight:bold;color:#141b25;', '读完可以带走的') +
          piece.points.map(bullet).join('') +
          '</section>'
        : '') +
      p('margin-top:28px;font-size:13px;line-height:1.7;color:#747f8e;', `${piece.brief ? '' : '本文由 AI 编辑读过原文后整理，细节和数字以原文为准。<br>'}原文（${esc(piece.source)}）：${address(piece.url)}`) +
      signature(),
    );
  }
  // What an editor without rich text receives.
  function plain(issue) {
    const { date, stories } = issue;
    const list = releases(issue);
    return [
      `AI 智探 · 今日精选 · ${fullDate(date)} ${weekday(date)}`,
      count(issue),
      issue.overview,
      ...stories.map((s, i) =>
        [
          `${rank(i + 1)} ${s.title}`,
          meta(s),
          s.article?.lede || blurb(s),
          ...points(s).map((point) => '· ' + point),
          s.why && `${angle(s)}：${s.why}`,
          s.impact && `开发者影响：${s.impact}`,
          s.url,
        ]
          .filter(Boolean)
          .join('\n'),
      ),
      list.length && '版本速览：' + list.map((r) => r.title).join(' · '),
      `AI 智探 · ${tagline}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  // QR code in byte mode at error correction level M. Versions 1 to 6 hold up to 106
  // bytes, which covers an edition link. Each entry lists the error correction codewords
  // per block, the number of blocks and the data codewords per block.
  const layouts = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27]];
  function qr(text) {
    const bytes = [...new TextEncoder().encode(text)];
    const version = layouts.findIndex((l) => l && bytes.length + 2 <= l[1] * l[2]);
    if (version < 0) return null;
    const [spare, blocks, length] = layouts[version];
    const size = version * 4 + 17;
    const bits = [];
    const put = (value, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
    };
    put(4, 4);
    put(bytes.length, 8);
    for (const b of bytes) put(b, 8);
    const capacity = blocks * length * 8;
    put(0, Math.min(4, capacity - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < capacity; pad ^= 0xfd) put(pad, 8);
    const codewords = Array.from({ length: capacity / 8 }, (_, i) =>
      bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0),
    );
    // Reed-Solomon over GF(256) with the QR polynomial.
    const mul = (x, y) => {
      let z = 0;
      for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
      }
      return z;
    };
    const divisor = Array(spare).fill(0);
    divisor[spare - 1] = 1;
    for (let i = 0, root = 1; i < spare; i++, root = mul(root, 2))
      for (let j = 0; j < spare; j++) {
        divisor[j] = mul(divisor[j], root);
        if (j + 1 < spare) divisor[j] ^= divisor[j + 1];
      }
    const parts = Array.from({ length: blocks }, (_, b) => {
      const chunk = codewords.slice(b * length, (b + 1) * length);
      const rest = Array(spare).fill(0);
      for (const byte of chunk) {
        const factor = byte ^ rest.shift();
        rest.push(0);
        divisor.forEach((c, i) => (rest[i] ^= mul(c, factor)));
      }
      return [chunk, rest];
    });
    const stream = [];
    for (const half of [0, 1])
      for (let i = 0; i < (half ? spare : length); i++) for (const part of parts) stream.push(part[half][i]);

    let grid = Array.from({ length: size }, () => Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => Array(size).fill(false));
    const set = (x, y, dark) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      grid[y][x] = dark;
      fixed[y][x] = true;
    };
    const square = (cx, cy, reach, light) => {
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++)
          set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
    };
    const format = (mask) => {
      let rest = mask;
      for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
      const word = ((mask << 10) | rest) ^ 0x5412;
      const bit = (i) => ((word >>> i) & 1) === 1;
      for (let i = 0; i < 6; i++) set(8, i, bit(i));
      set(8, 7, bit(6));
      set(8, 8, bit(7));
      set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, true);
    };
    for (let i = 0; i < size; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, [2, 4]);
    if (version > 1) square(size - 7, size - 7, 2, [1]);
    format(0);
    let next = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++)
        for (const x of [right, right - 1]) {
          const y = (right + 1) & 2 ? step : size - 1 - step;
          if (fixed[y][x] || next >= stream.length * 8) continue;
          grid[y][x] = ((stream[next >>> 3] >>> (7 - (next & 7))) & 1) === 1;
          next++;
        }
    }
    const masks = [
      (x, y) => (x + y) % 2 === 0,
      (x, y) => y % 2 === 0,
      (x) => x % 3 === 0,
      (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
      (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
      (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
      (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ];
    // Every mask is readable. The penalty picks the one a camera reads most easily.
    const penalty = () => {
      let score = 0;
      const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))];
      for (const line of lines) {
        const run = line.map(Number).join('');
        for (const [same] of run.matchAll(/0{5,}|1{5,}/g)) score += same.length - 2;
        score += 40 * [...run.matchAll(/(?=10111010000|00001011101)/g)].length;
      }
      for (let y = 1; y < size; y++)
        for (let x = 1; x < size; x++) {
          const dark = grid[y][x];
          if (dark === grid[y][x - 1] && dark === grid[y - 1][x] && dark === grid[y - 1][x - 1]) score += 3;
        }
      const dark = grid.flat().filter(Boolean).length;
      return score + 10 * (Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1);
    };
    const base = grid;
    let best, lowest = Infinity;
    masks.forEach((flip, mask) => {
      grid = base.map((row, y) => row.map((dark, x) => (fixed[y][x] ? dark : dark !== flip(x, y))));
      format(mask);
      const score = penalty();
      if (score < lowest) [best, lowest] = [grid, score];
    });
    return best;
  }

  // Breaks text into lines that fit. Latin words stay whole, and a closing mark never
  // starts a line.
  function wrap(ctx, text, width, max) {
    const queue = String(text ?? '').replace(/\s+/g, ' ').trim().match(/[A-Za-z0-9][\w.\-'’/+#@%&:]*|[^]/gu) ?? [];
    const fits = (s) => ctx.measureText(s).width <= width;
    const lines = [];
    let line = '';
    while (queue.length) {
      const token = queue.shift();
      if (token.length > 1 && !fits(token)) queue.unshift(...token);
      else if (!line && token === ' ') continue;
      else if (fits(line + token) || /^[，。、；：！？）》」』”’,.;:!?)\]]$/.test(token)) line += token;
      else {
        lines.push(line.trimEnd());
        line = token === ' ' ? '' : token;
      }
    }
    if (line) lines.push(line.trimEnd());
    if (lines.length <= max) return lines;
    const last = [...lines[max - 1]];
    while (last.length && !fits(last.join('') + '…')) last.pop();
    return [...lines.slice(0, max - 1), last.join('').trimEnd() + '…'];
  }
  const [ink, body, muted, accent, green, wash, border] =
    ['#141b25', '#505968', '#747f8e', '#008962', '#09ae78', '#e4f7f0', '#e4e8ed'];
  const width = 1080, left = 72;
  // The tools both posters draw with, and the masthead they share.
  function sheet(ctx, font, label) {
    const type = (size, weight = 400) => (ctx.font = `${weight} ${size}px ${font}`);
    const write = (lines, x, y, height, color) => {
      ctx.fillStyle = color;
      lines.forEach((line, i) => ctx.fillText(line, x, y + i * height));
      return y + lines.length * height;
    };
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, ctx.canvas.height);
    const shade = ctx.createLinearGradient(0, 0, width, 380);
    shade.addColorStop(0, wash);
    shade.addColorStop(1, '#fff');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, 380);

    // The site mark, drawn from the same paths as mark.svg.
    ctx.save();
    ctx.translate(left, 64);
    ctx.scale(1.6, 1.6);
    ctx.strokeStyle = ctx.fillStyle = green;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke(new Path2D('M22 3A17 17 0 1 0 37 17M21 10a10 10 0 1 0 9 9M20 20 34 6'));
    for (const [x, y, r] of [[20, 20, 3.8], [34, 6, 3.7]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
    }
    ctx.restore();
    type(38, 700);
    write(['AI 智探'], left + 82, 76, 0, ink);
    type(28, 600);
    ctx.textAlign = 'right';
    write([label], width - left, 82, 0, accent);
    ctx.textAlign = 'left';
    return { type, write };
  }
  // The strip at the bottom with the QR code. Returns the height of the whole poster.
  function footer(ctx, { type, write }, y, code, invite, plainTitle, plainLine) {
    const foot = code ? 340 : 200;
    ctx.fillStyle = wash;
    ctx.fillRect(0, y, width, foot);
    let x = left;
    if (code) {
      const box = 260, cell = Math.floor(228 / code.length), start = (box - cell * code.length) / 2;
      ctx.fillStyle = '#fff';
      ctx.fillRect(left, y + 40, box, box);
      ctx.fillStyle = ink;
      code.forEach((row, r) =>
        row.forEach((dark, c) => dark && ctx.fillRect(left + start + c * cell, y + 40 + start + r * cell, cell, cell)),
      );
      x += box + 44;
    }
    const top = y + (code ? 88 : 44);
    type(40, 700);
    write([code ? '长按识别二维码' : plainTitle], x, top, 0, ink);
    type(28);
    write([code ? invite : plainLine], x, top + 66, 0, body);
    type(26);
    write([`AI 智探 · ${tagline}`], x, top + (code ? 128 : 112), 0, muted);
    return y + foot;
  }
  // Each of the two draws a poster and returns its height, so a first pass can size the canvas.
  function paint(ctx, issue, code, font) {
    const { date, stories } = issue;
    const column = 152, room = width - left - column;
    const kit = sheet(ctx, font, '今日精选');
    const { type, write } = kit;
    type(84, 700);
    const day = `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`;
    write([day], left, 178, 0, ink);
    const edge = left + ctx.measureText(day).width + 26;
    type(30, 500);
    write([`${date.slice(0, 4)} · ${weekday(date)}`], edge, 224, 0, muted);
    type(29);
    write([count(issue)], left, 296, 0, body);

    let y = 392;
    stories.forEach((s, i) => {
      if (s.section && s.section !== stories[i - 1]?.section) {
        type(27, 700);
        y = write([s.section], left, y, 0, accent) + 56;
      }
      const lead = i === 0;
      type(30, 700);
      write([rank(i + 1)], left, y + (lead ? 12 : 7), 0, green);
      type(lead ? 46 : 38, 700);
      y = write(wrap(ctx, s.title, room, lead ? 3 : 2), column, y, lead ? 64 : 54, ink);
      type(26);
      y = write(wrap(ctx, meta(s), room, 1), column, y + 8, 38, muted);
      const note = s.why || (lead ? blurb(s) : '');
      if (note) {
        const inset = s.why ? 24 : 0;
        type(29);
        const lines = wrap(ctx, note, room - inset, lead ? 3 : 2);
        if (inset) {
          ctx.fillStyle = green;
          ctx.fillRect(column, y + 18, 5, lines.length * 44 - 8);
        }
        y = write(lines, column + inset, y + 16, 44, body);
      }
      y += 34;
      if (i < stories.length - 1) {
        ctx.fillStyle = border;
        ctx.fillRect(column, y, room, 2);
      }
      y += 34;
    });
    return footer(ctx, kit, y, code, '阅读完整版，查看每条资讯的解读', 'AI 智探 · 今日精选', '每天早上 8 点，AI 编辑挑出值得看的资讯');
  }
  function paintArticle(ctx, piece, code, font) {
    const room = width - left * 2;
    const kit = sheet(ctx, font, piece.brief ? '今日精选' : '精选解读');
    const { type, write } = kit;
    type(28);
    let y = write(wrap(ctx, [piece.meta, piece.date].filter(Boolean).join(' · '), room, 1), left, 196, 40, muted);
    type(60, 700);
    y = write(wrap(ctx, piece.title, room, 4), left, y + 22, 84, ink);
    type(32);
    y = write(wrap(ctx, piece.lede, room, 6), left, y + 28, 54, body);
    if (piece.points.length) {
      ctx.fillStyle = border;
      ctx.fillRect(left, y + 40, room, 2);
      type(27, 700);
      y = write(['读完可以带走的'], left, y + 80, 0, accent) + 62;
      type(30);
      for (const point of piece.points) {
        const lines = wrap(ctx, point, room - 30, 3);
        ctx.fillStyle = green;
        ctx.fillRect(left, y + 1, 5, lines.length * 48 - 16);
        y = write(lines, left + 30, y, 48, ink) + 26;
      }
    }
    const [invite, name, line] = piece.brief
      ? ['在 AI 智探查看这条资讯', 'AI 智探 · 今日精选', '每天早上 8 点，AI 编辑挑出值得看的资讯']
      : ['在 AI 智探阅读全文', 'AI 智探 · 精选解读', '读过原文后整理，几分钟看完一条要闻'];
    return footer(ctx, kit, y + 46, code, invite, name, line);
  }
  function poster(draw, subject, address) {
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font').trim() || 'sans-serif';
    const code = qr(address) || qr(site);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 1;
    canvas.height = draw(canvas.getContext('2d'), subject, code, font);
    draw(canvas.getContext('2d'), subject, code, font);
    return canvas;
  }
  // What an article page says about itself.
  function current(root = document) {
    const el = root.querySelector('article.read');
    if (!el) return null;
    const text = (selector) => el.querySelector(selector)?.textContent.trim() || '';
    const source = el.querySelector('.read-source');
    return {
      sections: [...el.querySelectorAll('section:not(.read-points)')].map((part) => ({
        heading: part.querySelector('h2')?.textContent.trim() || '',
        paragraphs: [...part.querySelectorAll('p')].map((node) => node.textContent.trim()),
      })),
      url: source?.href || '',
      source: el.dataset.meta.split(' · ')[0],
      time: el.dataset.time,
      id: el.dataset.id,
      date: el.dataset.date,
      meta: el.dataset.meta,
      brief: 'brief' in el.dataset,
      title: text('h1'),
      lede: text('.read-lede'),
      points: [...el.querySelectorAll('.read-points li')].map((li) => li.textContent.trim()),
    };
  }

  let dialog;
  function frame(title, content, kind) {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'share-dialog';
      dialog.setAttribute('aria-labelledby', 'share-title');
      document.body.append(dialog);
    }
    dialog.className = kind || '';
    dialog.innerHTML = `<div class="share-bar"><h2 id="share-title">${esc(title)}</h2>
        <button class="iconbtn" data-share="close" aria-label="关闭">${glyph('close') || '✕'}</button></div>${content}`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function showPoster(draw, subject, address, { alt, file, hint }) {
    let canvas, image;
    try {
      canvas = poster(draw, subject, address);
      image = canvas.toDataURL('image/png');
    } catch {
      say('当前浏览器无法生成海报');
      return;
    }
    // Phones save an image by a long press. A download link does nothing inside WeChat.
    const touch = matchMedia('(hover: none)').matches;
    frame(
      '分享海报',
      `<div class="share-body"><img width="${canvas.width}" height="${canvas.height}" alt="${esc(alt)}"></div>
      <div class="share-foot"><span>${touch ? '长按图片保存，或直接转发给朋友' : hint}</span>
        ${touch ? '' : `<a class="share-save" download="${esc(file)}.png">${glyph('download', 17)}下载海报</a>`}</div>`,
    );
    dialog.querySelector('img').src = image;
    if (!touch) dialog.querySelector('a').href = image;
  }
  const clip = (piece) => [
    wechatArticle(piece),
    [piece.lede, ...piece.sections.flatMap((s) => [s.heading, ...s.paragraphs]), ...piece.points, piece.url]
      .filter(Boolean)
      .join('\n\n'),
  ];
  // What gets copied for each post. It is made ready before any button is pressed: a browser
  // only allows copying straight from a click.
  let posts = [];
  async function prepare(issue, post) {
    if (post.stories) {
      const part = { ...issue, stories: post.stories };
      return { title: post.title, body: [wechat(part, '工程与模型'), plain(part)] };
    }
    const s = post.story;
    let piece = null;
    if (s.page)
      try {
        const response = await fetch(page('', s.id), { cache: 'no-cache' });
        if (response.ok) piece = current(new DOMParser().parseFromString(await response.text(), 'text/html'));
      } catch {}
    if (!piece || piece.brief)
      piece = { brief: true, meta: meta(s), lede: blurb(s), sections: [], points: [], source: s.sourceName, url: s.url };
    return { title: post.title, body: clip(piece), brief: piece.brief };
  }

  async function showPublisher(issue) {
    const list = plan(issue);
    posts = [];
    frame(
      `发公众号 · ${list.length} 篇`,
      `<div class="share-body publish-body"><ol class="publish-list">${list
        .map(
          (post, i) => `<li><div><small>${esc(post.label)}</small><b>${esc(post.title)}</b></div>
            <button class="share-action" data-share="post-title" data-index="${i}" disabled>标题</button>
            <button class="share-action" data-share="post-body" data-index="${i}" disabled>正文</button></li>`,
        )
        .join('')}</ol></div>
      <div class="share-foot"><span>在公众号后台新建多图文，按顺序逐篇粘贴</span>
        <button class="share-action" data-share="digest" data-date="${esc(issue.date)}">复制整期长文</button></div>`,
      'publish',
    );
    const ready = await Promise.all(list.map((post) => prepare(issue, post)));
    posts = ready;
    for (const button of dialog.querySelectorAll('[data-index]')) button.disabled = false;
    ready.forEach((post, i) => {
      if (post.brief) dialog.querySelectorAll('.publish-list small')[i].append(' · 只有摘要');
    });
  }

  // Copies rich text, with plain text beside it for editors that take nothing else.
  async function copy(html, text, done) {
    // Copying a selection carries the formatting too, and works where the clipboard API
    // is missing: pages opened over plain HTTP or from a file, and in-app browsers.
    const select = () => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:-9999px;top:0;width:600px;background:#fff';
      box.innerHTML = html;
      (dialog?.open ? dialog : document.body).append(box);
      const selection = getSelection();
      selection.selectAllChildren(box);
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {}
      selection.removeAllRanges();
      box.remove();
      return copied;
    };
    let copied = false;
    // The API refuses an unfocused page, and by the time it has answered the click may
    // no longer count as a user action, so the choice is made up front.
    if (navigator.clipboard?.write && typeof ClipboardItem === 'function' && document.hasFocus()) {
      const blob = (type, body) => new Blob([body], { type });
      const item = { 'text/html': blob('text/html', html), 'text/plain': blob('text/plain', text) };
      copied = await navigator.clipboard.write([new ClipboardItem(item)]).then(() => true, select);
    } else copied = select();
    say(copied ? done : '浏览器不允许复制');
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (e.target === dialog) {
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
        return;
      }
      const button = e.target.closest('[data-share]');
      if (!button) return;
      const { share: action, date } = button.dataset;
      if (action === 'close') return dialog.close();
      if (action === 'wechat-title' || action === 'wechat-body') {
        const piece = current();
        if (!piece) return;
        if (action === 'wechat-title')
          void copy(`<span>${esc(piece.title)}</span>`, piece.title, '标题已复制');
        else void copy(...clip(piece), '正文已复制，到公众号编辑器里粘贴');
        return;
      }
      if (action === 'post-title' || action === 'post-body') {
        const post = posts[button.dataset.index];
        if (!post) return;
        button.classList.add('done');
        if (action === 'post-title') void copy(`<span>${esc(post.title)}</span>`, post.title, '标题已复制');
        else void copy(...post.body, '正文已复制，到公众号编辑器里粘贴');
        return;
      }
      if (action === 'article') {
        const piece = current();
        if (piece)
          showPoster(paintArticle, piece, page(home(), piece.id), {
            alt: `AI 智探 海报：${piece.title}`,
            file: 'ai-radar-' + piece.id,
            hint: '下载后可发给朋友或朋友圈，扫码回到这一页',
          });
        return;
      }
      const issue = (data.daily || []).find((entry) => entry.date === date);
      if (!issue) return;
      if (action === 'poster')
        showPoster(paint, issue, edition(home(), issue.date), {
          alt: `AI 智探 ${fullDate(issue.date)} 今日精选海报`,
          file: 'ai-radar-' + issue.date,
          hint: '下载后可发到朋友圈或微信群，扫码回到本期精选',
        });
      else if (action === 'wechat') void showPublisher(issue);
      else if (action === 'digest') void copy(wechat(issue), plain(issue), '已复制整期长文，到公众号编辑器里粘贴');
    });
    window.addEventListener('hashchange', () => dialog?.open && dialog.close());
    // On an article page the owner can take the article to the Official Account.
    const actions = owner && document.querySelector('.read-actions');
    if (actions && !document.querySelector('[data-brief]'))
      actions.insertAdjacentHTML(
        'beforeend',
        '<button class="share-action" data-share="wechat-title">复制标题</button><button class="share-action" data-share="wechat-body">复制公众号正文</button>',
      );
  }
  return {
    wechat,
    wechatArticle,
    plan,
    plain,
    qr,
    wrap,
    // The buttons shown beside the edition picker. Readers get the poster.
    actions(date) {
      return `${owner ? `<button class="share-action share-wechat" data-share="wechat" data-date="${esc(date)}" aria-label="发公众号" title="按篇复制，粘贴到公众号编辑器">${glyph('copy', 17)}<span>发公众号</span></button>` : ''}
          <button class="share-action" data-share="poster" data-date="${esc(date)}" aria-label="生成分享海报" title="生成分享海报">${glyph('image', 17)}<span>分享海报</span></button>`;
    },
  };
})();
