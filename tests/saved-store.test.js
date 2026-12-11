const test = require('node:test');
const assert = require('node:assert/strict');
const SavedStore = require('../saved-store.js');

test('저장 한도는 10만 개다', () => {
  assert.equal(SavedStore.MAX_RECORDS, 100000);
});

test('조각난 백업 파일에서 기록을 하나씩 꺼낸다', () => {
  const backup = JSON.stringify({ app: '잔상[만세력', version: 1, records: [
    { name: '}{"[', extra: { list: [1, { a: 2 }] } },
    { name: '둘째' }
  ], after: [9] });
  for (const size of [1, 3, 7, 64]) {
    const found = [];
    const scanner = SavedStore.recordScanner(piece => found.push(piece));
    for (let i = 0; i < backup.length; i += size) scanner.push(backup.slice(i, i + size));
    assert.equal(found.at(-1), null);
    assert.deepEqual(found.slice(0, -1).map(piece => JSON.parse(piece).name), ['}{"[', '둘째']);
  }
});

test('즐겨찾기가 먼저, 그다음 최신 순서로 정렬된다', () => {
  const order = record => SavedStore.compact(record).o;
  assert.deepEqual(order({ id: 'a', fav: true, savedAt: 5 }), [0, -5, 'a']);
  assert.deepEqual(order({ id: 'b', savedAt: 9 }), [1, -9, 'b']);
});

test('화면에 필요 없는 큰 계산값은 저장하지 않는다', () => {
  const small = SavedStore.compact({ id: 'a', name: '갑', savedAt: 1, dStem: 0, huge: 'x'.repeat(5000) });
  assert.equal(Object.hasOwn(small, 'huge'), false);
  assert.equal(small.dStem, 0);
});

test('고객 그룹: 그룹으로 찾고, 그룹만 내보낸다', async () => {
  await SavedStore.putMany([
    { id: 'g1', name: '가', group: '가족', savedAt: 3, year: 1980, month: 1, day: 1 },
    { id: 'g2', name: '나', group: '단골', savedAt: 2, year: 1981, month: 1, day: 1 },
    { id: 'g3', name: '다', savedAt: 1, year: 1982, month: 1, day: 1 }
  ]);
  assert.equal(SavedStore.compact({ id: 'x', group: '가족' }).group, '가족');
  const family = await SavedStore.search('', { group: '가족' });
  assert.deepEqual(family.items.map(r => r.id), ['g1']);
  const none = await SavedStore.search('', { group: '' });
  assert.ok(none.items.some(r => r.id === 'g3') && !none.items.some(r => r.group));
  const byText = await SavedStore.search('단골');
  assert.ok(byText.items.some(r => r.id === 'g2'));
  const { blob, count } = await SavedStore.exportBlob(null, r => r.group === '가족');
  assert.equal(count, 1);
  const data = JSON.parse(await blob.text());
  assert.equal(data.count, 1);
  assert.deepEqual(data.records.map(r => [r.name, r.group]), [['가', '가족']]);
});
