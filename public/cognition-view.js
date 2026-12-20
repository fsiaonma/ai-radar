'use strict';
// Reader for the Topic Agents' cognitive state. Deferred until app.js has installed esc, icon and stamp.
const cognition = (() => {
  let data = window.RADAR_COGNITION;
  const LEVEL = { low: '低', medium: '中', high: '高' };
  const KIND = {
    fact: '事实',
    inference: '推断',
    prediction: '预测',
    opinion: '观点',
  };
  const CHANGE = {
    formed: ['形成判断', 'new'],
    reinforced: ['得到佐证', 'up'],
    refined: ['修订表述', 'edit'],
    weakened: ['受到挑战', 'down'],
    contested: ['出现争议', 'down'],
    revised: ['推翻重写', 'turn'],
    retired: ['撤销判断', 'turn'],
    supported: ['假设获得支持', 'up'],
    dropped: ['放弃假设', 'turn'],
  };
  const OUTCOME = {
    updated: '认知已更新',
    no_update: '暂无足够证据更新认知',
    failed: '本轮研究未完成，认知保持不变',
  };
  const HYPOTHESIS = {
    open: '待验证',
    supported: '获得支持',
    weakened: '受到削弱',
    dropped: '已放弃',
  };
  const TIER = {
    official: '官方来源',
    media: '媒体',
    community: '社区',
    research: '论文',
  };
  const external = 'target="_blank" rel="noopener noreferrer"';
  const id = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]{1,39}$/.test(s);
  const when = (v) => (Number.isFinite(Date.parse(v)) ? stamp(v) : '');
  const link = (url) => {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch {
      return '';
    }
  };
  function valid(next) {
    return (
      next?.schema === 1 &&
      Number.isFinite(Date.parse(next.generatedAt)) &&
      Array.isArray(next.topics) &&
      Array.isArray(next.briefs) &&
      next.topics.every(
        (t) =>
          id(t?.id) &&
          typeof t.title === 'string' &&
          t.evidence &&
          typeof t.evidence === 'object' &&
          ['judgments', 'facts', 'hypotheses', 'conflicts', 'blindSpots', 'questions', 'evolution'].every(
            (k) => Array.isArray(t[k]),
          ),
      )
    );
  }
  if (!valid(data)) data = null;
  const topics = () => data?.topics || [];
  const find = (topicId) => topics().find((t) => t.id === topicId);
  const active = (t) => t.judgments.filter((j) => j.status !== 'retired');
  const rank = (j) => ['low', 'medium', 'high'].indexOf(j.confidence) * 1e13 + (Date.parse(j.updatedAt) || 0);
  const lead = (t) => active(t).toSorted((a, b) => rank(b) - rank(a))[0];
  const independent = (t) => new Set(Object.values(t.evidence).map((e) => e.independence)).size;

  const kind = (k) => '<span class="cg-kind cg-' + esc(k) + '">' + (KIND[k] || '推断') + '</span>';
  const level = (j) =>
    '<span class="cg-level cg-' +
    esc(j.confidence) +
    '" title="置信度由独立来源数量封顶">置信度 ' +
    (LEVEL[j.confidence] || '低') +
    '<i></i><i></i><i></i></span>';
  const change = (type) => {
    const [text, tone] = CHANGE[type] || [type, 'edit'];
    return '<span class="cg-change cg-' + tone + '">' + esc(text) + '</span>';
  };
  // Every claim on the page leads back to a verbatim quotation and its original page.
  function cites(topic, refs, label) {
    const rows = (refs || []).map((ref) => topic.evidence[ref]).filter((e) => e && link(e.url));
    if (!rows.length) return '';
    return (
      '<details class="cg-cites"><summary>' +
      esc(label || '证据') +
      ' ' +
      rows.length +
      ' 条 · ' +
      new Set(rows.map((e) => e.independence)).size +
      ' 个独立来源</summary><ol>' +
      rows
        .map(
          (e) =>
            '<li><blockquote>' +
            esc(e.quote) +
            '</blockquote><p>' +
            kind(e.kind) +
            '<a href="' +
            esc(link(e.url)) +
            '" ' +
            external +
            '>' +
            esc(e.sourceName || e.independence) +
            ' ' +
            icon('external', 13) +
            '</a><span>' +
            esc(TIER[e.tier] || '') +
            '</span><span>' +
            esc((e.publishedAt || '').slice(0, 10)) +
            '</span><code>' +
            esc(e.id) +
            '</code></p></li>',
        )
        .join('') +
      '</ol></details>'
    );
  }
  const human = (row) =>
    '<span class="cg-human">人工提出' + (row.author ? ' · ' + esc(row.author) : '') + '</span>';
  const empty = (text) => '<p class="cg-none">' + esc(text) + '</p>';
  const block = (title, note, body, anchor) =>
    '<section class="cg-block"' +
    (anchor ? ' id="' + anchor + '"' : '') +
    '><h2>' +
    esc(title) +
    (note ? '<small>' + esc(note) + '</small>' : '') +
    '</h2>' +
    body +
    '</section>';

  function changeRow(topic, v, withTopic) {
    const before = v.before?.statement;
    const same = before && before === v.after.statement;
    const shift =
      v.before?.confidence && v.before.confidence !== v.after.confidence
        ? '<span class="cg-shift">置信度 ' +
          LEVEL[v.before.confidence] +
          ' → ' +
          LEVEL[v.after.confidence] +
          '</span>'
        : '';
    return (
      '<li class="cg-step"><div class="cg-when"><time>' +
      when(v.at) +
      '</time>' +
      change(v.type) +
      (withTopic
        ? '<a href="#topic/' + esc(topic.id) + '">' + esc(topic.title) + '</a>'
        : '<code>' + esc(v.target) + '</code>') +
      shift +
      '</div>' +
      (before && !same ? '<p class="cg-before"><b>原判断</b>' + esc(before) + '</p>' : '') +
      '<p class="cg-after"><b>' +
      (before ? (same ? '判断' : '新判断') : '判断') +
      '</b>' +
      esc(v.after.statement) +
      '</p><p class="cg-why"><b>为什么变化</b>' +
      esc(v.reason) +
      '</p>' +
      (v.note ? '<p class="cg-why"><b>证据门控</b>' + esc(v.note) + '</p>' : '') +
      (v.review?.note ? '<p class="cg-why"><b>独立复核</b>' + esc(v.review.note) + '</p>' : '') +
      (v.uncertainties?.length
        ? '<p class="cg-why"><b>不确定性</b>' + v.uncertainties.map(esc).join('；') + '</p>'
        : '') +
      cites(topic, v.evidence, '依据') +
      '</li>'
    );
  }

  function home() {
    if (!topics().length)
      return '<section class="cg-hero"><h1>行业认知</h1><p>还没有研究结果。Topic Agent 完成第一轮研究后，这里会显示各议题的当前判断与演变记录。</p><a class="pill" href="#home">先看最新资讯</a></section>';
    const list = topics();
    const sum = (fn) => list.reduce((n, t) => n + fn(t), 0);
    const changes = list
      .flatMap((t) => t.evolution.map((v) => [t, v]))
      .sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
      .slice(0, 8);
    const questions = list
      .flatMap((t) => t.questions.filter((q) => q.status === 'open').map((q) => [t, q]))
      .sort(
        (a, b) =>
          (b[1].origin === 'human') - (a[1].origin === 'human') ||
          Date.parse(b[1].addedAt) - Date.parse(a[1].addedAt),
      );
    // One topic must not crowd out the rest.
    const picked = [];
    for (const row of questions)
      if (picked.filter((p) => p[0] === row[0]).length < 2 && picked.length < 8) picked.push(row);
    const brief = data.briefs[0];
    return (
      '<section class="cg-hero"><p class="cg-eyebrow">AI 行业认知引擎</p><h1>' +
      list.length +
      ' 个议题正在被持续研究</h1><p>每个议题由一个 Topic Agent 长期负责。它读取新资讯、核对原文、与已有判断对比，只在证据足够时更新认知。</p><dl class="cg-stats"><div><dt>当前判断</dt><dd>' +
      sum((t) => active(t).length) +
      '</dd></div><div><dt>可追溯证据</dt><dd>' +
      sum((t) => Object.keys(t.evidence).length) +
      '</dd></div><div><dt>认知变化</dt><dd>' +
      sum((t) => t.evolution.length) +
      '</dd></div><div><dt>累计研究</dt><dd>' +
      sum((t) => t.runs?.count || 0) +
      ' 轮</dd></div><div><dt>最近更新</dt><dd class="cg-small">' +
      when(data.generatedAt) +
      '</dd></div></dl></section>' +
      (brief
        ? '<a class="cg-briefbar" href="#brief"><span>今日研究简报 · ' +
          esc(brief.date) +
          '</span><strong>' +
          esc(brief.headline || '查看今日简报') +
          '</strong>' +
          icon('arrow', 16) +
          '</a>'
        : '') +
      block(
        '正在研究的议题',
        '点击进入认知全景',
        '<div class="cg-topics">' +
          list
            .map((t) => {
              const j = lead(t);
              const last = t.lastResearch;
              return (
                '<a class="cg-topic" href="#topic/' +
                esc(t.id) +
                '"><h3>' +
                esc(t.title) +
                '</h3>' +
                (j
                  ? '<p class="cg-lead">' +
                    esc(j.statement) +
                    '</p><p class="cg-tags">' +
                    kind(j.type) +
                    level(j) +
                    (j.status === 'contested' ? '<span class="cg-change cg-down">存在争议</span>' : '') +
                    '</p>'
                  : '<p class="cg-lead cg-none">尚未形成达到证据门槛的判断。</p>') +
                '<p class="cg-foot"><span>v' +
                esc(t.version) +
                '</span><span>' +
                active(t).length +
                ' 个判断</span><span>' +
                Object.keys(t.evidence).length +
                ' 条证据</span><span>' +
                (last ? esc(OUTCOME[last.outcome] || '') + ' · ' + when(last.at) : '等待首轮研究') +
                '</span></p></a>'
              );
            })
            .join('') +
          '</div>',
      ) +
      '<div class="cg-cols">' +
      block(
        '近期认知变化',
        '每次变化都记录原判断、新判断、原因与证据',
        changes.length
          ? '<ol class="cg-timeline">' + changes.map(([t, v]) => changeRow(t, v, true)).join('') + '</ol>'
          : empty('还没有认知变化记录。'),
      ) +
      block(
        '接下来值得关注的问题',
        '决定下一轮研究方向',
        picked.length
          ? '<ul class="cg-questions">' +
              picked
                .map(
                  ([t, q]) =>
                    '<li><p>' +
                    esc(q.text) +
                    '</p><a href="#topic/' +
                    esc(t.id) +
                    '/next">' +
                    esc(t.title) +
                    '</a>' +
                    (q.origin === 'human'
                      ? human(q)
                      : q.origin === 'agent'
                        ? '<span class="cg-by">Agent 反思</span>'
                        : '') +
                    '</li>',
                )
                .join('') +
              '</ul>'
          : empty('暂无待研究问题。'),
      ) +
      '</div>'
    );
  }

  function topic(topicId) {
    const t = find(topicId);
    if (!t)
      return '<section class="cg-hero"><h1>没有找到这个议题</h1><a class="pill" href="#insight">返回行业认知</a></section>';
    const judgments = active(t).toSorted((a, b) => rank(b) - rank(a));
    const retired = t.judgments.filter((j) => j.status === 'retired');
    const hypotheses = t.hypotheses.filter((h) => h.status !== 'dropped');
    const conflicts = t.conflicts.filter((c) => c.status === 'open');
    const questions = t.questions.filter((q) => q.status === 'open');
    const answered = t.questions.filter((q) => q.status === 'resolved');
    const last = t.lastResearch;
    const run = t.runLog?.find((r) => r.id === last?.runId);
    const doubts = judgments.flatMap((j) => (j.uncertainties || []).map((u) => [j, u]));
    const tile = (n, label, anchor) =>
      '<a href="#topic/' + esc(t.id) + '/' + anchor + '"><dd>' + n + '</dd><dt>' + label + '</dt></a>';
    return (
      '<a class="cg-back" href="#insight">' +
      icon('arrow', 15) +
      '行业认知</a><section class="cg-hero cg-detail"><p class="cg-eyebrow">研究议题 · 认知版本 v' +
      esc(t.version) +
      '</p><h1>' +
      esc(t.title) +
      '</h1><p>' +
      esc(t.definition) +
      '</p><p class="cg-goal"><b>研究目标</b>' +
      esc(t.goal) +
      '</p><p class="cg-foot"><span>累计研究 ' +
      (t.runs?.count || 0) +
      ' 轮</span><span>最近更新 ' +
      when(t.updatedAt) +
      '</span><span>每 ' +
      esc(t.cadenceHours) +
      ' 小时复查</span><a href="research/' +
      esc(t.id) +
      '.md" ' +
      external +
      '>Markdown 全文</a></p><dl class="cg-stats cg-map">' +
      tile(judgments.length, '核心判断', 'judgments') +
      tile(t.facts.length, '已知事实', 'facts') +
      tile(hypotheses.length, '待验证假设', 'hypotheses') +
      tile(conflicts.length + judgments.filter((j) => j.status === 'contested').length, '争议', 'disputes') +
      tile(t.blindSpots.length, '认知盲区', 'next') +
      tile(questions.length, '待研究问题', 'next') +
      tile(
        Object.keys(t.evidence).length + '<small> / ' + independent(t) + ' 源</small>',
        '证据 / 独立来源',
        'judgments',
      ) +
      '</dl></section>' +
      block(
        '核心判断与证据',
        '判断属于推断，不等于事实',
        judgments.length
          ? judgments
              .map(
                (j) =>
                  '<article class="cg-judgment' +
                  (j.status === 'contested' ? ' cg-contested' : '') +
                  '"><p class="cg-tags"><code>' +
                  esc(j.id) +
                  '</code>' +
                  kind(j.type) +
                  level(j) +
                  (j.status === 'contested' ? '<span class="cg-change cg-down">存在争议</span>' : '') +
                  '<span class="cg-date">形成于 ' +
                  when(j.formedAt) +
                  (j.updatedAt !== j.formedAt ? ' · 更新于 ' + when(j.updatedAt) : '') +
                  '</span></p><h3>' +
                  esc(j.statement) +
                  '</h3>' +
                  cites(t, j.supporting, '支持证据') +
                  cites(t, j.challenging, '反面证据') +
                  (j.uncertainties?.length
                    ? '<p class="cg-why"><b>不确定性</b>' + j.uncertainties.map(esc).join('；') + '</p>'
                    : '') +
                  '</article>',
              )
              .join('')
          : empty('尚未形成达到证据门槛的判断。证据不足时，Agent 不会强行给出结论。'),
        'judgments',
      ) +
      block(
        '最近一次研究',
        last ? when(last.at) : '',
        last
          ? '<article class="cg-run"><p class="cg-tags"><span class="cg-change cg-' +
              (last.outcome === 'updated' ? 'up' : last.outcome === 'failed' ? 'down' : 'edit') +
              '">' +
              esc(OUTCOME[last.outcome] || last.outcome) +
              '</span><span>读取 ' +
              (last.signals || 0) +
              ' 条新资讯</span><span>新增证据 ' +
              (last.evidenceAdded || 0) +
              ' 条</span><span>采纳 ' +
              (last.changes?.length || 0) +
              ' 项认知变化</span><span>拦截 ' +
              (last.rejected || 0) +
              ' 项</span>' +
              (last.usage?.totalTokens
                ? '<span>' + last.usage.totalTokens.toLocaleString('en-US') + ' tokens</span>'
                : '') +
              '</p><p>' +
              esc(last.summary || last.reason || '') +
              '</p>' +
              (run?.rejected?.length
                ? '<details class="cg-cites"><summary>被证据门控或独立复核拦截的 ' +
                  run.rejected.length +
                  ' 项提议</summary><ol>' +
                  run.rejected
                    .map(
                      (r) =>
                        '<li><p class="cg-after">' +
                        esc(r.statement || r.target || r.kind) +
                        '</p><p class="cg-why"><b>未采纳原因</b>' +
                        esc(r.reason) +
                        '</p></li>',
                    )
                    .join('') +
                  '</ol></details>'
                : '') +
              '</article>'
          : empty('等待首轮研究。'),
        'latest',
      ) +
      block(
        '已知事实',
        '每条都有原文引文',
        t.facts.length
          ? '<ul class="cg-list">' +
              t.facts
                .map(
                  (f) =>
                    '<li>' +
                    kind('fact') +
                    '<p>' +
                    esc(f.statement) +
                    '</p>' +
                    cites(t, f.evidence, '原文') +
                    '</li>',
                )
                .join('') +
              '</ul>'
          : empty('暂无已核实的事实。'),
        'facts',
      ) +
      block(
        '尚未验证的假设',
        '包括人工提出的观点，同样需要证据',
        hypotheses.length
          ? '<ul class="cg-list">' +
              hypotheses
                .map(
                  (h) =>
                    '<li>' +
                    kind(h.kind) +
                    '<p>' +
                    esc(h.statement) +
                    '</p><p class="cg-tags"><span class="cg-by">' +
                    esc(HYPOTHESIS[h.status] || h.status) +
                    '</span>' +
                    (h.origin === 'human' ? human(h) : '') +
                    '</p>' +
                    cites(t, h.evidence, '相关证据') +
                    '</li>',
                )
                .join('') +
              '</ul>'
          : empty('暂无待验证假设。'),
        'hypotheses',
      ) +
      block(
        '争议与不确定性',
        '相互冲突的证据会被保留，而不是被抹平',
        (conflicts.length
          ? '<ul class="cg-list">' +
            conflicts
              .map(
                (c) =>
                  '<li><span class="cg-change cg-down">证据冲突</span><p>' +
                  esc(c.description) +
                  '</p>' +
                  (c.proposed ? '<p class="cg-why"><b>未被采纳的改写</b>' + esc(c.proposed) + '</p>' : '') +
                  cites(t, c.evidence, '冲突证据') +
                  '</li>',
              )
              .join('') +
            '</ul>'
          : empty('目前没有记录到相互冲突的证据。')) +
          (doubts.length
            ? '<h4>各判断的不确定性</h4><ul class="cg-plain">' +
              doubts.map(([j, u]) => '<li><code>' + esc(j.id) + '</code>' + esc(u) + '</li>').join('') +
              '</ul>'
            : ''),
        'disputes',
      ) +
      block(
        '下一步研究方向',
        'Agent 反思得到的盲区与问题',
        (t.blindSpots.length
          ? '<h4>认知盲区</h4><ul class="cg-plain">' +
            t.blindSpots.map((b) => '<li>' + esc(b.text) + '</li>').join('') +
            '</ul>'
          : '') +
          (questions.length
            ? '<h4>待研究问题</h4><ul class="cg-plain">' +
              questions
                .map(
                  (q) =>
                    '<li>' +
                    esc(q.text) +
                    (q.origin === 'human'
                      ? human(q)
                      : q.origin === 'agent'
                        ? '<span class="cg-by">Agent 反思</span>'
                        : '<span class="cg-by">议题设定</span>') +
                    '</li>',
                )
                .join('') +
              '</ul>'
            : empty('暂无待研究问题。')) +
          (answered.length
            ? '<h4>已有答案的问题</h4><ul class="cg-list">' +
              answered
                .map(
                  (q) =>
                    '<li><p><b>' +
                    esc(q.text) +
                    '</b></p><p>' +
                    esc(q.answer) +
                    '</p>' +
                    cites(t, q.evidence, '依据') +
                    '</li>',
                )
                .join('') +
              '</ul>'
            : ''),
        'next',
      ) +
      block(
        '认知演变时间线',
        '从新到旧',
        t.evolution.length
          ? '<ol class="cg-timeline">' +
              t.evolution
                .toReversed()
                .map((v) => changeRow(t, v, false))
                .join('') +
              '</ol>' +
              (retired.length
                ? '<p class="cg-none">已撤销 ' + retired.length + ' 个判断，记录保留在时间线中。</p>'
                : '')
          : empty('还没有认知变化记录。'),
        'history',
      ) +
      block(
        '研究记录',
        '最近 ' + (t.runLog?.length || 0) + ' 轮',
        t.runLog?.length
          ? '<div class="cg-table"><table><thead><tr><th>时间</th><th>结果</th><th>新资讯</th><th>新证据</th><th>采纳</th><th>拦截</th><th>工具调用</th><th>Tokens</th></tr></thead><tbody>' +
              t.runLog
                .map(
                  (r) =>
                    '<tr><td>' +
                    when(r.at) +
                    '</td><td>' +
                    esc(OUTCOME[r.outcome] || r.outcome) +
                    (r.error ? '<br><small>' + esc(r.error) + '</small>' : '') +
                    '</td><td>' +
                    r.signals +
                    '</td><td>' +
                    r.evidence +
                    '</td><td>' +
                    r.applied +
                    '</td><td>' +
                    r.rejected.length +
                    '</td><td>' +
                    r.tools.length +
                    '</td><td>' +
                    (r.tokens || 0).toLocaleString('en-US') +
                    '</td></tr>',
                )
                .join('') +
              '</tbody></table></div>'
          : empty('暂无研究记录。'),
        'runs',
      )
    );
  }

  const SECTIONS = [
    ['changes', '今日最值得关注的行业变化'],
    ['validated', '得到进一步验证的历史判断'],
    ['revisit', '需要重新审视的判断'],
    ['disputes', '值得深入讨论的争议'],
    ['career', '与程序员职业发展相关的启示'],
    ['live', '适合直播讨论的核心问题'],
  ];
  function brief(date) {
    const list = data?.briefs || [];
    const b = list.find((x) => x.date === date) || list[0];
    if (!b)
      return '<section class="cg-hero"><h1>研究简报</h1><p>还没有简报。简报只从 Topic Agent 的真实研究结果生成，首轮研究完成后出现。</p><a class="pill" href="#insight">返回行业认知</a></section>';
    return (
      '<section class="cg-hero cg-detail"><p class="cg-eyebrow">每日研究简报 · ' +
      esc(b.date) +
      '</p><h1>' +
      esc(b.headline || '今日研究简报') +
      '</h1><p>内容全部来自 Topic Agent 当期的研究记录，每一条都可以回到对应议题与证据。没有达到证据门槛的栏目会留空。</p><p class="cg-foot"><span>生成于 ' +
      when(b.generatedAt) +
      '</span><span>' +
      (b.mode === 'agent' ? '由简报编辑 Agent 撰写并经引用校验' : '按研究记录直接汇编') +
      '</span><a href="briefs/' +
      esc(b.date) +
      '.md" ' +
      external +
      '>Markdown 全文</a></p>' +
      (list.length > 1
        ? '<p class="cg-dates">' +
          list
            .map(
              (x) =>
                '<a href="#brief/' +
                esc(x.date) +
                '"' +
                (x === b ? ' class="current"' : '') +
                '>' +
                esc(x.date.slice(5)) +
                '</a>',
            )
            .join('') +
          '</p>'
        : '') +
      '</section>' +
      SECTIONS.map(([key, title]) => {
        const items = b.sections?.[key] || [];
        return block(
          title,
          '',
          items.length
            ? '<ul class="cg-list">' +
                items
                  .map((item) => {
                    const seen = new Set();
                    return (
                      '<li><p>' +
                      esc(item.text) +
                      '</p><p class="cg-tags">' +
                      item.refs
                        .filter((r) => find(r.topic) && !seen.has(r.topic + r.id) && seen.add(r.topic + r.id))
                        .map(
                          (r) =>
                            '<a class="cg-ref" href="#topic/' +
                            esc(r.topic) +
                            '">' +
                            esc(r.topicTitle) +
                            ' <code>' +
                            esc(r.id) +
                            '</code></a>',
                        )
                        .join('') +
                      '</p>' +
                      item.refs
                        .filter(
                          (r, i, all) => find(r.topic) && all.findIndex((o) => o.topic === r.topic) === i,
                        )
                        .map((r) =>
                          cites(
                            find(r.topic),
                            [
                              ...new Set(
                                item.refs.filter((o) => o.topic === r.topic).flatMap((o) => o.evidence || []),
                              ),
                            ],
                            '原始证据',
                          ),
                        )
                        .join('') +
                      '</li>'
                    );
                  })
                  .join('') +
                '</ul>'
            : empty('本期没有达到证据门槛的内容。'),
        );
      }).join('')
    );
  }

  return {
    valid,
    home,
    topic,
    brief,
    available: () => topics().length > 0,
    generatedAt: () => data?.generatedAt || '',
    update(next) {
      if (!valid(next) || Date.parse(next.generatedAt) <= Date.parse(data?.generatedAt || 0)) return false;
      data = window.RADAR_COGNITION = next;
      return true;
    },
  };
})();
