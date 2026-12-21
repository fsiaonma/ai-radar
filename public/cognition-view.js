'use strict';
// Reader for the Topic Agents' conclusions, the daily brief and the career report. Deferred until app.js has installed esc, icon and stamp.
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
            '</span></p></li>',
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

  // The employment report of each daily edition is shown under this topic.
  const CAREER = 'programmer-career';
  const jobs = (date) => (typeof reports === 'undefined' ? '' : reports.employment(date));

  // One change to a conclusion. The full form adds the review trail kept for the research record.
  function changeRow(topic, v, full) {
    const before = v.before?.statement;
    const rewritten = before && before !== v.after.statement;
    const shift =
      v.before?.confidence && v.before.confidence !== v.after.confidence
        ? `<span class="cg-shift">置信度 ${LEVEL[v.before.confidence]} → ${LEVEL[v.after.confidence]}</span>`
        : '';
    return `<li class="cg-step">
      <div class="cg-when"><time>${when(v.at)}</time>${change(v.type)}${shift}</div>
      ${rewritten ? `<p class="cg-before"><b>原结论</b>${esc(before)}</p>` : ''}
      <p class="cg-after"><b>${rewritten ? '新结论' : '结论'}</b>${esc(v.after.statement)}</p>
      <p class="cg-why"><b>原因</b>${esc(v.reason)}</p>
      ${full && v.note ? `<p class="cg-why"><b>证据检查</b>${esc(v.note)}</p>` : ''}
      ${full && v.review?.note ? `<p class="cg-why"><b>独立复核</b>${esc(v.review.note)}</p>` : ''}
      ${full && v.uncertainties?.length ? `<p class="cg-why"><b>还不确定</b>${v.uncertainties.map(esc).join('；')}</p>` : ''}
      ${cites(topic, v.evidence, '依据')}
    </li>`;
  }

  // Sentences of the daily brief. Each one leads back to its topic and the quotations behind it.
  function briefItems(items) {
    return `<ul class="cg-plain cg-brief">${items
      .map((item) => {
        const refs = item.refs.filter(
          (r, i, all) => find(r.topic) && all.findIndex((o) => o.topic === r.topic) === i,
        );
        return `<li><p>${esc(item.text)}</p>
          ${refs
            .map((r) =>
              cites(
                find(r.topic),
                [...new Set(item.refs.filter((o) => o.topic === r.topic).flatMap((o) => o.evidence || []))],
                '原始证据',
              ),
            )
            .join('')}
          ${refs.length ? `<p class="cg-tags">${refs.map((r) => `<a class="cg-ref" href="#topic/${esc(r.topic)}">${esc(find(r.topic).title)}</a>`).join('')}</p>` : ''}
        </li>`;
      })
      .join('')}</ul>`;
  }

  const MORE = [
    ['validated', '得到进一步验证的判断', '得到验证'],
    ['revisit', '需要重新审视的判断', '需要重新审视'],
    ['disputes', '存在争议的地方', '存在争议'],
    ['live', '值得继续思考的问题', '待思考的问题'],
  ];
  function home(date) {
    const list = topics();
    if (!list.length)
      return '<section class="cg-hero"><h1>趋势洞察</h1><p>还没有研究结果。首轮研究结束后，这里会显示各议题的结论和每天的简报。</p><a class="pill" href="#home">先看最新资讯</a></section>';
    const brief = data.briefs.find((b) => b.date === date) || data.briefs[0];
    const part = (key) => brief?.sections?.[key] || [];
    const more = MORE.filter(([key]) => part(key).length);
    // Say where the changes really come from: one busy topic can account for all of them.
    const sources = [...new Set(part('changes').flatMap((item) => item.refs.map((r) => r.topic)))].filter(find);
    const origin =
      sources.length > 1
        ? '来自 ' + sources.length + ' 个议题的最新研究'
        : sources.length
          ? '本期均来自「' + find(sources[0]).title + '」'
          : '';
    // The title is one short line. A long sentence from an older brief is shown as the explanation instead.
    const short = [...(brief?.headline || '')].length <= 24;
    const headline =
      (short && brief?.headline) ||
      (sources.length ? '本期 ' + sources.length + ' 个议题有新变化' : list.length + ' 个议题正在被持续研究');
    const summary = brief?.summary || (short ? '' : brief.headline);
    const dates =
      brief &&
      `<span class="report-picker"><select class="report-select" id="edition" aria-label="选择简报日期">${data.briefs
        .map(
          (b, i) =>
            `<option value="${esc(b.date)}"${b === brief ? ' selected' : ''}>${esc(b.date)}${i ? '' : ' · 最新'}</option>`,
        )
        .join('')}</select>${icon('down', 18)}</span>`;
    return `<section class="cg-hero">
        <div class="cg-head"><p class="cg-eyebrow">趋势洞察${brief ? ' · ' + esc(brief.date) + ' 简报' : ''}</p>${dates || ''}</div>
        <h1>${esc(headline)}</h1>
        ${summary ? `<p class="cg-summary">${esc(summary)}</p>` : ''}
        <p class="cg-note">AI 每天阅读新资讯，更新对 ${list.length} 个长期议题的判断。这里先给结论，依据和研究过程可以展开查看。</p>
        <p class="cg-foot"><span>更新于 ${when(data.generatedAt)}</span>
          ${brief ? `<a href="briefs/${esc(brief.date)}.md" ${external}>下载简报</a>` : ''}</p>
      </section>
      ${part('changes').length ? block('近期变化', origin, briefItems(part('changes'))) : ''}
      ${block(
        '长期议题',
        '点开看结论和依据',
        `<div class="cg-topics">${list
          .map((t) => {
            const j = lead(t);
            return `<a class="cg-topic" href="#topic/${esc(t.id)}">
              <h3>${esc(t.title)}</h3>
              ${
                j
                  ? `<p class="cg-lead">${esc(j.statement)}</p>`
                  : '<p class="cg-lead cg-none">证据还不够，暂时没有结论。</p>'
              }
              <p class="cg-foot">${j ? level(j) : ''}<span>${active(t).length} 条结论</span>
                ${t.id === CAREER && jobs('') ? '<span>含招聘数据与分岗建议</span>' : ''}
                <span>更新于 ${when(t.updatedAt)}</span></p>
            </a>`;
          })
          .join('')}</div>`,
      )}
      ${
        more.length
          ? `<details class="cg-process"><summary><b>简报的其余内容</b><small>${more
              .map(([key, , short]) => short + ' ' + part(key).length)
              .join(' · ')}</small></summary>
              ${more.map(([key, title]) => block(title, '', briefItems(part(key)))).join('')}
            </details>`
          : ''
      }`;
  }

  function topic(topicId, date) {
    const t = find(topicId);
    const back = `<a class="cg-back" href="#insight">${icon('arrow', 15)}趋势洞察</a>`;
    const career = topicId === CAREER ? jobs(date) : '';
    const report = career ? `<section class="cg-block">${career}</section>` : '';
    if (!t)
      return career
        ? `${back}<section class="cg-hero cg-detail"><p class="cg-eyebrow">长期议题</p><h1>AI 时代程序员的职业出路</h1>
            <p>这个议题的研究还没有结果，先看每期的招聘数据与分岗建议。</p></section>${report}`
        : '<section class="cg-hero"><h1>没有找到这个议题</h1><a class="pill" href="#insight">返回趋势洞察</a></section>';
    const judgments = active(t).toSorted((a, b) => rank(b) - rank(a));
    const retired = t.judgments.filter((j) => j.status === 'retired');
    const hypotheses = t.hypotheses.filter((h) => h.status !== 'dropped');
    const conflicts = t.conflicts.filter((c) => c.status === 'open');
    const questions = t.questions.filter((q) => q.status === 'open');
    const answered = t.questions.filter((q) => q.status === 'resolved');
    const last = t.lastResearch;
    const recent = t.evolution.toReversed().slice(0, 3);
    const tips = topicId === CAREER ? data.briefs[0]?.sections?.career || [] : [];
    const by = (q) =>
      q.origin === 'human'
        ? human(q)
        : `<span class="cg-by">${q.origin === 'agent' ? '研究中提出' : '议题设定'}</span>`;
    return `${back}
      <section class="cg-hero cg-detail">
        <p class="cg-eyebrow">长期议题</p>
        <h1>${esc(t.title)}</h1>
        <p>${esc(t.definition)}</p>
        <p class="cg-goal"><b>研究目标</b>${esc(t.goal)}</p>
        <p class="cg-foot"><span>已研究 ${t.runs?.count || 0} 轮</span><span>最近更新 ${when(t.updatedAt)}</span>
          <a href="research/${esc(t.id)}.md" ${external}>下载全文</a></p>
      </section>
      ${block(
        '当前结论',
        judgments.length ? `共 ${judgments.length} 条，把握大的在前` : '',
        judgments.length
          ? judgments
              .map(
                (j) => `<article class="cg-judgment${j.status === 'contested' ? ' cg-contested' : ''}">
                  <h3>${esc(j.statement)}</h3>
                  <p class="cg-tags">${level(j)}
                    ${j.status === 'contested' ? '<span class="cg-change cg-down">存在争议</span>' : ''}
                    <span class="cg-date">更新于 ${when(j.updatedAt)}</span></p>
                  ${j.uncertainties?.length ? `<p class="cg-why"><b>还不确定</b>${j.uncertainties.map(esc).join('；')}</p>` : ''}
                  ${cites(t, j.supporting, '支持证据')}${cites(t, j.challenging, '反面证据')}
                </article>`,
              )
              .join('')
          : empty('证据还不够，暂时没有结论。'),
        'judgments',
      )}
      ${tips.length ? block('对程序员的启示', data.briefs[0].date + ' 简报', briefItems(tips)) : ''}
      ${report}
      ${block(
        '最近变化',
        last ? '最近一次研究 ' + when(last.at) : '',
        (last
          ? `<article class="cg-run">
              <p class="cg-tags"><span class="cg-change cg-${last.outcome === 'updated' ? 'up' : last.outcome === 'failed' ? 'down' : 'edit'}">${esc(OUTCOME[last.outcome] || last.outcome)}</span>
                <span>读了 ${last.signals || 0} 条新资讯</span><span>新增 ${last.evidenceAdded || 0} 条证据</span></p>
              <p>${esc(last.summary || last.reason || '')}</p>
            </article>`
          : empty('等待首轮研究。')) +
          (recent.length
            ? `<ol class="cg-timeline">${recent.map((v) => changeRow(t, v)).join('')}</ol>
               ${t.evolution.length > recent.length ? `<a class="cg-all" href="#topic/${esc(t.id)}/history">查看全部 ${t.evolution.length} 条变化 ${icon('arrow', 14)}</a>` : ''}`
            : ''),
        'latest',
      )}
      <details class="cg-process">
        <summary><b>研究过程与依据</b><small>事实 ${t.facts.length} · 待验证假设 ${hypotheses.length} · 争议 ${conflicts.length} · 待研究问题 ${questions.length} · 变化记录 ${t.evolution.length}</small></summary>
        ${block(
          '已知事实',
          '每条都有原文引文',
          t.facts.length
            ? `<ul class="cg-list">${t.facts.map((f) => `<li><p>${esc(f.statement)}</p>${cites(t, f.evidence, '原文')}</li>`).join('')}</ul>`
            : empty('暂无已核实的事实。'),
          'facts',
        )}
        ${block(
          '待验证的假设',
          '包括人工提出的观点，同样需要证据',
          hypotheses.length
            ? `<ul class="cg-list">${hypotheses
                .map(
                  (h) => `<li><p>${esc(h.statement)}</p>
                    <p class="cg-tags">${kind(h.kind)}<span class="cg-by">${esc(HYPOTHESIS[h.status] || h.status)}</span>${h.origin === 'human' ? human(h) : ''}</p>
                    ${cites(t, h.evidence, '相关证据')}</li>`,
                )
                .join('')}</ul>`
            : empty('暂无待验证假设。'),
          'hypotheses',
        )}
        ${block(
          '争议',
          '相互冲突的证据会保留下来',
          conflicts.length
            ? `<ul class="cg-list">${conflicts
                .map(
                  (c) => `<li><p>${esc(c.description)}</p>
                    ${c.proposed ? `<p class="cg-why"><b>未被采纳的改写</b>${esc(c.proposed)}</p>` : ''}
                    ${cites(t, c.evidence, '冲突证据')}</li>`,
                )
                .join('')}</ul>`
            : empty('目前没有记录到相互冲突的证据。'),
          'disputes',
        )}
        ${block(
          '下一步研究方向',
          '',
          (t.blindSpots.length
            ? `<h4>还没看清的地方</h4><ul class="cg-plain">${t.blindSpots.map((b) => `<li>${esc(b.text)}</li>`).join('')}</ul>`
            : '') +
            (questions.length
              ? `<h4>待研究问题</h4><ul class="cg-plain">${questions.map((q) => `<li>${esc(q.text)}${by(q)}</li>`).join('')}</ul>`
              : empty('暂无待研究问题。')) +
            (answered.length
              ? `<h4>已有答案的问题</h4><ul class="cg-list">${answered
                  .map(
                    (q) =>
                      `<li><p><b>${esc(q.text)}</b></p><p>${esc(q.answer)}</p>${cites(t, q.evidence, '依据')}</li>`,
                  )
                  .join('')}</ul>`
              : ''),
          'next',
        )}
        ${block(
          '全部变化记录',
          '从新到旧',
          t.evolution.length
            ? `<ol class="cg-timeline">${t.evolution
                .toReversed()
                .map((v) => changeRow(t, v, true))
                .join('')}</ol>
               ${retired.length ? `<p class="cg-none">已撤销 ${retired.length} 条结论，记录保留在上面。</p>` : ''}`
            : empty('还没有变化记录。'),
          'history',
        )}
        ${block(
          '研究记录',
          '每一轮读了多少、采纳了多少',
          t.runLog?.length
            ? `<div class="cg-table"><table>
                <thead><tr><th>时间</th><th>结果</th><th>新资讯</th><th>新证据</th><th>采纳</th><th>未采纳</th><th>Tokens</th></tr></thead>
                <tbody>${t.runLog
                  .map(
                    (r) => `<tr><td>${when(r.at)}</td>
                      <td>${esc(OUTCOME[r.outcome] || r.outcome)}${r.error ? '<br><small>' + esc(r.error) + '</small>' : ''}</td>
                      <td>${r.signals}</td><td>${r.evidence}</td><td>${r.applied}</td><td>${r.rejected.length}</td>
                      <td>${(r.tokens || 0).toLocaleString('en-US')}</td></tr>`,
                  )
                  .join('')}</tbody></table></div>
               ${t.runLog
                 .filter((r) => r.rejected.length)
                 .map(
                   (r) => `<details class="cg-cites"><summary>${when(r.at)} 有 ${r.rejected.length} 项提议因证据不足未被采纳</summary><ol>${r.rejected
                     .map(
                       (x) =>
                         `<li><p class="cg-after">${esc(x.statement || x.target || x.kind)}</p><p class="cg-why"><b>原因</b>${esc(x.reason)}</p></li>`,
                     )
                     .join('')}</ol></details>`,
                 )
                 .join('')}`
            : empty('暂无研究记录。'),
          'runs',
        )}
      </details>`;
  }

  return {
    valid,
    home,
    topic,
    career: CAREER,
    available: () => topics().length > 0,
    generatedAt: () => data?.generatedAt || '',
    update(next) {
      if (!valid(next) || Date.parse(next.generatedAt) <= Date.parse(data?.generatedAt || 0)) return false;
      data = window.RADAR_COGNITION = next;
      return true;
    },
  };
})();
