/* 전문가 도구 화면: 간지 역산 창, 명식 2~3개 나란히, 격국·용신 참고 카드, 고객 그룹, 인쇄용 명식지.
   기존 화면과 계산은 그대로 두고 옆에 붙인다. 계산은 pro-tools.js(ProTools)가 맡는다. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.ProTools) return;
  const P = window.ProTools;
  const engine = () => ({
    calcSaju, dayGanji, yearGanji, toJD, fromJD, getDatePillars, getMonthStem, getHourStem, getTimePrefs,
    getSipsin, STEM_EL, BRANCH_EL, JIJANGAN
  });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const p2 = n => String(n).padStart(2, '0');
  const EL = ['el-wood','el-fire','el-earth','el-metal','el-water'];
  const nameOf = (rec, fallback) => (rec && rec.name && rec.name !== '이름 없음' ? rec.name : fallback);

  function showChart(saju) {
    currentSaju = saju;
    selectedDaeun = null; selectedSeun = null; selectedWoon = null; selectedFortuneYear = null;
    renderResult();
    const tab = document.querySelector('.tab[data-tab="result"]');
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    tab?.classList.add('active');
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-result')?.classList.add('active');
    if (tab && typeof syncTabA11y === 'function') syncTabA11y(tab);
    const bar = document.getElementById('bottomBar');
    if (bar) bar.style.display = 'flex';
    window.scrollTo(0, 0);
  }

  function makeModal(id, title, inner) {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.id = id;
    bg.setAttribute('aria-hidden', 'true');
    bg.innerHTML = `<div class="modal pt-modal" role="dialog" aria-modal="true" aria-labelledby="${id}Title" tabindex="-1">
      <h3 id="${id}Title">${title}</h3>${inner}</div>`;
    bg.addEventListener('click', e => { if (e.target === bg) window.closeAppModal(bg); });
    document.body.appendChild(bg);
    return bg;
  }

  /* ---------------- 1. 간지 역산 ---------------- */
  const PICK = [['h', '시주'], ['d', '일주'], ['m', '월주'], ['y', '년주']];
  function ganjiOptions(allowUnknown) {
    let html = allowUnknown ? '<option value="">모름</option>' : '<option value="">고르기</option>';
    for (let i = 0; i < 60; i++) {
      const g = P.ganjiOf(i);
      html += `<option value="${i}">${P.STEMS[g.stem]}${P.BRANCHES[g.branch]} ${P.STEMS_KR[g.stem]}${P.BRANCHES_KR[g.branch]}</option>`;
    }
    return html;
  }
  function prefsText() {
    const p = getTimePrefs();
    return `서머타임 ${p.dst ? '반영' : '안 함'} · 경도 보정 ${p.lon ? '−30분' : '안 함'} · ${p.jasi === 'jo' ? '조자시' : '야자시'}`;
  }
  let reverseModal = null, reverseGender = 'M';
  function buildReverseModal() {
    reverseModal = makeModal('reverseModal', '간지 역산', `
      <p class="pt-intro">여덟 글자로 태어난 날짜와 시각을 찾습니다. 시주를 모르면 비워 두세요.</p>
      <label class="field-label" for="rvText">년주부터 차례로 붙여 넣기</label>
      <input class="input" id="rvText" autocomplete="off" spellcheck="false" placeholder="예: 己巳 丁卯 戊寅 己未 또는 기사 정묘 무인 기미">
      <div class="pt-picks">${PICK.map(([k, label]) => `<label class="pt-pick"><span>${label}</span><select class="input" id="rv_${k}" aria-label="${label}">${ganjiOptions(k === 'h')}</select></label>`).join('')}</div>
      <div class="pt-row">
        <label class="pt-years"><span>찾을 해</span><input class="input" type="number" id="rvFrom" min="1026" max="2099" value="1900" inputmode="numeric" aria-label="시작 연도"><em>~</em><input class="input" type="number" id="rvTo" min="1026" max="2099" value="2050" inputmode="numeric" aria-label="끝 연도"></label>
        <div class="segmented pt-gender" role="group" aria-label="펼칠 때 성별"><button type="button" data-g="M" class="active" aria-pressed="true">남</button><button type="button" data-g="F" aria-pressed="false">여</button></div>
      </div>
      <button type="button" class="primary-btn" id="rvGo">날짜 찾기</button>
      <p class="pt-note" id="rvPrefs"></p>
      <div id="rvResults" class="pt-results" role="status" aria-live="polite"></div>
      <div class="modal-actions"><button type="button" id="rvClose">닫기</button></div>`);
    const $m = s => reverseModal.querySelector(s);
    $m('#rvClose').addEventListener('click', () => window.closeAppModal(reverseModal));
    $m('#rvText').addEventListener('input', e => {
      const list = P.parseGanjiText(e.target.value);
      if (!list) return;
      ['y', 'm', 'd', 'h'].forEach((k, i) => {
        const sel = $m(`#rv_${k}`);
        sel.value = list[i] ? String(P.ganjiIndex(list[i].stem, list[i].branch)) : '';
      });
    });
    reverseModal.querySelectorAll('.pt-gender button').forEach(btn => btn.addEventListener('click', () => {
      reverseGender = btn.dataset.g;
      reverseModal.querySelectorAll('.pt-gender button').forEach(b => { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
    }));
    $m('#rvGo').addEventListener('click', runReverse);
    $m('#rvResults').addEventListener('click', e => {
      const btn = e.target.closest('[data-open]');
      if (!btn) return;
      const [y, m, d, minute, unknown] = btn.dataset.open.split(',').map(Number);
      const saju = calcSaju({ year: y, month: m, day: d, hour: Math.floor(minute / 60), minute: minute % 60, calendar: 'solar', gender: reverseGender, unknown: Boolean(unknown) });
      saju.name = '이름 없음';
      saju.entered = { unknown: Boolean(unknown), hour: Math.floor(minute / 60), minute: minute % 60 };
      window.closeAppModal(reverseModal);
      showChart(saju);
    });
  }
  function openReverse() {
    if (!reverseModal) buildReverseModal();
    reverseModal.querySelector('#rvPrefs').textContent = `시각 보정: ${prefsText()} (입력 화면 설정 그대로)`;
    window.openAppModal(reverseModal);
  }
  function runReverse() {
    const $m = s => reverseModal.querySelector(s);
    const out = $m('#rvResults');
    const pick = k => { const v = $m(`#rv_${k}`).value; return v === '' ? null : P.ganjiOf(Number(v)); };
    const target = { y: pick('y'), m: pick('m'), d: pick('d'), h: pick('h') };
    if (!target.y || !target.m || !target.d) { out.innerHTML = '<p class="pt-warn">년주·월주·일주는 꼭 골라 주세요.</p>'; return; }
    let from = Number($m('#rvFrom').value) || 1900, to = Number($m('#rvTo').value) || 2050;
    if (from > to) [from, to] = [to, from];
    from = Math.max(1026, from); to = Math.min(2099, to);
    out.innerHTML = '<p class="pt-note">찾는 중…</p>';
    setTimeout(() => {
      const E = engine();
      const r = P.reverseLookup(E, target, { from, to, timePrefs: getTimePrefs() });
      if (r.problems.length) { out.innerHTML = r.problems.map(t => `<p class="pt-warn">${esc(t)}</p>`).join(''); return; }
      const chart = [target.y, target.m, target.d, target.h].filter(Boolean).map(g => P.STEMS[g.stem] + P.BRANCHES[g.branch]).join(' ');
      if (!r.items.length) { out.innerHTML = `<p class="pt-note">${from}~${to}년 사이에 ${chart}인 때가 없습니다. 연도 범위를 넓혀 보세요.</p>`; return; }
      const rows = r.items.map(item => {
        const lunar = solarToLunar(item.year, item.month, item.day);
        const lunarText = lunar ? ` · 음력 ${lunar.isLeap ? '윤' : ''}${lunar.y}.${p2(lunar.m)}.${p2(lunar.d)}` : '';
        return item.ranges.map(range => {
          const whole = range.start === 0 && range.end === 1439;
          const mid = Math.floor((range.start + range.end) / 2);
          const open = r.withHour ? `${item.year},${item.month},${item.day},${mid},0` : `${item.year},${item.month},${item.day},${whole ? 720 : mid},1`;
          return `<div class="pt-hit-row">
            <div class="pt-hit-date"><b>${item.year}.${p2(item.month)}.${p2(item.day)}</b><span>양력${lunarText}</span><small>${r.withHour ? P.rangeText(range) : (whole ? '하루 종일' : P.rangeText(range) + ' (절입이 낀 날)')}</small></div>
            <button type="button" class="pt-open" data-open="${open}">펼치기</button>
          </div>`;
        }).join('');
      }).join('');
      out.innerHTML = `<p class="pt-count"><b>${chart}</b> · ${from}~${to}년에서 ${r.items.length}곳${r.truncated ? ' (앞쪽만 보여 줌)' : ''}</p>${rows}`;
    }, 30);
  }
  function addReverseTrigger() {
    const box = document.querySelector('.input-lookups');
    if (!box || document.getElementById('reverseLookupBtn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'person-search-btn lookup-trigger';
    btn.id = 'reverseLookupBtn';
    btn.innerHTML = `<svg class="lookup-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h11M4 12h7M4 17h11M17 9l3 3-3 3"/></svg>
      <span class="lookup-copy"><strong>간지 역산</strong><small>여덟 글자로 생년월일시 찾기</small></span>
      <svg class="lookup-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`;
    btn.addEventListener('click', openReverse);
    const person = document.getElementById('personSearchBtn');
    if (person && person.parentNode === box) person.after(btn); else box.prepend(btn);
  }

  /* ---------------- 2. 명식 2~3개 나란히 ---------------- */
  const POS = ['시', '일', '월', '년'];
  const KIND_TEXT = { hap: '합', chung: '충', hyeong: '형', pa: '파', hae: '해' };
  let multi = null; // { body, stash, charts }

  function multiChart(rec, idx, marks, removable) {
    const pillars = [[rec.hStem, rec.hBranch], [rec.dStem, rec.dBranch], [rec.mStem, rec.mBranch], [rec.yStem, rec.yBranch]];
    const dot = key => {
      const kinds = marks.get(key);
      if (!kinds) return '';
      return `<span class="pt-marks">${[...kinds].slice(0, 3).map(k => `<i class="k-${k}">${KIND_TEXT[k]}</i>`).join('')}</span>`;
    };
    const cols = pillars.map(([s, b], pos) => {
      const top = s >= 0 ? (pos === 1 ? '일간' : SIPSIN_KOR[getSipsin(rec.dStem, s)]) : '';
      const bot = b >= 0 ? SIPSIN_KOR[getSipsin(rec.dStem, JIJANGAN[b][0])] : '';
      const cell = (val, han, el, part) => (val >= 0
        ? `<span class="pt-cell ${EL[el]}" data-cell="${idx}-${pos}-${part}">${han}${dot(`${idx}-${pos}-${part}`)}</span>`
        : '<span class="pt-cell pt-unknown">?</span>');
      return `<div class="pt-col"><span class="pt-col-label">${POS[pos]}</span><small>${top}</small>${cell(s, STEM[s], STEM_EL[s], 'stem')}${cell(b, BRANCH[b], BRANCH_EL[b], 'branch')}<small>${bot}</small></div>`;
    }).join('');
    return `<figure class="pt-chart" data-chart="${idx}">
      <figcaption><b>${esc(rec._label)}</b><small>${rec.year}.${p2(rec.month)}.${p2(rec.day)} · ${rec.gender === 'M' ? '남' : '여'}${rec.group ? ' · ' + esc(rec.group) : ''}</small>${removable ? `<button type="button" class="pt-remove" data-remove="${idx}" aria-label="${esc(rec._label)} 빼기">✕</button>` : ''}</figcaption>
      <div class="pt-grid">${cols}</div></figure>`;
  }

  function renderMulti() {
    const { body, charts } = multi;
    charts.forEach((c, i) => { c._label = nameOf(c, i === 0 ? '지금 명식' : `명식 ${i + 1}`); });
    const marks = new Map();
    const pairs = [];
    for (let i = 0; i < charts.length; i++) for (let j = i + 1; j < charts.length; j++) {
      const rel = P.pairRelations(charts[i], charts[j]);
      pairs.push({ i, j, rel });
      for (const r of rel) {
        const part = r.part;
        for (const key of [`${i}-${r.ai}-${part}`, `${j}-${r.bi}-${part}`]) {
          if (!marks.has(key)) marks.set(key, new Set());
          marks.get(key).add(r.kind);
        }
      }
    }
    const pairHtml = pairs.map(({ i, j, rel }) => {
      const a = charts[i], b = charts[j];
      const count = k => rel.filter(r => r.kind === k).length;
      const sip = `${esc(b._label)}의 일간은 ${esc(a._label)}에게 <b>${SIPSIN_KOR[getSipsin(a.dStem, b.dStem)]}</b>, ${esc(a._label)}의 일간은 ${esc(b._label)}에게 <b>${SIPSIN_KOR[getSipsin(b.dStem, a.dStem)]}</b>.`;
      const chips = rel.length
        ? rel.map(r => `<button type="button" class="pt-rel k-${r.kind}" data-a="${i}-${r.ai}-${r.part}" data-b="${j}-${r.bi}-${r.part}">${esc(r.text.replace(/^(\S+)/, `${a._label} $1`).replace(' ↔ ', ` ↔ ${b._label} `))}</button>`).join('')
        : '<span class="rel-empty">직접 맺는 합·충·형이 없습니다</span>';
      return `<section class="pt-pair">
        <h4>${esc(a._label)} ↔ ${esc(b._label)} <span class="pt-counts">합 ${count('hap')} · 충 ${count('chung')} · 형 ${count('hyeong')}${count('pa') + count('hae') ? ` · 파·해 ${count('pa') + count('hae')}` : ''}</span></h4>
        <p class="compare-sipsin">${sip}</p>
        <div class="pt-rels">${chips}</div></section>`;
    }).join('');
    const addBox = charts.length < 3 ? `<div class="pt-add">
        <label class="field-label" for="ptAddSearch">한 명 더 붙이기 (최대 3명)</label>
        <input class="input" id="ptAddSearch" placeholder="저장한 명반 이름·생년월일" autocomplete="off">
        <div class="pt-add-list" id="ptAddList"></div></div>` : '';
    body.innerHTML = `<button type="button" class="compare-back" data-pt-back>목록으로</button>
      <div class="pt-multi" data-count="${charts.length}">${charts.map((c, i) => multiChart(c, i, marks, i > 0 && charts.length > 2)).join('')}</div>
      <p class="pt-legend"><i class="k-hap">합</i><i class="k-chung">충</i><i class="k-hyeong">형</i><i class="k-pa">파·해</i><span>글자를 짚은 표시는 다른 명식과 맺는 관계입니다. 아래 줄을 누르면 두 글자가 함께 빛납니다.</span></p>
      ${addBox}${pairHtml}`;
    body.closest('.modal')?.scrollTo?.({ top: 0 });
  }

  function bindMulti(body) {
    if (body.dataset.ptBound) return;
    body.dataset.ptBound = '1';
    body.addEventListener('click', async e => {
      if (!multi) return;
      if (e.target.closest('[data-pt-back]')) {
        const { stash } = multi; multi = null;
        body.replaceChildren(...stash);
        return;
      }
      const rm = e.target.closest('[data-remove]');
      if (rm) { multi.charts.splice(Number(rm.dataset.remove), 1); renderMulti(); return; }
      const add = e.target.closest('[data-add]');
      if (add) {
        const rec = await SavedStore.get(add.dataset.add);
        if (rec) { multi.charts.push(hydrateSaved(rec)); renderMulti(); }
        return;
      }
      const rel = e.target.closest('.pt-rel');
      if (rel) {
        const on = !rel.classList.contains('is-on');
        body.querySelectorAll('.pt-rel.is-on').forEach(x => x.classList.remove('is-on'));
        body.querySelectorAll('.pt-cell.is-hit').forEach(x => x.classList.remove('is-hit'));
        body.querySelector('.pt-multi')?.classList.toggle('is-focus', on);
        if (on) {
          rel.classList.add('is-on');
          [rel.dataset.a, rel.dataset.b].forEach(k => body.querySelector(`[data-cell="${k}"]`)?.classList.add('is-hit'));
        }
      }
    });
    let timer = 0, ticket = 0;
    body.addEventListener('input', e => {
      if (!multi || e.target.id !== 'ptAddSearch') return;
      clearTimeout(timer);
      const text = e.target.value.trim(), mine = ++ticket;
      const list = body.querySelector('#ptAddList');
      timer = setTimeout(async () => {
        if (!text) { list.innerHTML = ''; return; }
        const found = await SavedStore.search(text, { limit: 8, isStale: () => mine !== ticket });
        if (mine !== ticket || !multi) return;
        const ids = new Set(multi.charts.map(c => String(c.id || '')));
        const items = found.items.filter(r => !ids.has(String(r.id)));
        list.innerHTML = items.length
          ? items.map(r => `<button type="button" class="pt-add-item" data-add="${esc(r.id)}"><b>${esc(nameOf(r, '이름 없음'))}</b><small>${r.year}.${p2(r.month)}.${p2(r.day)} · ${STEM[r.dStem]}${BRANCH[r.dBranch]}일</small></button>`).join('')
          : '<p class="pt-note">찾는 명반이 없습니다.</p>';
      }, 250);
    });
  }

  // 기존 비교 창의 "나란히 보기"를 2~3명 화면으로 연다. 목록 화면은 그대로 보관했다가 돌려준다.
  document.addEventListener('click', async e => {
    const btn = e.target.closest('#similarModal [data-compare]');
    if (!btn || !window.currentSajuForPro?.()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const id = btn.closest('.similar-card')?.dataset.id;
    const rec = id ? await SavedStore.get(id) : null;
    if (!rec) return;
    const body = document.querySelector('#similarModal .similar-body');
    multi = { body, stash: [...body.childNodes], charts: [currentSaju, hydrateSaved(rec)] };
    bindMulti(body);
    renderMulti();
  }, true);
  window.currentSajuForPro = () => (typeof currentSaju !== 'undefined' ? currentSaju : null);

  /* ---------------- 3. 격국·용신 참고 카드 ---------------- */
  function geokCard(s) {
    const E = engine();
    const st = P.strength(E, s), gk = P.geokguk(E, s), ys = P.yongsinHint(E, s, st);
    const hidden = gk.hidden.map(h => `<li class="${h.at.length ? 'is-out' : ''}"><span class="pt-han ${EL[STEM_EL[h.stem]]}">${STEM[h.stem]}</span>${h.sipsin}${h.main ? ' <em>정기</em>' : ''}<small>${h.at.length ? h.at.join('·') + ' 투출' : '투출 없음'}</small></li>`).join('');
    const rows = st.rows.map(r => `<tr class="${r.help ? 'is-help' : ''}"><th scope="row">${r.name}</th><td><span class="pt-han ${EL[r.el]}">${r.glyph}</span></td><td>${P.EL_HAN[r.el]}</td><td>${r.role}</td><td>${r.help ? r.weight : '–'}</td></tr>`).join('');
    const flag = (on, label) => `<span class="pt-flag${on ? ' on' : ''}">${label} ${on ? '○' : '×'}</span>`;
    const roots = st.roots.length ? st.roots.map(r => `${r.name} ${BRANCH[r.branch]}(${r.stems.map(x => STEM[x]).join('')})`).join(' · ') : '뿌리 없음';
    return `<details class="pt-geok">
      <summary><span class="pt-geok-title">격국·용신 참고</span><span class="pt-geok-sum">${gk.name} · ${st.score}점 ${st.verdict}</span></summary>
      <div class="pt-geok-body">
        <p class="pt-caution">참고 표시입니다. 실제 격국·용신은 원국 전체를 보고 정하세요.</p>
        <section><h4>월령과 투출 <b>${gk.name}</b></h4>
          <p>월지 <span class="pt-han ${EL[BRANCH_EL[gk.monthBranch]]}">${BRANCH[gk.monthBranch]}</span> 정기는 ${gk.monthRole}입니다.</p>
          <ul class="pt-hidden">${hidden}</ul>
          <p class="pt-reason">${esc(gk.reason)}${gk.note ? ' ' + esc(gk.note) : ''}</p></section>
        <section><h4>신강·신약 <b>${st.score}점 · ${st.verdict}</b></h4>
          <div class="pt-meter" role="img" aria-label="신강약 점수 ${st.score}점"><span style="width:${st.score}%"></span><i style="left:42%"></i><i style="left:58%"></i></div>
          <div class="pt-meter-scale"><span>신약</span><span>중화</span><span>신강</span></div>
          <div class="pt-flags">${flag(st.deukryeong, '득령')}${flag(st.deukji, '득지')}${flag(st.deukse, '득세')}</div>
          <table class="pt-table"><thead><tr><th scope="col">자리</th><th scope="col">글자</th><th scope="col">오행</th><th scope="col">십성 쪽</th><th scope="col">도움 점수</th></tr></thead><tbody>${rows}</tbody></table>
          <p class="pt-reason">통근: ${roots}</p></section>
        <section><h4>용신 참고</h4>
          <p><b>억부</b> ${esc(ys.eokbu.text)}</p>
          <p><b>조후</b> ${esc(ys.johu.text)}</p></section>
        <p class="pt-foot">점수는 월지 30 · 일지 15 · 시지 15 · 나머지 자리 10으로 두고, 비겁·인성 자리만 더한 값입니다.${st.hasHour ? '' : ' 시를 몰라 시 자리를 빼고 100점으로 맞췄습니다.'}</p>
      </div></details>`;
  }
  function addGeokCard() {
    const s = typeof currentSaju !== 'undefined' ? currentSaju : null;
    const card = document.querySelector('#view-result .oguk-card');
    if (!s || !card || card.querySelector('.pt-geok')) return;
    try { card.insertAdjacentHTML('beforeend', geokCard(s)); } catch (err) { console.error('[격국 참고]', err); }
  }

  /* ---------------- 4. 고객 그룹 ---------------- */
  const GROUP_KEY = 'pro_saved_groups_v1';
  const known = new Set();
  try { (JSON.parse(localStorage.getItem(GROUP_KEY) || '[]') || []).forEach(g => typeof g === 'string' && g && known.add(g)); } catch (_) {}
  function syncDatalist() {
    const list = document.getElementById('savedGroupOptions');
    if (list) list.innerHTML = [...known].sort().map(g => `<option value="${esc(g)}"></option>`).join('');
    try { localStorage.setItem(GROUP_KEY, JSON.stringify([...known])); } catch (_) {}
  }
  function rememberGroup(g) { if (g) { known.add(g); syncDatalist(); } }

  let groupCounts = null, groupTicket = 0;
  async function countGroups() {
    const counts = new Map(); let none = 0;
    await SavedStore.scan(batch => {
      for (const r of batch) {
        const g = String(r.group || '');
        if (g) counts.set(g, (counts.get(g) || 0) + 1); else none++;
      }
    }, 10000);
    counts.forEach((_, g) => known.add(g));
    syncDatalist();
    return { counts, none };
  }
  function exportLabel() {
    const btn = document.getElementById('savedExportBtn');
    if (!btn || !btn.lastChild) return;
    const g = savedView.group;
    const total = savedView.total > 0 ? savedView.total.toLocaleString() : '';
    if (g == null) btn.lastChild.textContent = total ? `내보내기 (${total})` : '내보내기';
    else {
      const n = g ? groupCounts?.counts.get(g) : groupCounts?.none;
      btn.lastChild.textContent = `${g || '그룹 없음'}만 내보내기${n ? ` (${n.toLocaleString()})` : ''}`;
    }
  }
  async function renderGroupChips(box, total, fresh) {
    if (!box) return;
    const mine = ++groupTicket;
    if (fresh || !groupCounts || groupCounts.total !== total) {
      const result = await countGroups();
      if (mine !== groupTicket) return;
      groupCounts = { ...result, total };
    }
    const { counts, none } = groupCounts;
    if (!counts.size) { box.hidden = true; box.replaceChildren(); if (savedView.group != null) { savedView.group = null; exportLabel(); } return; }
    box.hidden = false;
    const chip = (value, label, n) => {
      const on = savedView.group === value;
      return `<button type="button" class="pt-group-chip${on ? ' on' : ''}" data-gv="${value === null ? '' : esc(value)}" data-all="${value === null ? '1' : ''}" aria-pressed="${on}">${esc(label)}${n != null ? `<small>${n.toLocaleString()}</small>` : ''}</button>`;
    };
    const sorted = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko'));
    box.innerHTML = chip(null, '전체', null) + sorted.map(([g, n]) => chip(g, g, n)).join('') + (none ? chip('', '그룹 없음', none) : '');
    if (!box.dataset.bound) {
      box.dataset.bound = '1';
      box.addEventListener('click', e => {
        const b = e.target.closest('.pt-group-chip');
        if (!b) return;
        savedView.group = b.dataset.all ? null : b.dataset.gv;
        box.querySelectorAll('.pt-group-chip').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
        exportLabel();
        resetSavedList(savedView.query || '');
      });
    }
    exportLabel();
  }
  async function editGroup(id, card) {
    const rec = await SavedStore.get(id);
    if (!rec) return;
    const hint = known.size ? `\n있는 그룹: ${[...known].sort().join(', ')}` : '';
    const next = window.prompt(`${nameOf(rec, '이 명반')}의 그룹 이름을 적어 주세요. 비우면 그룹에서 뺍니다.${hint}`, rec.group || '');
    if (next === null) return;
    const group = next.trim().slice(0, 20);
    await SavedStore.update(id, { group });
    rememberGroup(group);
    if (card) {
      card.querySelector('.sgroup')?.remove();
      const name = card.querySelector('.sname');
      if (group && name) { const tag = document.createElement('span'); tag.className = 'sgroup'; tag.textContent = group; name.append(' ', tag); }
      const btn = card.querySelector('.sgroup-btn');
      btn?.setAttribute('aria-label', group ? `그룹 바꾸기 (지금 ${group})` : '그룹에 넣기');
    }
    if (typeof currentSaju !== 'undefined' && currentSaju && currentSaju.id === id) currentSaju.group = group;
    renderGroupChips(document.getElementById('savedGroups'), savedView.total, true);
    window.showAppToast?.(group ? `'${group}' 그룹에 넣었습니다` : '그룹에서 뺐습니다');
  }

  /* ---------------- 5. 인쇄용 명식지 ---------------- */
  let host = null;
  function fitSheet() {
    if (!host || host.hidden) return;
    const sheet = host.querySelector('.print-sheet');
    if (!sheet) return;
    sheet.style.zoom = '';
    const avail = host.clientWidth - 24;
    const width = sheet.offsetWidth;
    if (width > avail) sheet.style.zoom = String(Math.max(0.3, avail / width));
  }
  function closeSheet() {
    if (!host) return;
    host.hidden = true;
    document.body.classList.remove('ps-open');
  }
  function openSheet() {
    const s = typeof currentSaju !== 'undefined' ? currentSaju : null;
    if (!s) return;
    if (!host) {
      host = document.createElement('div');
      host.id = 'printSheetHost';
      host.setAttribute('role', 'dialog');
      host.setAttribute('aria-modal', 'true');
      host.setAttribute('aria-label', '인쇄용 명식지 미리보기');
      host.hidden = true;
      document.body.appendChild(host);
      host.addEventListener('click', e => {
        if (e.target.closest('[data-ps-close]')) closeSheet();
        if (e.target.closest('[data-ps-print]')) {
          document.body.classList.add('ps-printing');
          const sheet = host.querySelector('.print-sheet');
          if (sheet) sheet.style.zoom = '';
          window.print();
        }
      });
      window.addEventListener('afterprint', () => { document.body.classList.remove('ps-printing'); fitSheet(); });
      window.addEventListener('resize', fitSheet);
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && host && !host.hidden) closeSheet(); });
    }
    const focusYear = typeof chartFocusDate === 'function' ? chartFocusDate(s).year : new Date().getFullYear();
    host.innerHTML = `<div class="ps-toolbar"><b>명식지 미리보기</b><span>A4 한 장</span><button type="button" data-ps-close>닫기</button><button type="button" class="primary" data-ps-print>인쇄</button></div>
      <div class="ps-stage">${P.printSheet(engine(), s, { twelveStage: ChartInsight.twelveStage, focusYear })}</div>`;
    host.hidden = false;
    document.body.classList.add('ps-open');
    host.scrollTop = 0;
    requestAnimationFrame(fitSheet);
    host.querySelector('[data-ps-print]')?.focus();
  }
  function addPrintButton() {
    const bar = document.getElementById('bottomBar');
    if (!bar || document.getElementById('printSheetBtn')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bb';
    btn.id = 'printSheetBtn';
    btn.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg> 명식지';
    btn.addEventListener('click', openSheet);
    const share = document.getElementById('shareBtn');
    if (share) bar.insertBefore(btn, share); else bar.appendChild(btn);
  }

  /* ---------------- 붙이기 ---------------- */
  const baseRender = window.renderResult;
  if (typeof baseRender === 'function') {
    window.renderResult = function () {
      const out = baseRender.apply(this, arguments);
      addGeokCard();
      return out;
    };
  }
  addReverseTrigger();
  addPrintButton();
  syncDatalist();
  if (document.querySelector('#view-result .oguk-card')) addGeokCard();

  window.ProToolsUI = Object.freeze({ rememberGroup, renderGroupChips, editGroup, openReverse, openSheet });
})();
