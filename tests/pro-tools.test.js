// 전문가 도구 계산: 간지 역산, 명식 사이 합·충·형, 격국·신강약 참고, 명식지. 기존 엔진을 그대로 불러 쓴다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const lines = fs.readFileSync(path.join(root, 'index.html'), 'utf8').split('\n');
const find = prefix => lines.findIndex(line => line.startsWith(prefix));
const engine = lines.slice(find('const STEM = '), find('/* UI */')).join('\n');
const sandbox = { console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'korean-lunar-calendar.min.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'calendar-data.js'), 'utf8'), sandbox);
vm.runInContext(`${engine}
Object.assign(globalThis, { calcSaju, dayGanji, yearGanji, toJD, fromJD, getDatePillars, getMonthStem, getHourStem, getTimePrefs, getSipsin, STEM_EL, BRANCH_EL, JIJANGAN, STEM, BRANCH });`, sandbox);
const E = sandbox;
const P = require('../pro-tools.js');
const PREFS = { dst: true, lon: false, jasi: 'ya' };
const chart = (y, m, d, h, mi, unknown = false, gender = 'M') => E.calcSaju({ year: y, month: m, day: d, hour: h, minute: mi, calendar: 'solar', gender, unknown, timePrefs: PREFS });
const pillars = s => [s.hStem >= 0 ? E.STEM[s.hStem] + E.BRANCH[s.hBranch] : '', E.STEM[s.dStem] + E.BRANCH[s.dBranch], E.STEM[s.mStem] + E.BRANCH[s.mBranch], E.STEM[s.yStem] + E.BRANCH[s.yBranch]].join(' ');

test('기준 명식 1989.03.19 14:30은 그대로 己未 戊寅 丁卯 己巳', () => {
  assert.equal(pillars(chart(1989, 3, 19, 14, 30)), '己未 戊寅 丁卯 己巳');
});

test('여덟 글자를 한자·한글 모두 읽는다', () => {
  const a = P.parseGanjiText('己巳 丁卯 戊寅 己未');
  const b = P.parseGanjiText('기사정묘무인기미');
  assert.deepEqual(a, b);
  assert.equal(a.length, 4);
  assert.equal(P.parseGanjiText('甲丑 丁卯 戊寅'), null); // 甲丑은 60갑자에 없다
});

test('간지 역산: 己巳 丁卯 戊寅 己未는 1989.03.19 未시를 찾는다', () => {
  const [y, m, d, h] = P.parseGanjiText('己巳 丁卯 戊寅 己未');
  const r = P.reverseLookup(E, { y, m, d, h }, { from: 1900, to: 2050, timePrefs: PREFS });
  assert.deepEqual(r.problems, []);
  const found = r.items.map(i => `${i.year}-${i.month}-${i.day} ${i.ranges.map(P.rangeText).join(',')}`);
  assert.ok(found.includes('1989-3-19 13:00~14:59'), found.join(' / '));
  // 찾은 시각을 다시 펼치면 같은 여덟 글자
  for (const item of r.items) {
    const mid = Math.floor((item.ranges[0].start + item.ranges[0].end) / 2);
    assert.equal(pillars(chart(item.year, item.month, item.day, Math.floor(mid / 60), mid % 60)), '己未 戊寅 丁卯 己巳');
  }
});

test('간지 역산: 절입이 낀 날은 분 단위로 자른다 (2024 입춘 17:27)', () => {
  // 2024.02.04 17:27 입춘 직후 甲辰년 丙寅월
  const s = chart(2024, 2, 4, 18, 0);
  const t = { y: { stem: s.yStem, branch: s.yBranch }, m: { stem: s.mStem, branch: s.mBranch }, d: { stem: s.dStem, branch: s.dBranch }, h: null };
  const r = P.reverseLookup(E, t, { from: 2024, to: 2024, timePrefs: PREFS });
  const day = r.items.find(i => i.year === 2024 && i.month === 2 && i.day === 4);
  assert.ok(day, '2024-02-04가 나와야 한다');
  assert.equal(day.ranges[0].start, 17 * 60 + 27);
  assert.equal(day.ranges[0].end, 1439);
});

test('간지 역산: 월주·시주가 앞 기둥과 맞지 않으면 알려 준다', () => {
  const [y, , d] = P.parseGanjiText('己巳 丁卯 戊寅');
  const r = P.reverseLookup(E, { y, m: { stem: 0, branch: 2 }, d, h: { stem: 0, branch: 0 } });
  assert.equal(r.items.length, 0);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0], /丙寅/);
  assert.match(r.problems[1], /壬子/);
});

test('명식 사이 합·충·형: 기둥끼리 맞대어 찾는다', () => {
  const a = chart(1989, 3, 19, 14, 30); // 己未 戊寅 丁卯 己巳
  const b = chart(1990, 9, 1, 10, 0);
  const list = P.pairRelations(a, b);
  for (const item of list) assert.ok(['hap', 'chung', 'hyeong', 'pa', 'hae'].includes(item.kind));
  // 자기 자신과는 일지 寅寅 같은 글자라 충은 없고, 卯↔卯 같은 자리도 충이 없다.
  const self = P.pairRelations(a, a);
  assert.equal(self.filter(x => x.kind === 'chung').length, 0);
  // 寅巳는 형이자 해
  const ys = self.filter(x => x.part === 'branch' && x.ai === 1 && x.bi === 3).map(x => x.kind).sort();
  assert.deepEqual(ys, ['hae', 'hyeong']);
  assert.ok(self.every(x => typeof x.text === 'string' && x.text.length));
});

test('신강·신약 점수와 격국 참고', () => {
  const s = chart(1989, 3, 19, 14, 30);
  const st = P.strength(E, s);
  assert.equal(st.score, 55); // 년간·월간·시간·년지 10 + 시지 15
  assert.equal(st.verdict, '중화');
  assert.equal(st.deukryeong, false);
  const gk = P.geokguk(E, s);
  assert.equal(gk.name, '정관격'); // 卯월 정기 乙, 투출 없음
  const unknown = P.strength(E, chart(1989, 3, 19, 0, 0, true));
  assert.equal(unknown.hasHour, false);
  assert.equal(unknown.rows.length, 5);
});

test('인쇄용 명식지: 원국·대운·세운이 한 장에 들어간다', () => {
  const s = chart(1989, 3, 19, 14, 30);
  s.name = '홍길동';
  const html = P.printSheet(E, s, { today: new Date(2026, 11, 11), focusYear: 2026, twelveStage: () => '관대' });
  assert.match(html, /홍길동/);
  assert.match(html, /원국/);
  assert.match(html, /대운/);
  assert.match(html, /세운/);
  assert.equal((html.match(/ps-luck-item/g) || []).length, s.daeun.list.length + 10);
});
