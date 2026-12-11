// Day overview: the last stop on the board, before the debrief.
// A click-through map of the whole cash audit: what each stage is for, what the player did there,
// what turned up, and a concrete picture for each (lead sheet tie, evidence ladder, corrected rec,
// cutoff timeline, the confirmation's extra line, the finished workpaper). Then all of the day's
// findings in one place, and the pattern that repeats in every audit area.
// Content lives in levels/<level>.js under `overview`; this file only lays it out.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- the pictures, one per kind ----------
const VISUALS = {
  // two columns that should agree, one line that doesn't
  tie: (v) => `
    <div class="ov-tie">
      <div class="ov-tie-head"><span></span><b>${esc(v.left)}</b><b>${esc(v.right)}</b></div>
      ${v.rows.map((r) => `<div class="ov-tie-row ${r[3] || ''}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span><span>${esc(r[2])}</span></div>`).join('')}
      <p class="ov-cap">${esc(v.caption)}</p>
    </div>`,
  // evidence from weakest to strongest
  ladder: (v) => `
    <div class="ov-ladder">
      <div class="ov-ladder-axis" aria-hidden="true"><span>Strongest</span><i></i><span>Weakest</span></div>
      <div class="ov-rungs">${v.rungs.map((r, i) => `<div class="ov-rung" style="--w:${55 + i * 15}%"><div class="ov-rung-bar s${i}"><b>${esc(r[0])}</b><small>${esc(r[1])}</small></div></div>`).reverse().join('')}</div>
    </div>
    <p class="ov-cap">${esc(v.caption)}</p>`,
  // the rec as the client had it, and as it should be
  rec: (v) => {
    const col = (c, cls) => `
      <div class="ov-rec ${cls}">
        <div class="ov-rec-title">${esc(c.title)}</div>
        ${c.rows.map((r) => `<div class="ov-rec-row ${r[2] || ''}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span></div>`).join('')}
      </div>`;
    return `<div class="ov-recs">${col(v.before, 'before')}<div class="ov-rec-arrow" aria-hidden="true">→</div>${col(v.after, 'after')}</div>
      <p class="ov-cap">${esc(v.caption)}</p>`;
  },
  // when each item was written or deposited, and when it cleared, around year-end
  timeline: (v) => {
    const [d0, d1] = v.range.map((d) => Date.parse(d));
    const pos = (d) => ((Date.parse(d) - d0) / (d1 - d0)) * 100;
    const ye = pos(v.yearEnd);
    return `
      <div class="ov-tl">
        <div class="ov-tl-lanes">
          <div class="ov-tl-ye" style="--x:${ye}"><span>Year-end</span></div>
          ${v.items.map((it) => `
            <div class="ov-tl-lane">
              <div class="ov-tl-label ${it.flag ? 'flag' : ''}">${esc(it.label)}</div>
              <div class="ov-tl-track">
                <div class="ov-tl-bar ${it.flag ? 'flag' : ''} ${it.kind}" style="left:${pos(it.from)}%;width:${Math.max(1.5, pos(it.to) - pos(it.from))}%"></div>
                <span class="ov-tl-end" style="left:${pos(it.to)}%">${esc(it.note)}</span>
              </div>
            </div>`).join('')}
        </div>
        <div class="ov-tl-axis">${v.ticks.map((t) => `<span style="left:${pos(t[0])}%">${esc(t[1])}</span>`).join('')}</div>
        <div class="ov-tl-key"><span><i class="dep"></i>Deposit</span><span><i class="chk"></i>Check</span>${v.items.some((it) => it.flag) ? '<span><i class="flag"></i>Needs a closer look</span>' : ''}</div>
        <p class="ov-cap">${esc(v.caption)}</p>
      </div>`;
  },
  // the confirmation reply, with the line that isn't cash
  route: (v) => `
    <div class="ov-route">
      <div class="ov-route-doc">
        <div class="ov-rec-title">${esc(v.doc)}</div>
        ${v.rows.map((r) => `<div class="ov-rec-row ${r[2] || ''}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span></div>`).join('')}
      </div>
      <div class="ov-route-to">${v.to.map((t) => `<div class="ov-route-chip"><span aria-hidden="true">→</span>${esc(t)}</div>`).join('')}</div>
    </div>
    <p class="ov-cap">${esc(v.caption)}</p>`,
  // what a review-ready workpaper holds
  workpaper: (v) => `
    <div class="ov-wp">
      ${v.parts.map((p) => `<div class="ov-wp-part"><b>${esc(p[0])}</b><span>${esc(p[1])}</span></div>`).join('')}
      <p class="ov-cap">${esc(v.caption)}</p>
    </div>`,
};

// How the player did on a stage, in a few words.
function yourDay(stage, state, L) {
  const out = (stage.tasks || []).map((i) => {
    const a = state.attempts[i] || 0;
    const t = L.tasks[i];
    const how = a <= 1 ? 'right on the first try' : `${a} tries`;
    return `<span class="ov-you ${a <= 1 ? 'good' : 'retry'}">${esc(t.stepName)}: ${how}</span>`;
  });
  if (stage.followUp && L.controller) {
    const fu = state.followUp;
    const C = L.controller;
    const text = !fu || fu.skipped ? `Skipped the talk with ${C.first}` : fu.found ? `Talked with ${C.first} and found the cause` : `Talked with ${C.first}, cause still open`;
    out.push(`<span class="ov-you ${fu && !fu.skipped && fu.found ? 'good' : 'retry'}">${esc(text)}</span>`);
  }
  return out.join('');
}

// If the player skipped Dana, say plainly that the senior did steps 2 to 4.
function followUpNote(state, L) {
  const fu = state.followUp, C = L.controller;
  if (!C || (fu && !fu.skipped && fu.found)) return '';
  const who = (L.senior && L.senior.name) || 'Your senior';
  const text = !fu || fu.skipped
    ? `Today you skipped the talk with ${C.first}, so ${who} went up and found the cause at review. Next time, this is yours to own.`
    : `Today the cause was still open when you left ${C.first}'s office. Next time, stay with it until you know what the item really is.`;
  return `<div class="ov-you-note">${esc(text)}</div>`;
}

export function showOverview({ L, state, box, onDone, doneLabel = 'See your debrief' }) {
  const O = L.overview;
  if (!O) { onDone(); return; }
  // pages: each stage, then the findings, then the pattern
  const pages = [...O.stages.map((s) => ({ kind: 'stage', s })), { kind: 'findings' }, { kind: 'pattern' }];
  const short = [...O.stages.map((s) => s.short), O.findingsShort || 'Findings', 'The pattern'];
  let at = 0;

  function page(p) {
    if (p.kind === 'stage') {
      const s = p.s;
      return `
        <div class="ov-stage-head"><span class="ov-num">${O.stages.indexOf(s) + 1}</span><div><h2>${esc(s.name)}</h2><p class="ov-q">${esc(s.question)}</p></div></div>
        <div class="ov-cols">
          <div class="ov-text">
            <h4>Why it matters</h4><p>${esc(s.why)}</p>
            <h4>What you did</h4><p>${esc(s.did)}</p>
            <div class="ov-found ${s.clean ? 'clean' : ''}"><h4>${s.clean ? 'What it protects' : 'What turned up'}</h4><p>${esc(s.found)}</p></div>
            <div class="ov-yous">${yourDay(s, state, L)}</div>
          </div>
          <div class="ov-visual">${VISUALS[s.visual.type](s.visual)}</div>
        </div>`;
    }
    if (p.kind === 'findings') {
      return `
        <div class="ov-stage-head"><span class="ov-num">✓</span><div><h2>${esc(O.findingsTitle)}</h2><p class="ov-q">${esc(O.findingsIntro)}</p></div></div>
        <ol class="ov-story">${O.findings.map((f) => `<li><b>${esc(f[0])}</b><p>${esc(f[1])}</p></li>`).join('')}</ol>
        ${followUpNote(state, L)}
        <p class="ov-cap">${esc(O.findingsNote)}</p>`;
    }
    return `
      <div class="ov-stage-head"><span class="ov-num">↻</span><div><h2>${esc(O.patternTitle)}</h2><p class="ov-q">${esc(O.patternIntro)}</p></div></div>
      <ol class="ov-pattern">${O.pattern.map((p, i) => `<li><span class="ov-pat-n">${i + 1}</span><div><b>${esc(p[0])}</b><p>${esc(p[1])}</p><small>Today: ${esc(p[2])}</small></div></li>`).join('')}</ol>
      <p class="ov-cap">${esc(O.patternNote)}</p>`;
  }

  function render() {
    const last = at === pages.length - 1;
    box.innerHTML = `
      <div class="card overview" role="dialog" aria-label="${esc(O.title)}">
        <div class="ov-top">
          <span class="pill ok">DAY OVERVIEW</span>
          <h1>${esc(O.title)}</h1>
          ${at === 0 ? `<p class="lead">${esc(O.intro)}</p>` : ''}
        </div>
        <nav class="ov-flow" aria-label="Overview pages">
          ${short.map((n, i) => `<button class="ov-node ${i === at ? 'now' : i < at ? 'seen' : ''} ${i >= O.stages.length ? 'extra' : ''}" data-i="${i}" aria-current="${i === at}"><i>${i < O.stages.length ? i + 1 : i === O.stages.length ? '✓' : '↻'}</i><span>${esc(n)}</span></button>`).join('<span class="ov-link" aria-hidden="true"></span>')}
        </nav>
        <div class="ov-page">${page(pages[at])}</div>
        <div class="ov-nav">
          <button class="ghost" id="ov-back" ${at === 0 ? 'disabled' : ''}>Back</button>
          <span class="ov-count">${at + 1} of ${pages.length}</span>
          <button class="primary" id="ov-next">${last ? esc(doneLabel) : 'Next'}</button>
        </div>
      </div>`;
    box.hidden = false;
    const card = box.querySelector('.overview');
    card.scrollTop = 0;
    const flow = box.querySelector('.ov-flow'), now = box.querySelector('.ov-node.now');
    if (flow && now) flow.scrollLeft = now.offsetLeft - (flow.clientWidth - now.offsetWidth) / 2;
    box.querySelectorAll('.ov-node').forEach((b) => b.addEventListener('click', () => { at = Number(b.dataset.i); render(); }));
    box.querySelector('#ov-back').addEventListener('click', () => { if (at > 0) { at--; render(); } });
    box.querySelector('#ov-next').addEventListener('click', () => {
      if (last) { box.hidden = true; box.innerHTML = ''; onDone(); } else { at++; render(); }
    });
    box.querySelector('#ov-next').focus({ preventScroll: true });
  }
  render();
}
