// 만세력의 건물 날짜 조회 중계. 원 서버의 두 API는 CORS를 허용하지 않아 여기서 대신 부른다.
// 회사 설립일(/manseCompanyLookup)은 company-gateway.mjs 가 같은 Worker에서 받는다.
import companyLookup from './company-gateway.mjs';
const UPSTREAM = 'https://chwimyeongseon-pungsu.netlify.app/.netlify/functions/';
const ORIGINS = new Set([
  'https://jansang18.github.io',
  'https://appassets.androidplatform.net',
  'https://localhost', 'http://localhost', 'capacitor://localhost',
  'http://localhost:8765', 'http://127.0.0.1:8765',
]);

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.endsWith('/manseCompanyLookup')) return companyLookup.fetch(request, env);
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (origin && !ORIGINS.has(origin)) return reply({ error: 'forbidden-origin' }, 403);
    if (origin) headers['Access-Control-Allow-Origin'] = origin;
    if (request.method !== 'GET') return reply({ error: 'method-not-allowed' }, 405);

    const params = new URL(request.url).searchParams;
    const action = params.get('action');
    const text = key => (params.get(key) || '').trim();
    const valid = value => value.length > 0 && value.length <= 200;
    let target;
    if (action === 'search' && valid(text('q'))) {
      target = new URL('geocode', UPSTREAM);
      target.searchParams.set('q', text('q'));
    } else if (action === 'registry' && valid(text('parcelAddress')) && text('buildingName').length <= 200) {
      target = new URL('buildingRegistryV2', UPSTREAM);
      target.searchParams.set('parcelAddress', text('parcelAddress'));
      if (text('buildingName')) target.searchParams.set('buildingName', text('buildingName'));
    } else return reply({ error: 'invalid-request' }, 400);

    if (env?.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' })).success) {
      return reply({ error: 'rate-limited' }, 429);
    }
    try {
      // 원 서버의 건축HUB 호출이 자주 약 7초 뒤 502로 끝나므로(2026-12-05 실측 성공률 약 40%) 시간 안에서 여러 번 다시 부른다.
      const signal = AbortSignal.timeout(36000);
      const load = () => fetch(target.href, { headers: { Accept: 'application/json' }, signal });
      let response;
      for (let attempt = 1; attempt <= 5; attempt++) {
        response = attempt < 5 ? await load().catch(() => null) : await load();
        if (response && ![502, 503, 504].includes(response.status)) break;
        if (attempt < 5) await new Promise(done => setTimeout(done, 300));
      }
      if (!response) throw new Error('upstream unreachable');
      if (response.status === 429) return reply({ error: 'rate-limited' }, 429);
      if (!response.ok) throw new Error(`upstream ${response.status}`);
      const raw = await response.text();
      if (raw.length > 512 * 1024) throw new Error('upstream too large');
      const body = JSON.parse(raw);
      // OSM 후보의 조합 주소는 건축물대장 조회에 쓰지 않는다.
      if (action === 'search') {
        // 카카오 순서는 같은 이름이면 지방(창원 은마아파트)이 먼저 올 수 있어, 같은 신뢰도 안에서 서울→경기·인천→그 밖 순으로 세운다.
        // shortcut: 원 서버가 주는 5개 안에서만 정렬, 원하는 건물이 아예 빠지면 원 서버 geocode 개수를 늘려야 함.
        const rank = place => ({ exact: 0, close: 1, broad: 2 }[place.confidence] ?? 3) * 3 +
          (/^서울/.test(place.displayName) ? 0 : /^(경기|인천)/.test(place.displayName) ? 1 : 2);
        body.results = body.results.filter(place => place?.provider === 'kakao').sort((a, b) => rank(a) - rank(b));
      }
      return reply(body);
    } catch (error) {
      console.error(action, error.message);
      return reply({ error: 'building-lookup-unavailable' }, 502);
    }
  },
};
