const test = require('node:test');
const assert = require('node:assert/strict');

const load = async () => (await import('../server/building-gateway.mjs')).default;
const site = 'https://jansang18.github.io';
const call = (gateway, query, { origin = site, env } = {}) => gateway.fetch(
  new Request(`https://gateway.test/manseBuildingLookup?${query}`, { headers: { Origin: origin } }), env);

function upstream(t, reply) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => { calls.push(new URL(url)); return reply(); });
  return calls;
}

test('search는 현재 배포의 geocode를 부르고 카카오 후보만 넘긴다', async t => {
  const calls = upstream(t, () => Response.json({ mode: 'hybrid', results: [{ provider: 'kakao', name: 'A' }, { provider: 'openstreetmap', name: 'B' }] }));
  const response = await call(await load(), 'action=search&q=%EB%8F%84%EA%B3%A1');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), site);
  assert.equal(calls[0].href, 'https://chwimyeongseon-pungsu.netlify.app/.netlify/functions/geocode?q=%EB%8F%84%EA%B3%A1');
  assert.deepEqual((await response.json()).results.map(place => place.name), ['A']);
});

test('search는 같은 신뢰도 안에서 서울→경기·인천→그 밖 순으로 세운다', async t => {
  const place = (name, displayName, confidence) => ({ provider: 'kakao', name, displayName, confidence });
  upstream(t, () => Response.json({ mode: 'hybrid', results: [
    place('창원', '경남 창원시 구암서4길 15', 'exact'), place('서울', '서울 강남구 삼성로 212', 'exact'),
    place('부산', '부산 북구 만덕대로 39', 'close'), place('인천', '인천 남동구 1', 'exact'), place('교차로', '서울 강남구 대치동', 'close')] }));
  const response = await call(await load(), 'action=search&q=a');
  assert.deepEqual((await response.json()).results.map(p => p.name), ['서울', '인천', '창원', '교차로', '부산']);
});

test('registry는 buildingRegistryV2로 주소와 건물명만 넘긴다', async t => {
  const calls = upstream(t, () => Response.json({ status: 'not-found', records: [] }));
  const response = await call(await load(), 'action=registry&parcelAddress=a%201&buildingName=b&extra=x');
  assert.equal(response.status, 200);
  assert.equal(calls[0].pathname, '/.netlify/functions/buildingRegistryV2');
  assert.deepEqual([...calls[0].searchParams], [['parcelAddress', 'a 1'], ['buildingName', 'b']]);
});

test('안드로이드 앱 출처는 허용하고 다른 출처·잘못된 입력은 부르지 않는다', async t => {
  const calls = upstream(t, () => Response.json({ status: 'not-found', records: [] }));
  const gateway = await load();
  assert.equal((await call(gateway, 'action=registry&parcelAddress=a', { origin: 'https://appassets.androidplatform.net' })).status, 200);
  assert.equal((await call(gateway, 'action=search&q=a', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(gateway, 'action=search&q=')).status, 400);
  assert.equal((await call(gateway, `action=search&q=${'a'.repeat(201)}`)).status, 400);
  assert.equal((await call(gateway, 'action=delete&q=a')).status, 400);
  assert.equal(calls.length, 1);
});

test('분당 제한과 원 서버의 429는 429, 그 밖의 실패는 502', async t => {
  let status = 429;
  const calls = upstream(t, () => new Response('x', { status }));
  const gateway = await load();
  const env = { LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await call(gateway, 'action=search&q=a', { env })).status, 429);
  assert.equal(calls.length, 0);
  assert.equal((await call(gateway, 'action=search&q=a')).status, 429);
  status = 404;
  const failed = await call(gateway, 'action=search&q=a');
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.get('Access-Control-Allow-Origin'), site);
});

test('일시 오류는 최대 5번까지 다시 부르고, 너무 큰 응답은 502', async t => {
  const fail = () => new Response('x', { status: 502 });
  const replies = [new Response('x', { status: 503 }), fail(), fail(), Response.json({ status: 'not-found', records: [] }),
    fail(), fail(), fail(), fail(), fail(),
    new Response(JSON.stringify({ results: [], pad: 'a'.repeat(600000) }))];
  const calls = upstream(t, () => replies.shift());
  const gateway = await load();
  assert.equal((await call(gateway, 'action=registry&parcelAddress=a')).status, 200);
  assert.equal(calls.length, 4);
  assert.equal((await call(gateway, 'action=registry&parcelAddress=a')).status, 502);
  assert.equal(calls.length, 9);
  assert.equal((await call(gateway, 'action=search&q=a')).status, 502);
});
