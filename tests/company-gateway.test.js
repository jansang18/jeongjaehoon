const test = require('node:test');
const assert = require('node:assert/strict');

const site = 'https://jansang18.github.io';
const loadCompany = async () => import('../server/company-gateway.mjs');
const loadBuilding = async () => (await import('../server/building-gateway.mjs')).default;

function outline(items, { code = '00', total = items.length } = {}) {
  const item = items.length === 1 ? items[0] : items;
  return Response.json({
    response: {
      header: { resultCode: code, resultMsg: 'NORMAL SERVICE.' },
      body: { numOfRows: 80, pageNo: 1, totalCount: total, items: items.length ? { item } : '' },
    },
  });
}

const samsung = (overrides = {}) => ({
  crno: '1301110006246',
  corpNm: '삼성전자(주)',
  enpBsadr: '경기도  수원시 영통구 삼성로 129',
  enpEstbDt: '19690113',
  corpRegMrktDcdNm: '유가증권시장',
  lastOpegDt: '20260928',
  bzno: '1248100998',
  ...overrides,
});

function call(gateway, query, { origin = site, env = { DATA_GO_KR_SERVICE_KEY: 'test-key' } } = {}) {
  return gateway.fetch(new Request(`https://gateway.test/manseCompanyLookup?${query}`, {
    headers: origin ? { Origin: origin } : {},
  }), env);
}

test('정식 명칭을 앞으로 세우고 같은 법인의 옛 행은 버린다', async () => {
  const { selectCompanies } = await loadCompany();
  const companies = selectCompanies([
    samsung({ crno: '1101112222222', corpNm: '삼성전자서비스(주)', enpEstbDt: '19900101', corpRegMrktDcdNm: '기타', enpBsadr: '서울 강남구' }),
    samsung({ crno: '1355113333333', corpNm: '삼성전자잠실판매', enpEstbDt: '20010101', corpRegMrktDcdNm: '', lastOpegDt: '20200101' }),
    samsung({ lastOpegDt: '20200101', enpEstbDt: '18000101' }),
    samsung(),
    samsung({ crno: '0000000000000', corpNm: '삼성전자해외' }),
    null,
  ], '삼성전자');
  assert.equal(companies[0].name, '삼성전자(주)');
  assert.equal(companies[0].foundedOn, '1969-01-13');
  assert.equal(companies[0].address, '경기도 수원시 영통구 삼성로 129');
  assert.equal(companies[0].market, '유가증권시장');
  assert.equal(companies.some(company => company.corpNumber === '0000000000000'), false);
  assert.deepEqual(companies.map(company => company.corpNumber), ['1301110006246', '1355113333333', '1101112222222']);
  assert.equal(JSON.stringify(companies).includes('1248100998'), false);
});

test('인증키는 응답에 없고, 인코딩 키는 한 번만 붙인다', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => { calls.push(String(url)); return outline([samsung()]); });
  const { default: gateway, withServiceKey } = await loadCompany();
  const response = await call(gateway, 'q=' + encodeURIComponent('삼성전자'), { env: { DATA_GO_KR_SERVICE_KEY: 'abc+def/key==' } });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), site);
  assert.equal(JSON.stringify(body).includes('abc+def'), false);
  assert.equal(JSON.stringify(body).includes('1248100998'), false);
  assert.match(calls[0], /serviceKey=abc%2Bdef%2Fkey%3D%3D/);
  assert.equal(calls.length, 1);
  const encoded = withServiceKey(new URL('https://apis.data.go.kr/path?pageNo=1'), 'abc%2Bdef');
  assert.match(encoded, /serviceKey=abc%2Bdef$/);
  assert.equal(encoded.includes('%252B'), false);
});

test('첫 페이지에 정식 명칭이 없으면 (주)와 주식회사로 한 번 더 찾는다', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const name = new URL(url).searchParams.get('corpNm');
    calls.push(name);
    if (name === '삼성전자(주)') return outline([samsung()]);
    return outline([samsung({ crno: '1101112222222', corpNm: '삼성전자서비스(주)', corpRegMrktDcdNm: '기타' })]);
  });
  const gateway = (await loadCompany()).default;
  const body = await (await call(gateway, 'q=' + encodeURIComponent('삼성전자'))).json();
  assert.deepEqual(calls, ['삼성전자', '삼성전자(주)', '주식회사 삼성전자']);
  assert.equal(body.companies[0].name, '삼성전자(주)');
  assert.equal(body.companies[0].source, '금융위원회 기업기본정보');
  assert.equal(Number.isFinite(Date.parse(body.companies[0].fetchedAt)), true);
});

test('키가 없거나 출처·입력이 잘못되면 기업정보 API를 부르지 않는다', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async () => { calls.push(1); return outline([]); });
  const gateway = (await loadCompany()).default;
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('삼성전자'), { env: {} })).status, 503);
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('삼성전자'), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(gateway, 'q=')).status, 400);
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('주식회사'))).status, 400);
  assert.equal((await call(gateway, `q=${'가'.repeat(81)}`)).status, 400);
  const limited = await call(gateway, 'q=' + encodeURIComponent('삼성전자'), { env: { DATA_GO_KR_SERVICE_KEY: 'k', LIMIT: { limit: async () => ({ success: false }) } } });
  assert.equal(limited.status, 429);
  assert.equal(calls.length, 0);
});

test('포털 오류 코드와 일시 오류를 상태 코드로 나눈다', async t => {
  const replies = [
    outline([], { code: '03' }),
    outline([], { code: '22' }),
    outline([], { code: '30' }),
    new Response('x', { status: 502 }),
    outline([samsung()]),
    new Response('not-json', { status: 200, headers: { 'content-type': 'text/plain' } }),
  ];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  const gateway = (await loadCompany()).default;
  assert.equal((await (await call(gateway, 'q=' + encodeURIComponent('없는회사(주)'))).json()).status, 'not-found');
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('삼성전자'))).status, 429);
  const denied = await call(gateway, 'q=' + encodeURIComponent('삼성전자'));
  assert.equal(denied.status, 502);
  assert.equal((await denied.json()).error, 'company-lookup-unauthorized');
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('삼성전자'))).status, 200);
  assert.equal((await call(gateway, 'q=' + encodeURIComponent('삼성전자'))).status, 502);
});

test('건물 중계의 회사 경로는 기업기본정보만 부르고 건물 검색은 그대로다', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(String(url));
    if (String(url).includes('getCorpOutline')) return outline([samsung()]);
    return Response.json({ mode: 'hybrid', results: [{ provider: 'kakao', name: 'A', displayName: '서울', confidence: 'exact' }] });
  });
  const building = await loadBuilding();
  const company = await building.fetch(new Request('https://gateway.test/manseCompanyLookup?q=' + encodeURIComponent('삼성전자'), {
    headers: { Origin: site },
  }), { DATA_GO_KR_SERVICE_KEY: 'secret-key' });
  assert.equal(company.status, 200);
  assert.match(calls[0], /getCorpOutline_V2/);
  assert.equal(JSON.stringify(await company.json()).includes('secret-key'), false);
  const search = await building.fetch(new Request('https://gateway.test/manseBuildingLookup?action=search&q=%EB%8F%84%EA%B3%A1', {
    headers: { Origin: site },
  }));
  assert.equal(search.status, 200);
  assert.match(calls[1], /\/geocode\?q=/);
});
