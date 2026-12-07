// 만세력의 회사 설립일 조회 중계.
// 금융위원회 기업기본정보(공공데이터포털)는 브라우저 CORS를 허용하지 않고, 인증키를 페이지에 두면 안 된다.
// 키는 Worker 비밀 DATA_GO_KR_SERVICE_KEY 에만 둔다. 응답에는 키를 넣지 않는다.
const UPSTREAM = 'https://apis.data.go.kr/1160100/service/GetCorpBasicInfoService_V2/getCorpOutline_V2';
const SOURCE = '금융위원회 기업기본정보';
const ORIGINS = new Set([
  'https://jansang18.github.io',
  'https://appassets.androidplatform.net',
  'https://localhost', 'http://localhost', 'capacitor://localhost',
  'http://localhost:8765', 'http://127.0.0.1:8765',
]);

const fail = code => Object.assign(new Error(code), { code });

export function normalizeCompanyName(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/주식회사|\(주\)|㈜|유한회사|\(유\)|㈔|사단법인|재단법인/g, '')
    .replace(/[\s·.,&()（）'"“”]/g, '')
    .toLowerCase();
}

function clean(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return text.length > max ? text.slice(0, max) : text;
}

export function isFoundingDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  if (year < 1026 || year > 2099) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function foundingDate(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{8}$/.test(text)) return '';
  const iso = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
  return isFoundingDate(iso) ? iso : '';
}

function marketLabel(value) {
  const text = clean(value, 40);
  if (!text || text === '기타' || text === '-') return '';
  return text;
}

export function withServiceKey(url, raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  // 인코딩 키는 이미 %xx 형태다. 한 번 더 인코딩하면 포털이 키를 거절한다.
  if (/%[0-9A-Fa-f]{2}/.test(value)) {
    return `${url.origin}${url.pathname}?${url.searchParams.toString()}&serviceKey=${value}`;
  }
  url.searchParams.set('serviceKey', value);
  return url.href;
}

export function selectCompanies(items, query) {
  const needle = normalizeCompanyName(query);
  if (needle.length < 2) return [];
  const byNumber = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const corpNumber = String(item.crno ?? '').trim();
    if (!/^\d{13}$/.test(corpNumber) || /^0+$/.test(corpNumber)) continue;
    const name = clean(item.corpNm, 200);
    if (!name) continue;
    const normalized = normalizeCompanyName(name);
    if (!normalized.includes(needle)) continue;
    const stamp = String(item.lastOpegDt ?? '');
    const previous = byNumber.get(corpNumber);
    if (previous && previous.stamp >= stamp) continue;
    byNumber.set(corpNumber, { item, name, normalized, stamp, corpNumber });
  }
  return [...byNumber.values()]
    .map(entry => {
      const market = marketLabel(entry.item.corpRegMrktDcdNm);
      const listed = /유가|코스닥|코넥스/.test(market) ? 0 : 1;
      const score = entry.normalized === needle ? 0 : entry.normalized.startsWith(needle) ? 1 : 2;
      const company = { corpNumber: entry.corpNumber, name: entry.name };
      const address = clean(entry.item.enpBsadr, 300);
      const foundedOn = foundingDate(entry.item.enpEstbDt);
      if (address) company.address = address;
      if (market) company.market = market;
      if (foundedOn) company.foundedOn = foundedOn;
      return { company, score, listed, length: entry.name.length, corpNumber: entry.corpNumber };
    })
    .sort((a, b) => a.score - b.score || a.listed - b.listed || a.length - b.length || a.corpNumber.localeCompare(b.corpNumber))
    .slice(0, 8)
    .map(entry => entry.company);
}

function asItems(body) {
  const raw = body?.items?.item ?? body?.items;
  if (!raw || typeof raw === 'string') return [];
  return Array.isArray(raw) ? raw : [raw];
}

async function loadOutline(name, rows, key, signal) {
  const url = new URL(UPSTREAM);
  url.searchParams.set('pageNo', '1');
  url.searchParams.set('numOfRows', String(rows));
  url.searchParams.set('resultType', 'json');
  url.searchParams.set('corpNm', name);
  const href = withServiceKey(url, key);
  const once = () => fetch(href, { headers: { Accept: 'application/json' }, cache: 'no-store', signal });
  let response;
  try {
    response = await once();
    if ([502, 503, 504].includes(response.status)) {
      await new Promise(done => setTimeout(done, 250));
      response = await once();
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    await new Promise(done => setTimeout(done, 250));
    response = await once();
  }
  if (response.status === 429) throw fail('rate-limited');
  if (!response.ok) throw fail('unavailable');
  const raw = await response.text();
  if (raw.length > 512 * 1024) throw fail('unavailable');
  let json;
  try { json = JSON.parse(raw); } catch (_) { throw fail('unavailable'); }
  const code = String(json?.response?.header?.resultCode ?? '');
  if (code === '22') throw fail('rate-limited');
  if (['20', '30', '31', '32', '33'].includes(code)) throw fail('unauthorized');
  if (code !== '00' && code !== '03') throw fail('unavailable');
  return asItems(json.response?.body);
}

function variants(query) {
  if (query.length > 60) return [];
  if (/주식회사|\(주\)|㈜/.test(query)) return [];
  return [`${query}(주)`, `주식회사 ${query}`];
}

async function searchCompanies(query, key, signal) {
  const first = await loadOutline(query, 80, key, signal);
  let items = first;
  if (!first.some(item => normalizeCompanyName(item?.corpNm) === normalizeCompanyName(query))) {
    const extras = await Promise.all(variants(query).map(async name => {
      try { return await loadOutline(name, 30, key, signal); }
      catch (error) {
        if (error.code === 'rate-limited' || error.code === 'unauthorized') throw error;
        return [];
      }
    }));
    items = first.concat(...extras);
  }
  return selectCompanies(items, query);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (origin && !ORIGINS.has(origin)) return reply({ error: 'forbidden-origin' }, 403);
    if (origin) headers['Access-Control-Allow-Origin'] = origin;
    if (request.method !== 'GET') return reply({ error: 'method-not-allowed' }, 405);

    const query = (new URL(request.url).searchParams.get('q') || '').trim().replace(/\s+/g, ' ');
    if (!query || query.length > 80 || normalizeCompanyName(query).length < 2) {
      return reply({ error: 'company-query-rejected' }, 400);
    }
    const key = env?.DATA_GO_KR_SERVICE_KEY;
    if (!String(key || '').trim()) return reply({ error: 'company-lookup-unconfigured' }, 503);
    if (env?.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' })).success) {
      return reply({ error: 'rate-limited' }, 429);
    }

    try {
      const signal = AbortSignal.timeout(20000);
      const companies = await searchCompanies(query, key, signal);
      const fetchedAt = new Date().toISOString();
      return reply({
        status: companies.length ? 'found' : 'not-found',
        companies: companies.map(company => ({ ...company, source: SOURCE, fetchedAt })),
      });
    } catch (error) {
      console.error('company', error.code || 'unavailable');
      if (error.code === 'rate-limited') return reply({ error: 'rate-limited' }, 429);
      if (error.code === 'unauthorized') return reply({ error: 'company-lookup-unauthorized' }, 502);
      return reply({ error: 'company-lookup-unavailable' }, 502);
    }
  },
};
