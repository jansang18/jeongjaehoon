/* 전문가 도구 계산부: 간지 역산, 명식끼리의 합·충·형, 격국·신강약 참고, 인쇄용 명식지.
   만세력 계산은 기존 엔진(E)을 그대로 불러 쓰고, 여기서는 고치지 않는다. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ProTools = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const STEMS = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
  const STEMS_KR = ['갑','을','병','정','무','기','경','신','임','계'];
  const BRANCHES = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'];
  const BRANCHES_KR = ['자','축','인','묘','진','사','오','미','신','유','술','해'];
  const EL_HAN = ['木','火','土','金','水'];
  const EL_KR = ['목','화','토','금','수'];
  const SIPSIN = ['비견','겁재','식신','상관','편재','정재','편관','정관','편인','정인'];
  const pad = n => String(n).padStart(2, '0');

  /** 60갑자 번호(0~59)에서 천간·지지. */
  const ganjiOf = index => ({ stem: index % 10, branch: index % 12 });
  const ganjiIndex = (stem, branch) => {
    for (let i = 0; i < 60; i++) if (i % 10 === stem && i % 12 === branch) return i;
    return -1;
  };
  const ganjiText = (stem, branch) => (stem >= 0 && branch >= 0 ? STEMS[stem] + BRANCHES[branch] : '');

  /** "己巳 丁卯 戊寅 己未"처럼 쓴 글을 년·월·일·시 기둥으로 읽는다. 한글(기사)도 받는다. */
  function parseGanjiText(text) {
    const chars = [...String(text || '').replace(/[\s,·.\-\/|]/g, '')];
    const pillars = [];
    for (let i = 0; i + 1 < chars.length; i += 2) {
      const a = chars[i], b = chars[i + 1];
      let stem = STEMS.indexOf(a); if (stem < 0) stem = STEMS_KR.indexOf(a);
      let branch = BRANCHES.indexOf(b); if (branch < 0) branch = BRANCHES_KR.indexOf(b);
      if (stem < 0 || branch < 0 || ganjiIndex(stem, branch) < 0) return null;
      pillars.push({ stem, branch });
    }
    if (chars.length % 2 || pillars.length < 3 || pillars.length > 4) return null;
    return pillars;
  }

  /** 넣은 기둥끼리 맞는지 먼저 본다. 월간은 년간이, 시간은 일간이 정한다. */
  function checkTarget(E, t) {
    const problems = [];
    for (const [key, label] of [['y','년주'],['m','월주'],['d','일주'],['h','시주']]) {
      const p = t[key];
      if (!p) continue;
      if (ganjiIndex(p.stem, p.branch) < 0) problems.push(`${label} ${STEMS[p.stem]}${BRANCHES[p.branch]}는 60갑자에 없습니다.`);
    }
    if (problems.length) return problems;
    const mStem = E.getMonthStem(t.y.stem, t.m.branch);
    if (mStem !== t.m.stem) problems.push(`${STEMS[t.y.stem]}년의 ${BRANCHES[t.m.branch]}월은 ${STEMS[mStem]}${BRANCHES[t.m.branch]}입니다. 월주를 확인해 주세요.`);
    if (t.h) {
      const hStem = E.getHourStem(t.d.stem, t.h.branch);
      if (hStem !== t.h.stem) problems.push(`${STEMS[t.d.stem]}일의 ${BRANCHES[t.h.branch]}시는 ${STEMS[hStem]}${BRANCHES[t.h.branch]}입니다. 시주를 확인해 주세요.`);
    }
    return problems;
  }

  /**
   * 간지 역산. target = { y, m, d, h(없으면 null) } 각 {stem, branch}.
   * 엔진의 calcSaju로 30분마다 맞춰 보고, 경계 앞뒤는 1분 단위로 좁힌다.
   * 시각 보정(서머타임·경도·야자시)은 지금 설정 그대로 쓴다.
   */
  function reverseLookup(E, target, opts = {}) {
    const from = Math.max(1026, Number(opts.from) || 1900);
    const to = Math.min(2099, Number(opts.to) || 2050);
    const prefs = opts.timePrefs || (E.getTimePrefs ? E.getTimePrefs() : undefined);
    const limit = opts.limit || 60;
    const problems = checkTarget(E, target);
    if (problems.length) return { items: [], problems, from, to };

    const withHour = Boolean(target.h);
    const same = s => s.yStem === target.y.stem && s.yBranch === target.y.branch &&
      s.mStem === target.m.stem && s.mBranch === target.m.branch &&
      s.dStem === target.d.stem && s.dBranch === target.d.branch &&
      (!withHour || (s.hStem === target.h.stem && s.hBranch === target.h.branch));
    const chartAt = (date, minuteOfDay) => E.calcSaju({
      year: date.y, month: date.m, day: date.d,
      hour: Math.floor(minuteOfDay / 60), minute: minuteOfDay % 60,
      calendar: 'solar', gender: 'M', unknown: false, timePrefs: prefs
    });
    const matchAt = (date, minuteOfDay) => {
      try { return same(chartAt(date, minuteOfDay)); } catch (e) { return false; }
    };

    const items = [];
    // 년주가 맞는 해만 본다(60년에 한 번). 입춘 전 1월도 그해로 치니 이듬해 2월 초까지 훑는다.
    for (let y = from - 1; y <= to; y++) {
      const yg = E.yearGanji(y);
      if (yg.stem !== target.y.stem || yg.branch !== target.y.branch) continue;
      const startJD = E.toJD(y, 1, 20), endJD = E.toJD(y + 1, 2, 10);
      for (let jd = startJD; jd <= endJD; jd++) {
        // 일주는 60일마다 돌아온다. 조자시를 쓰면 전날 밤 11시도 이 날 일주가 될 수 있어 다음 날도 본다.
        const today = E.dayGanji(jd), tomorrow = E.dayGanji(jd + 1);
        const hit = (today.stem === target.d.stem && today.branch === target.d.branch) ||
          (tomorrow.stem === target.d.stem && tomorrow.branch === target.d.branch);
        if (!hit) continue;
        const date = E.fromJD(jd);
        if (date.y < from || date.y > to) continue;
        // 달이 다르면 하루 종일 볼 필요가 없다(절입이 낀 날은 아래에서 분 단위로 가른다).
        const quick = [0, 0.5, 0.999].some(f => {
          const p = E.getDatePillars(date.y, date.m, date.d, f);
          return p.yStem === target.y.stem && p.yBranch === target.y.branch && p.mStem === target.m.stem && p.mBranch === target.m.branch;
        });
        if (!quick) continue;
        const slots = [];
        for (let t = 0; t < 1440; t += 30) slots.push(matchAt(date, t));
        const ranges = [];
        for (let i = 0; i < slots.length; i++) {
          if (!slots[i] || (i > 0 && slots[i - 1])) continue;
          let j = i;
          while (j + 1 < slots.length && slots[j + 1]) j++;
          // 앞뒤 경계는 절입 시각처럼 30분 중간에 걸릴 수 있어 1분 단위로 좁힌다.
          let start = i * 30;
          if (i > 0) { for (let m = (i - 1) * 30 + 1; m <= i * 30; m++) if (matchAt(date, m)) { start = m; break; } }
          let end = j * 30 + 29;
          if (j + 1 < slots.length) { for (let m = j * 30 + 1; m <= j * 30 + 29; m++) if (!matchAt(date, m)) { end = m - 1; break; } }
          ranges.push({ start, end });
          i = j;
        }
        if (!ranges.length) continue;
        items.push({ year: date.y, month: date.m, day: date.d, ranges });
        if (items.length >= limit) return { items, problems: [], from, to, truncated: true, withHour };
      }
    }
    return { items, problems: [], from, to, truncated: false, withHour };
  }
  const clockText = minuteOfDay => `${pad(Math.floor(minuteOfDay / 60))}:${pad(minuteOfDay % 60)}`;
  const rangeText = r => (r.start === 0 && r.end === 1439 ? '하루 종일' : `${clockText(r.start)}~${clockText(r.end)}`);

  /* ---- 명식 사이의 합·충·형 ---- */
  const has = (list, a, b) => list.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
  const STEM_HAP = [[0,5],[1,6],[2,7],[3,8],[4,9]];
  const STEM_CHUNG = [[0,6],[1,7],[2,8],[3,9]];
  const YUKHAP = [[0,1],[2,11],[3,10],[4,9],[5,8],[6,7]];
  const CHUNG = [[0,6],[1,7],[2,8],[3,9],[4,10],[5,11]];
  const HYEONG = [[0,3],[2,5],[5,8],[2,8],[1,10],[10,7],[1,7]];
  const SELF_HYEONG = [4,6,9,11];
  const PA = [[0,9],[6,3],[8,5],[2,11],[4,1],[10,7]];
  const HAE = [[0,7],[1,6],[2,5],[3,4],[8,11],[9,10]];
  const POS = ['시','일','월','년'];
  const pillarsOf = r => [
    { stem: r.hStem, branch: r.hBranch },
    { stem: r.dStem, branch: r.dBranch },
    { stem: r.mStem, branch: r.mBranch },
    { stem: r.yStem, branch: r.yBranch }
  ];
  const KIND_LABEL = { hap: '합', chung: '충', hyeong: '형', pa: '파', hae: '해' };

  /** 두 명식의 기둥을 하나씩 맞대어 합·충·형·파·해를 찾는다. ai·bi는 0시 1일 2월 3년. */
  function pairRelations(a, b) {
    const list = [];
    const A = pillarsOf(a), B = pillarsOf(b);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const p = A[i], q = B[j];
      if (p.stem >= 0 && q.stem >= 0) {
        if (has(STEM_HAP, p.stem, q.stem)) list.push({ kind: 'hap', part: 'stem', ai: i, bi: j });
        if (has(STEM_CHUNG, p.stem, q.stem)) list.push({ kind: 'chung', part: 'stem', ai: i, bi: j });
      }
      if (p.branch >= 0 && q.branch >= 0) {
        if (has(YUKHAP, p.branch, q.branch)) list.push({ kind: 'hap', part: 'branch', ai: i, bi: j });
        if (has(CHUNG, p.branch, q.branch)) list.push({ kind: 'chung', part: 'branch', ai: i, bi: j });
        if (has(HYEONG, p.branch, q.branch) || (p.branch === q.branch && SELF_HYEONG.includes(p.branch))) list.push({ kind: 'hyeong', part: 'branch', ai: i, bi: j });
        if (has(PA, p.branch, q.branch)) list.push({ kind: 'pa', part: 'branch', ai: i, bi: j });
        if (has(HAE, p.branch, q.branch)) list.push({ kind: 'hae', part: 'branch', ai: i, bi: j });
      }
    }
    // 합부터 충·형·파·해 순서로.
    const rank = { hap: 0, chung: 1, hyeong: 2, pa: 3, hae: 4 };
    list.sort((x, y) => rank[x.kind] - rank[y.kind]);
    for (const item of list) {
      const p = A[item.ai], q = B[item.bi];
      const ga = item.part === 'stem' ? STEMS[p.stem] : BRANCHES[p.branch];
      const gb = item.part === 'stem' ? STEMS[q.stem] : BRANCHES[q.branch];
      const part = item.part === 'stem' ? '간' : '지';
      item.label = KIND_LABEL[item.kind];
      item.text = `${POS[item.ai]}${part} ${ga} ↔ ${POS[item.bi]}${part} ${gb} ${item.label}`;
    }
    return list;
  }

  /* ---- 격국·신강약 참고 ---- */
  const WEIGHTS = { yS: 10, mS: 10, hS: 10, yB: 10, mB: 30, dB: 15, hB: 15 };
  const helps = (el, ilEl) => el === ilEl || (el + 1) % 5 === ilEl;
  const roleOf = (el, ilEl) => (el === ilEl ? '비겁' : (el + 1) % 5 === ilEl ? '인성' : (ilEl + 1) % 5 === el ? '식상' : (ilEl + 2) % 5 === el ? '재성' : '관성');

  /** 일간을 돕는 자리(비겁·인성)에 점수를 주어 0~100으로. 시를 모르면 시 자리를 빼고 다시 100으로 맞춘다. */
  function strength(E, s) {
    const ilEl = E.STEM_EL[s.dStem];
    const hasHour = s.hStem >= 0 && s.hBranch >= 0;
    const rows = [
      { key: 'yS', name: '년간', glyph: STEMS[s.yStem], el: E.STEM_EL[s.yStem] },
      { key: 'mS', name: '월간', glyph: STEMS[s.mStem], el: E.STEM_EL[s.mStem] },
      ...(hasHour ? [{ key: 'hS', name: '시간', glyph: STEMS[s.hStem], el: E.STEM_EL[s.hStem] }] : []),
      { key: 'yB', name: '년지', glyph: BRANCHES[s.yBranch], el: E.BRANCH_EL[s.yBranch] },
      { key: 'mB', name: '월지', glyph: BRANCHES[s.mBranch], el: E.BRANCH_EL[s.mBranch] },
      { key: 'dB', name: '일지', glyph: BRANCHES[s.dBranch], el: E.BRANCH_EL[s.dBranch] },
      ...(hasHour ? [{ key: 'hB', name: '시지', glyph: BRANCHES[s.hBranch], el: E.BRANCH_EL[s.hBranch] }] : [])
    ];
    const total = rows.reduce((sum, r) => sum + WEIGHTS[r.key], 0);
    let got = 0;
    for (const r of rows) {
      r.weight = Math.round(WEIGHTS[r.key] * 1000 / total) / 10;
      r.help = helps(r.el, ilEl);
      r.role = roleOf(r.el, ilEl);
      if (r.help) got += WEIGHTS[r.key];
    }
    const score = Math.round(got * 100 / total);
    const verdict = score >= 58 ? '신강' : score <= 42 ? '신약' : '중화';
    const deukryeong = helps(E.BRANCH_EL[s.mBranch], ilEl);
    const deukji = helps(E.BRANCH_EL[s.dBranch], ilEl);
    const others = rows.filter(r => r.key !== 'mB' && r.key !== 'dB');
    const deukse = others.filter(r => r.help).length * 2 >= others.length;
    // 통근: 지장간에 일간과 같은 오행이 있는 지지.
    const branches = [['년지', s.yBranch], ['월지', s.mBranch], ['일지', s.dBranch], ...(hasHour ? [['시지', s.hBranch]] : [])];
    const roots = [];
    for (const [name, b] of branches) {
      const found = E.JIJANGAN[b].filter(st => E.STEM_EL[st] === ilEl);
      if (found.length) roots.push({ name, branch: b, stems: found });
    }
    return { score, verdict, rows, deukryeong, deukji, deukse, roots, hasHour };
  }

  const GEOK_NAME = ['건록격','양인격','식신격','상관격','편재격','정재격','편관격','정관격','편인격','정인격'];
  // 천간·오행 한자의 독음 받침에 맞춰 조사를 고른다 (예: 甲이, 戊가, 木이, 火가).
  const NO_BATCHIM = new Set(['戊', '己', '癸', '火', '土', '水']);
  const josa = (han, withB, without) => han + (NO_BATCHIM.has(han) ? without : withB);
  /** 월령 지장간 가운데 천간에 드러난(투출) 것을 먼저 잡는다. 정기 투출 > 다른 투출 > 정기. */
  function geokguk(E, s) {
    const mb = s.mBranch;
    const hidden = E.JIJANGAN[mb];
    const shown = [
      ['년간', s.yStem], ['월간', s.mStem],
      ...(s.hStem >= 0 ? [['시간', s.hStem]] : [])
    ];
    const tuchul = hidden.map((st, order) => ({
      stem: st, order, sipsin: E.getSipsin(s.dStem, st),
      at: shown.filter(([, v]) => v === st).map(([n]) => n)
    }));
    const main = tuchul[0];
    let pick = null, reason = '';
    if (main.at.length) { pick = main; reason = `월지 ${BRANCHES[mb]}의 정기 ${josa(STEMS[main.stem], '이', '가')} ${main.at.join('·')}에 투출했습니다.`; }
    else {
      const other = tuchul.slice(1).find(t => t.at.length);
      if (other) { pick = other; reason = `정기 ${josa(STEMS[main.stem], '은', '는')} 드러나지 않았고, ${josa(STEMS[other.stem], '이', '가')} ${other.at.join('·')}에 투출했습니다.`; }
      else { pick = main; reason = `천간에 투출한 지장간이 없어 월지 정기 ${josa(STEMS[main.stem], '을', '를')} 그대로 씁니다.`; }
    }
    let name;
    if (pick.sipsin === 0) name = '건록격';
    else if (pick.sipsin === 1) name = s.dStem % 2 === 0 ? '양인격' : '월겁격';
    else name = GEOK_NAME[pick.sipsin];
    const note = pick.sipsin <= 1 ? '비겁이 월령을 잡아 실제로는 다른 투출 십성으로 격을 다시 보는 경우가 많습니다.' : '';
    return {
      name, reason, note,
      monthBranch: mb,
      monthRole: SIPSIN[E.getSipsin(s.dStem, hidden[0])],
      hidden: tuchul.map(t => ({ stem: t.stem, sipsin: SIPSIN[t.sipsin], at: t.at, main: t.order === 0 }))
    };
  }

  /** 억부·조후 두 갈래로 참고만 보여 준다. 정답을 고르지 않는다. */
  function yongsinHint(E, s, st) {
    const ilEl = E.STEM_EL[s.dStem];
    const count = s.ohaeng || [0,0,0,0,0];
    const named = el => `${EL_HAN[el]}(${roleOf(el, ilEl)} ${count[el]})`;
    let eokbu;
    if (st.verdict === '신강') {
      const list = [(ilEl + 1) % 5, (ilEl + 2) % 5, (ilEl + 3) % 5];
      const weakest = list.slice().sort((x, y) => count[x] - count[y])[0];
      eokbu = { side: '빼 주는 쪽', els: list, text: `일간이 강한 편이라 ${list.map(named).join(' · ')} 쪽으로 힘을 빼 주는 기운을 봅니다. 원국에서는 ${josa(EL_HAN[weakest], '이', '가')} 가장 적습니다.` };
    } else if (st.verdict === '신약') {
      const list = [(ilEl + 4) % 5, ilEl];
      const weakest = list.slice().sort((x, y) => count[x] - count[y])[0];
      eokbu = { side: '도와주는 쪽', els: list, text: `일간이 약한 편이라 ${list.map(named).join(' · ')} 쪽 도움을 봅니다. 원국에서는 ${josa(EL_HAN[weakest], '이', '가')} 더 적습니다.` };
    } else {
      eokbu = { side: '중화', els: [], text: '어느 한쪽으로 크게 기울지 않았습니다. 억부보다 격의 쓰임과 조후를 먼저 보는 편입니다.' };
    }
    const mb = s.mBranch;
    let johu;
    if ([11, 0, 1].includes(mb)) johu = { el: 1, text: `${BRANCHES[mb]}월 겨울생이라 따뜻하게 하는 火를 봅니다. 원국 火 ${count[1]}개.` };
    else if ([5, 6, 7].includes(mb)) johu = { el: 4, text: `${BRANCHES[mb]}월 여름생이라 식혀 주는 水를 봅니다. 원국 水 ${count[4]}개.` };
    else johu = { el: -1, text: `${BRANCHES[mb]}월은 춥거나 덥지 않아 조후 부담이 적은 편입니다.` };
    return { eokbu, johu };
  }

  /* ---- 인쇄용 명식지 ---- */
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const elClass = el => ['el-wood','el-fire','el-earth','el-metal','el-water'][el];

  /** A4 한 장에 원국·대운·세운. twelveStage는 ChartInsight에서 받는다. */
  function printSheet(E, s, opts = {}) {
    const today = opts.today || new Date();
    const twelve = opts.twelveStage || (() => '');
    const focusYear = opts.focusYear || today.getFullYear();
    const age = focusYear - s.year;
    const hasHour = s.hStem >= 0 && s.hBranch >= 0;
    const cols = [
      { title: '시주', stem: s.hStem, branch: s.hBranch, top: hasHour ? SIPSIN[s.sipsin.hour] : '', bot: hasHour ? SIPSIN[s.sipsinJi.hour] : '' },
      { title: '일주', stem: s.dStem, branch: s.dBranch, top: '일간', bot: SIPSIN[s.sipsinJi.day] },
      { title: '월주', stem: s.mStem, branch: s.mBranch, top: SIPSIN[s.sipsin.month], bot: SIPSIN[s.sipsinJi.month] },
      { title: '년주', stem: s.yStem, branch: s.yBranch, top: SIPSIN[s.sipsin.year], bot: SIPSIN[s.sipsinJi.year] }
    ];
    const cell = (glyph, el) => (el >= 0 ? `<span class="ps-glyph ${elClass(el)}">${glyph}</span>` : '<span class="ps-glyph ps-unknown">?</span>');
    const natal = `<table class="ps-natal"><thead><tr>${cols.map(c => `<th>${c.title}</th>`).join('')}</tr></thead><tbody>
      <tr class="ps-sip">${cols.map(c => `<td>${c.top}</td>`).join('')}</tr>
      <tr class="ps-big">${cols.map(c => `<td>${c.stem >= 0 ? cell(STEMS[c.stem], E.STEM_EL[c.stem]) : cell('?', -1)}</td>`).join('')}</tr>
      <tr class="ps-big">${cols.map(c => `<td>${c.branch >= 0 ? cell(BRANCHES[c.branch], E.BRANCH_EL[c.branch]) : cell('?', -1)}</td>`).join('')}</tr>
      <tr class="ps-sip">${cols.map(c => `<td>${c.bot}</td>`).join('')}</tr>
      <tr class="ps-small">${cols.map(c => `<td>${c.branch >= 0 ? E.JIJANGAN[c.branch].map(x => STEMS[x]).join(' ') : ''}</td>`).join('')}</tr>
      <tr class="ps-small">${cols.map(c => `<td>${c.branch >= 0 ? twelve(s.dStem, c.branch) : ''}</td>`).join('')}</tr>
    </tbody></table>`;

    const list = s.daeun.list;
    let cur = 0;
    for (let i = 0; i < list.length; i++) {
      const next = i < list.length - 1 ? list[i + 1].age : 999;
      if (age >= list[i].age && age < next) { cur = i; break; }
    }
    const daeun = `<div class="ps-luck">${list.slice().reverse().map((d, r) => {
      const i = list.length - 1 - r;
      return `<div class="ps-luck-item${i === cur ? ' is-now' : ''}"><small>${d.isInitial ? '태생' : d.age + '세'}</small><b>${STEMS[d.stem]}</b><b>${BRANCHES[d.branch]}</b><small>${SIPSIN[E.getSipsin(s.dStem, d.stem)]}</small></div>`;
    }).join('')}</div>`;

    // 세운: 지금 대운의 10년(태생 구간이면 올해부터 10년).
    const d0 = list[cur];
    const startYear = d0.isInitial ? focusYear : s.year + d0.age;
    const years = Array.from({ length: 10 }, (_, k) => startYear + k);
    const seun = `<div class="ps-luck ps-seun">${years.slice().reverse().map(y => {
      const g = E.yearGanji(y);
      return `<div class="ps-luck-item${y === focusYear ? ' is-now' : ''}"><small>${y}</small><b>${STEMS[g.stem]}</b><b>${BRANCHES[g.branch]}</b><small>${y - s.year}세</small></div>`;
    }).join('')}</div>`;

    const it = s.interactions || {};
    const relText = [...(it.ganhap || []), ...(it.ganchung || []), ...(it.hap || []), ...(it.chung || []), ...(it.hyeong || []), ...(it.pa || []), ...(it.hae || [])];
    const st = strength(E, s);
    const gk = geokguk(E, s);
    const ohaeng = (s.ohaeng || []).map((n, i) => `${EL_HAN[i]} ${n}`).join(' · ');
    const lunar = s.lunar ? ` · 음력 ${s.lunar.isLeap ? '윤' : ''}${s.lunar.y}.${pad(s.lunar.m)}.${pad(s.lunar.d)}` : '';
    const time = s.unknown ? '시 모름' : `${pad(s.hour)}:${pad(s.minute)} ${BRANCHES_KR[s.hBranch]}시`;
    const name = s.name && s.name !== '이름 없음' ? s.name : '';
    const printed = `${today.getFullYear()}.${pad(today.getMonth() + 1)}.${pad(today.getDate())}`;
    return `<article class="print-sheet" aria-label="인쇄용 명식지">
      <header class="ps-head">
        <div class="ps-title"><h2>${esc(name) || '명식'}</h2><span class="ps-gender">${s.gender === 'M' ? '남' : '여'} · 만 ${age}세</span></div>
        <p class="ps-meta">양력 ${s.year}.${pad(s.month)}.${pad(s.day)} ${time}${lunar}</p>
        <p class="ps-meta">대운수 ${s.daeun.num} · ${s.daeun.forward ? '순행' : '역행'} · 오행 ${ohaeng}</p>
      </header>
      <section class="ps-sec"><h3>원국</h3>${natal}</section>
      <section class="ps-sec ps-two">
        <div><h3>격국 참고</h3><p>${gk.name} · 월령 ${BRANCHES[gk.monthBranch]}(${gk.monthRole})</p></div>
        <div><h3>신강·신약 참고</h3><p>${st.score}점 · ${st.verdict}${st.deukryeong ? ' · 득령' : ''}${st.deukji ? ' · 득지' : ''}${st.deukse ? ' · 득세' : ''}</p></div>
      </section>
      <section class="ps-sec"><h3>대운</h3>${daeun}</section>
      <section class="ps-sec"><h3>세운 <small>${years[0]}~${years[9]}</small></h3>${seun}</section>
      <section class="ps-sec"><h3>합·충·형</h3><p class="ps-rel">${relText.length ? relText.map(esc).join(' · ') : '원국 안에서 맺는 합·충이 없습니다.'}</p></section>
      <section class="ps-sec ps-notes"><h3>메모</h3><div class="ps-lines"></div></section>
      <footer class="ps-foot"><span>殘像 정재훈역학원</span><span>${printed} 출력</span></footer>
    </article>`;
  }

  return Object.freeze({
    STEMS, BRANCHES, STEMS_KR, BRANCHES_KR, EL_HAN, EL_KR, SIPSIN,
    ganjiOf, ganjiIndex, ganjiText, parseGanjiText, checkTarget, reverseLookup, clockText, rangeText,
    pairRelations, strength, geokguk, yongsinHint, printSheet
  });
});
