// Audit Board Game — level engine (no dice: one challenge per station, in order).
(function () {
  const L = window.LEVEL;
  const ICONS = window.ICONS;
  const state = { step: 0, picked: null, missed: false, firstTry: 0, hours: 0 };

  // Board geometry: stations alternate high/low along a winding road.
  const XS = [88, 240, 392, 544, 696, 848, 1000, 1152];
  const ROAD = 'M0 92 L88 92 C164 92 164 162 240 162 C316 162 316 92 392 92 C468 92 468 162 544 162 C620 162 620 92 696 92 C772 92 772 162 848 162 C924 162 924 92 1000 92 C1076 92 1076 162 1152 162';
  const SEG = 185; // approx. road length between stations

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function renderHeader() {
    const done = state.step >= L.tasks.length;
    $('#title').textContent = L.title;
    $('#subtitle').textContent = L.subtitle;
    $('#stat-task').textContent = done ? `${L.tasks.length} / ${L.tasks.length}` : `${state.step + 1} / ${L.tasks.length}`;
    $('#stat-hours').textContent = state.hours.toFixed(1);
    $('#stat-budget').textContent = L.hoursBudget.toFixed(1);
    $('#stat-acc').textContent = `${state.firstTry} / ${done ? L.tasks.length : state.step}`;
  }

  function renderBoard() {
    const done = state.step >= L.tasks.length;
    const at = Math.min(state.step, L.tasks.length - 1);
    const trail = (done ? 88 + 7 * SEG : 88 + state.step * SEG);
    let html = `<svg class="road" viewBox="0 0 1218 234" aria-hidden="true">
      <path d="${ROAD} L1218 162" class="road-bed"/>
      <path d="${ROAD} L1218 162" class="road-line"/>
      <path d="${ROAD}" class="road-trail" stroke-dasharray="${trail} 4000"/>
    </svg><div class="board-label">${esc(L.day)}</div>`;
    L.tasks.forEach((t, i) => {
      const cy = i % 2 === 0 ? 92 : 162;
      const cls = i < state.step ? 'done' : i === state.step ? 'current' : 'locked';
      html += `<div class="station ${cls}" style="left:${XS[i] - 38}px;top:${cy - 38}px">
        <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">${ICONS[t.icon] || ''}</svg>
        <span class="badge">${i < state.step ? '✓' : i + 1}</span>
      </div>
      <div class="station-label" style="left:${XS[i] - 60}px;top:${cy + 46}px">${esc(t.station)}</div>`;
    });
    const cy = at % 2 === 0 ? 92 : 162;
    html += `<div class="token" style="left:${XS[at] + 34}px;top:${cy - 62}px"><i></i><b></b><span>YOU</span></div>`;
    $('#board').innerHTML = html;
  }

  function renderTask() {
    const t = L.tasks[state.step];
    const pickedOk = state.picked !== null && t.choices[state.picked][1];
    const keys = ['A', 'B', 'C'];
    const rows = t.rows.map((r) => `<div class="row ${r[3] || ''}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span><span>${esc(r[2])}</span></div>`).join('');
    const choices = t.choices.map((c, i) => {
      const s = state.picked === i ? (c[1] ? 'ok' : 'bad') : '';
      return `<button class="choice ${s}" data-i="${i}" ${pickedOk ? 'disabled' : ''}><span class="key">${keys[i]}</span><span>${esc(c[0])}</span></button>`;
    }).join('');
    let fb = '';
    if (state.picked !== null) {
      const c = t.choices[state.picked];
      const last = state.step === L.tasks.length - 1;
      fb = `<div class="feedback ${c[1] ? 'ok' : 'bad'}">
        <div><strong>${c[1] ? 'Good call.' : 'Not quite.'}</strong><p>${esc(c[2])}</p></div>
        <button id="fb-btn">${c[1] ? (last ? 'Finish the level' : 'Next task') : 'Try again'}</button>
      </div>`;
    }
    $('#main').innerHTML = `
      <section class="task">
        <div class="tags"><span class="tag">${esc(t.tag)}</span><span class="tag warn">CHALLENGE</span></div>
        <h2>${esc(t.title)}</h2>
        <p class="scenario">${esc(t.scenario)}</p>
        <p class="question">${esc(t.question)}</p>
        <div class="choices">${choices}</div>
        ${fb}
      </section>
      <aside class="doc">
        <div class="doc-card">
          <div class="doc-head"><strong>${esc(t.docTitle)}</strong><span>Workpaper</span></div>
          <div class="row head"><span>${esc(t.cols[0])}</span><span>${esc(t.cols[1])}</span><span>${esc(t.cols[2])}</span></div>
          ${rows}
        </div>
        <p class="doc-note">${esc(t.note)}</p>
      </aside>`;
    document.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.i))));
    const btn = $('#fb-btn');
    if (btn) btn.addEventListener('click', advance);
  }

  function renderDone() {
    $('#main').innerHTML = `
      <section class="done">
        <span class="tag okay">LEVEL COMPLETE</span>
        <h2>Cash is ready for review.</h2>
        <div class="stats">
          <div><small>Right first try</small><b>${state.firstTry} / ${L.tasks.length}</b></div>
          <div><small>Hours used</small><b>${state.hours.toFixed(1)}</b></div>
          <div><small>Items raised to your senior</small><b>3</b></div>
        </div>
        <h3>What you practiced today</h3>
        <ul>${L.lessons.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <button id="restart">Play the level again</button>
      </section>`;
    $('#restart').addEventListener('click', () => { Object.assign(state, { step: 0, picked: null, missed: false, firstTry: 0, hours: 0 }); render(); });
  }

  function pick(i) {
    const c = L.tasks[state.step].choices[i];
    if (c[1]) { if (!state.missed) state.firstTry++; }
    else { state.missed = true; state.hours += 0.5; }
    state.picked = i;
    render();
  }

  function advance() {
    const c = L.tasks[state.step].choices[state.picked];
    if (c[1]) { state.step++; state.hours += 1; state.missed = false; }
    state.picked = null;
    render();
  }

  function render() {
    renderHeader();
    renderBoard();
    if (state.step >= L.tasks.length) renderDone(); else renderTask();
  }

  render();
})();
