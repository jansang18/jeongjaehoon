const assert = require('node:assert/strict');
const { test } = require('node:test');
const { isFoundingDate, normalizeCompanies, createClient } = require('../company-lookup.js');

const endpoint = 'https://example.test/manseCompanyLookup';
const source = '금융위원회 기업기본정보';
const company = (overrides = {}) => ({
  corpNumber: '1301110006246',
  name: '삼성전자(주)',
  address: '경기도 수원시 영통구 삼성로 129',
  market: '유가증권시장',
  foundedOn: '1969-01-13',
  source,
  fetchedAt: '2026-12-07T00:00:00.000Z',
  ...overrides,
});
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
const rejectsCode = (promise, code) => assert.rejects(promise, error => error?.code === code);

test('founding dates stay inside the supported calendar', () => {
  for (const date of ['1026-01-01', '1969-01-13', '2024-02-29', '2099-12-31']) {
    assert.equal(isFoundingDate(date), true, date);
  }
  for (const date of ['19690113', '1969-02-31', '1025-12-31', '2100-01-01', '1969-1-13']) {
    assert.equal(isFoundingDate(date), false, date);
  }
});

test('search rejects a short or empty name before any request', async () => {
  let calls = 0;
  const client = createClient({ endpoint, fetcher: async () => { calls++; return response({}); } });
  await rejectsCode(client.search('   '), 'empty-query');
  await rejectsCode(client.search('주식회사'), 'invalid-query');
  await rejectsCode(client.search('가'.repeat(81)), 'invalid-query');
  assert.equal(calls, 0);
});

test('a company list keeps only checked fields', () => {
  const output = normalizeCompanies({ status: 'found', companies: [company({ extra: '<script>' })] });
  assert.equal(output.companies[0].extra, undefined);
  assert.equal(output.companies[0].foundedOn, '1969-01-13');
  const undated = normalizeCompanies({ status: 'found', companies: [company({ foundedOn: undefined, address: undefined, market: undefined })] });
  assert.equal(undated.companies[0].foundedOn, undefined);
  assert.equal(undated.companies[0].name, '삼성전자(주)');
  assert.deepEqual(normalizeCompanies({ status: 'not-found', companies: [] }), { status: 'not-found', companies: [] });
});

test('a tampered company response is not usable', () => {
  for (const body of [
    null,
    { status: 'found', companies: [] },
    { status: 'not-found', companies: [company()] },
    { status: 'found', companies: [company({ source: 'other' })] },
    { status: 'found', companies: [company({ foundedOn: '1025-12-31' })] },
    { status: 'found', companies: [company({ corpNumber: '12' })] },
    { status: 'found', companies: Array.from({ length: 9 }, () => company()) },
  ]) assert.throws(() => normalizeCompanies(body), error => error?.code === 'unavailable');
});

test('gateway errors become messages the screen can show', async () => {
  const cases = [
    [429, { error: 'rate-limited' }, 'rate-limited'],
    [503, { error: 'company-lookup-unconfigured' }, 'missing-key'],
    [502, { error: 'company-lookup-unauthorized' }, 'unauthorized'],
    [400, { error: 'company-query-rejected' }, 'invalid-query'],
    [400, { error: 'invalid-request' }, 'unconfigured'],
    [502, { error: 'company-lookup-unavailable' }, 'unavailable'],
  ];
  for (const [status, body, code] of cases) {
    const client = createClient({ endpoint, fetcher: async () => response(body, status) });
    await rejectsCode(client.search('삼성전자'), code);
  }
});

test('the request asks only the company route and can be cancelled', async () => {
  let seen = '';
  const client = createClient({
    endpoint,
    fetcher: async (url, options) => {
      seen = url;
      options.signal.addEventListener('abort', () => {});
      return response({ status: 'found', companies: [company()] });
    },
  });
  const found = await client.search(' 삼성전자 ');
  assert.equal(found.companies[0].name, '삼성전자(주)');
  assert.equal(seen, endpoint + '?q=' + encodeURIComponent('삼성전자'));

  const abortable = (_url, options) => new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (options.signal.aborted) abort();
    else options.signal.addEventListener('abort', abort, { once: true });
  });
  await rejectsCode(createClient({ endpoint, timeoutMs: 20, fetcher: abortable }).search('삼성전자'), 'timeout');
  const controller = new AbortController();
  const pending = createClient({ endpoint, timeoutMs: 1000, fetcher: abortable }).search('삼성전자', controller.signal);
  controller.abort();
  await assert.rejects(pending, error => error?.name === 'AbortError');
});
