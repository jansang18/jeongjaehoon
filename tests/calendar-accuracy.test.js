// 만세력 정확도 회귀: 절입 시각, 1월 초 월주, 야자시·조자시, 윤달, 서머타임, 2051년 이후 한국 음력.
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
Object.assign(globalThis, { toJD, fromJD, findJeolgiJD, calcSaju, lunarToSolar, solarToLunar, resolveBirthTime, STEM, BRANCH });`, sandbox);

const S = sandbox;
const clock = jd => {
  const total = Math.round(jd * 1440);
  const day = Math.floor(total / 1440);
  const d = S.fromJD(day);
  const min = total - day * 1440;
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')} ${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};
const pillar = (s, k) => S.STEM[s[k + 'Stem']] + S.BRANCH[s[k + 'Branch']];
const chart = (y, m, d, h, mi, extra = {}) => S.calcSaju({
  year: y, month: m, day: d, hour: h, minute: mi, calendar: 'solar', gender: 'M', unknown: false,
  timePrefs: { dst: true, lon: false, jasi: 'ya' }, ...extra
});

test('절입 시각이 한국천문연구원 발표와 맞는다', () => {
  assert.equal(S.KoreanLunarCalendar !== undefined, true);
  assert.equal(clock(S.findJeolgiJD(2024, 315)), '2024-02-04 17:27');
  assert.equal(clock(S.findJeolgiJD(2025, 315)), '2025-02-03 23:10');
  assert.equal(clock(S.findJeolgiJD(2026, 315)), '2026-02-04 05:02');
});

test('입춘 직전·직후 출생의 년주가 갈린다 (2024 입춘 17:27)', () => {
  assert.equal(pillar(chart(2024, 2, 4, 17, 20), 'y'), '癸卯');
  assert.equal(pillar(chart(2024, 2, 4, 17, 30), 'y'), '甲辰');
});

test('소한 전 1월 초는 子월이다', () => {
  const s = chart(2000, 1, 1, 12, 0);
  assert.equal(pillar(s, 'y'), '己卯');
  assert.equal(pillar(s, 'm'), '丙子');
  assert.equal(pillar(s, 'd'), '戊午');
});

test('야자시는 당일 일주, 시주는 다음 날 子시. 조자시는 다음 날 일주', () => {
  const ya = chart(2000, 1, 1, 23, 30);
  assert.equal(pillar(ya, 'd'), '戊午');
  assert.equal(pillar(ya, 'h'), '甲子'); // 다음 날 己未일의 子시 (당일 戊午 기준이면 壬子)
  const jo = chart(2000, 1, 1, 23, 30, { timePrefs: { dst: true, lon: false, jasi: 'jo' } });
  assert.equal(pillar(jo, 'd'), '己未');
  assert.equal(pillar(jo, 'h'), '甲子');
  const zero = chart(2000, 1, 2, 0, 30);
  assert.equal(pillar(zero, 'd'), '己未');
  assert.equal(pillar(zero, 'h'), '甲子');
});

test('서머타임 기간은 1시간 빼서 시주를 본다', () => {
  // 1988-07-01 07:30(서머타임) = 표준시 06:30 → 卯시
  const s = chart(1988, 7, 1, 7, 30);
  assert.equal(S.BRANCH[s.hBranch], '卯');
  assert.ok(s.timeAdjust.notes.includes('서머타임 1시간 뺌'));
  const off = chart(1988, 7, 1, 7, 30, { timePrefs: { dst: false, lon: false, jasi: 'ya' } });
  assert.equal(S.BRANCH[off.hBranch], '辰');
  // 1987-12-01은 서머타임이 아니다
  assert.deepEqual([...chart(1987, 12, 1, 7, 30).timeAdjust.notes], []);
});

test('1954~61년 UTC+8:30 시기는 절입 비교 때 한국 표준시로 환산한다', () => {
  const s = chart(1960, 3, 1, 10, 0);
  assert.ok(s.timeAdjust.notes.includes('당시 표준시 UTC+8:30'));
  assert.equal(Math.round((s.jd - S.toJD(1960, 3, 1)) * 1440), 10 * 60 + 30);
});

test('경도 보정은 30분을 빼서 시주를 본다', () => {
  const s = chart(2000, 6, 1, 23, 20, { timePrefs: { dst: true, lon: true, jasi: 'ya' } });
  assert.equal(S.BRANCH[s.hBranch], '亥');
  const t = chart(2000, 6, 1, 23, 40, { timePrefs: { dst: true, lon: true, jasi: 'ya' } });
  assert.equal(S.BRANCH[t.hBranch], '子');
});

test('윤달 입력: 2023년 음력 윤2월 1일 = 양력 2023-03-22', () => {
  assert.deepEqual({ ...S.lunarToSolar(2023, 2, 1, true) }, { year: 2023, month: 3, day: 22 });
  assert.deepEqual({ ...S.lunarToSolar(2023, 2, 1, false) }, { year: 2023, month: 2, day: 20 });
  const s = S.calcSaju({ year: 2023, month: 2, day: 1, hour: 12, minute: 0, calendar: 'lunar', isLeap: true, gender: 'F', unknown: false });
  assert.equal(s.month, 3);
  assert.equal(s.day, 22);
  assert.equal(s.lunar.isLeap, true);
  assert.equal(S.lunarToSolar(2024, 2, 1, true), null);
});

test('2050~2051년 경계에서 확장 음력이 라이브러리와 이어진다', () => {
  for (const [y, m, d] of [[2050, 12, 31], [2050, 6, 15]]) {
    const lib = S.solarToLunar(y, m, d);
    const back = S.lunarToSolar(lib.y, lib.m, lib.d, lib.isLeap);
    assert.deepEqual({ ...back }, { year: y, month: m, day: d });
  }
  const first = S.solarToLunar(2051, 1, 1);
  const prev = S.solarToLunar(2050, 12, 31);
  assert.equal(first.y * 10000 + first.m * 100 + first.d > prev.y * 10000 + prev.m * 100 + prev.d, true);
  // 확장 표는 양력↔음력 왕복이 맞아야 한다
  for (let jd = S.toJD(2051, 1, 1); jd < S.toJD(2100, 1, 1); jd += 37) {
    const d = S.fromJD(jd);
    const lu = S.solarToLunar(d.y, d.m, d.d);
    const back = S.lunarToSolar(lu.y, lu.m, lu.d, lu.isLeap);
    assert.deepEqual({ ...back }, { year: d.y, month: d.m, day: d.d });
  }
});

test('음력 2050년은 확장 표와 라이브러리가 같은 날을 준다', () => {
  const lib = new S.KoreanLunarCalendar();
  for (let jd = S.toJD(2050, 1, 23); jd <= S.toJD(2050, 12, 31); jd++) {
    const d = S.fromJD(jd);
    lib.setSolarDate(d.y, d.m, d.d);
    const l = lib.getLunarCalendar();
    assert.deepEqual({ ...S.lunarToSolar(l.year, l.month, l.day, Boolean(l.intercalation)) }, { year: d.y, month: d.m, day: d.d });
  }
});
