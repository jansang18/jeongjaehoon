(function () {
  'use strict';

  const ENDPOINT = 'https://sineum-building.geukrak.workers.dev/manseCompanyLookup';
  const SOURCE = '금융위원회 기업기본정보';
  const fail = code => Object.assign(new Error(code), { code });
  const validText = (value, max = 300) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

  function normalizeCompanyName(value) {
    return String(value || '')
      .normalize('NFKC')
      .replace(/주식회사|\(주\)|㈜|유한회사|\(유\)|㈔|사단법인|재단법인/g, '')
      .replace(/[\s·.,&()（）'"“”]/g, '')
      .toLowerCase();
  }

  function isFoundingDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const year = Number(value.slice(0, 4));
    if (year < 1026 || year > 2099) return false;
    const date = new Date(value + 'T00:00:00.000Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function normalizeCompanies(body) {
    if (!body || !['found', 'not-found'].includes(body.status) || !Array.isArray(body.companies) || body.companies.length > 8 ||
      (body.status === 'not-found' ? body.companies.length !== 0 : body.companies.length === 0)) throw fail('unavailable');
    const companies = body.companies.map(company => {
      if (!company || !/^\d{13}$/.test(company.corpNumber) || !validText(company.name, 200) || company.source !== SOURCE ||
        typeof company.fetchedAt !== 'string' || !Number.isFinite(Date.parse(company.fetchedAt)) ||
        (company.foundedOn !== undefined && !isFoundingDate(company.foundedOn)) ||
        (company.address !== undefined && !validText(company.address, 300)) ||
        (company.market !== undefined && !validText(company.market, 40))) throw fail('unavailable');
      return {
        corpNumber: company.corpNumber,
        name: company.name.trim(),
        ...(company.address ? { address: company.address.trim() } : {}),
        ...(company.market ? { market: company.market.trim() } : {}),
        ...(company.foundedOn ? { foundedOn: company.foundedOn } : {}),
        source: company.source,
        fetchedAt: company.fetchedAt,
      };
    });
    return { status: body.status, companies };
  }

  function createClient({ fetcher = globalThis.fetch.bind(globalThis), timeoutMs = 25000, endpoint = ENDPOINT } = {}) {
    function input(value) {
      const query = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
      if (!query) throw fail('empty-query');
      if (query.length > 80 || normalizeCompanyName(query).length < 2) throw fail('invalid-query');
      return query;
    }
    async function request(params, signal) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener('abort', cancel, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      try {
        const url = new URL(endpoint);
        for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
        const response = await fetcher(url.toString(), {
          headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) {
          let error = '';
          try { error = (await response.json())?.error || ''; } catch (_) {}
          if (response.status === 429 || error === 'rate-limited') throw fail('rate-limited');
          if (error === 'company-lookup-unconfigured') throw fail('missing-key');
          if (error === 'company-lookup-unauthorized') throw fail('unauthorized');
          if (error === 'company-query-rejected') throw fail('invalid-query');
          if (response.status === 400 || error === 'invalid-request') throw fail('unconfigured');
          throw fail('unavailable');
        }
        return await response.json();
      } catch (error) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (timedOut) throw fail('timeout');
        if (error.code) throw error;
        throw fail('unavailable');
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
      }
    }
    return {
      async search(query, signal) { return normalizeCompanies(await request({ q: input(query) }, signal)); },
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { isFoundingDate, normalizeCompanyName, normalizeCompanies, createClient };
  }
  if (typeof document === 'undefined') return;

  const root = document.getElementById('companyLookup');
  if (!root) return;
  const byId = id => document.getElementById(id);
  const query = byId('companyQuery');
  const submit = byId('companySearchBtn');
  const status = byId('companyStatus');
  const places = byId('companyPlaces');
  const result = byId('companyResult');
  const client = createClient();
  let requestId = 0;
  let controller;
  let selected = null;
  let applying = false;

  function inputSnapshot() {
    return [byId('inputName').value, byId('inBirth').value, byId('inTime').value,
      document.querySelector('#segCal .active')?.dataset.val,
      document.querySelector('#segGender .active')?.dataset.val].join('\u0000');
  }

  function reset() {
    ++requestId;
    controller?.abort();
    controller = null;
    selected = null;
    places.replaceChildren();
    result.hidden = true;
    submit.disabled = false;
    submit.textContent = '조회';
    root.removeAttribute('aria-busy');
  }

  function showResult() {
    result.hidden = !selected;
    if (!selected) return;
    byId('companyName').textContent = selected.name;
    const detail = [selected.address, selected.market].filter(Boolean).join(' · ');
    byId('companyAddress').textContent = detail || `법인등록번호 ${selected.corpNumber.slice(0, 6)}-${selected.corpNumber.slice(6)}`;
    const time = byId('companyFoundedOn');
    time.textContent = selected.foundedOn ? selected.foundedOn.replace(/-/g, '.') : '정보 없음';
    if (selected.foundedOn) time.dateTime = selected.foundedOn;
    else time.removeAttribute('datetime');
    const fetched = new Date(selected.fetchedAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
    byId('companySource').textContent = `${selected.source} · ${fetched} 조회`;
    byId('companyApplyBtn').hidden = !selected.foundedOn;
    for (const button of places.querySelectorAll('.building-place')) {
      button.setAttribute('aria-pressed', button.dataset.corp === selected.corpNumber ? 'true' : 'false');
    }
  }

  function openCompanyChart() {
    if (!selected?.foundedOn || !isFoundingDate(selected.foundedOn)) return;
    applying = true;
    try {
      byId('inBirth').value = selected.foundedOn.replace(/-/g, '');
      byId('inTime').value = '';
      byId('inputName').value = selected.name;
      document.querySelector('#segCal button[data-val="solar"]').click();
      for (const id of ['inBirth', 'inTime', 'inputName']) byId(id).dispatchEvent(new Event('input', { bubbles: true }));
      if (typeof clearInErr === 'function') clearInErr();
      status.textContent = `${selected.foundedOn} 설립일로 만세력을 열었습니다. 시각 정보가 없어 시간은 비워두었습니다.`;
      byId('calcBtn').click();
      byId('tab-result').focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    } finally { applying = false; }
  }

  function choose(company) {
    selected = company;
    showResult();
    if (!company.foundedOn) {
      status.textContent = '이 회사의 설립일을 찾지 못했습니다. 확인한 날짜를 아래 입력칸에 직접 넣어주세요.';
      return;
    }
    status.textContent = '설립일로 만세력을 열고 있습니다.';
    openCompanyChart();
  }

  async function run(text) {
    reset();
    const token = requestId;
    const beforeInput = inputSnapshot();
    controller = new AbortController();
    submit.disabled = true;
    submit.textContent = '조회 중';
    root.setAttribute('aria-busy', 'true');
    status.textContent = '회사명을 검색하고 있습니다.';
    try {
      const value = await client.search(text, controller.signal);
      if (token !== requestId || !root.open || !byId('view-input').classList.contains('active') || beforeInput !== inputSnapshot()) return;
      if (!value.companies.length) {
        status.textContent = /[가-힣]/.test(text)
          ? '검색 결과가 없습니다. 회사명을 바꿔 다시 조회해주세요.'
          : '한글 회사명으로 조회해주세요. 예: 삼성전자, 카카오';
        return;
      }
      status.textContent = '회사를 선택하면 설립일 기준 만세력이 열립니다.';
      for (const company of value.companies) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'building-place';
        button.dataset.corp = company.corpNumber;
        button.setAttribute('aria-pressed', 'false');
        const name = document.createElement('strong');
        name.textContent = company.name;
        const meta = document.createElement('small');
        meta.textContent = [
          company.address, company.market,
          company.foundedOn ? `설립일 ${company.foundedOn.replace(/-/g, '.')}` : '설립일 정보 없음',
        ].filter(Boolean).join(' · ');
        button.append(name, meta);
        button.addEventListener('click', () => choose(company));
        places.append(button);
      }
    } catch (error) {
      if (token !== requestId || error.name === 'AbortError') return;
      status.textContent = ({
        'empty-query': '조회할 회사명을 입력해주세요.',
        'invalid-query': '회사명을 두 글자 이상, 80자 이내로 입력해주세요. 주식회사만으로는 찾을 수 없습니다.',
        'rate-limited': '조회가 잠시 몰렸습니다. 1분 뒤 다시 시도해주세요.',
        timeout: '조회 응답이 늦어지고 있습니다. 잠시 후 다시 시도해주세요.',
        unconfigured: '회사 설립일 조회 서버가 아직 배포되지 않았습니다. 운영자가 중계 서버를 배포하면 사용할 수 있습니다.',
        'missing-key': '회사 설립일 조회 인증키가 서버에 없습니다. 운영자가 공공데이터포털 인증키를 등록하면 사용할 수 있습니다.',
        unauthorized: '공공데이터포털 인증키가 거절되었습니다. 인증키와 기업기본정보 활용신청을 확인해 주세요.',
      })[error.code] || '기업정보 서비스에 연결하지 못했습니다. 다시 조회하거나 확인한 날짜를 아래 입력칸에 직접 넣어주세요.';
    } finally {
      if (token === requestId) {
        submit.disabled = false;
        submit.textContent = '조회';
        root.removeAttribute('aria-busy');
        controller = null;
      }
    }
  }

  byId('companyLookupForm').addEventListener('submit', event => {
    event.preventDefault();
    const text = query.value.trim();
    if (!text) {
      status.textContent = '조회할 회사명을 입력해주세요.';
      return;
    }
    run(text);
  });

  query.addEventListener('input', () => {
    reset();
    status.textContent = '새 회사명을 조회해주세요.';
  });

  function cancelManualChange() {
    if (applying) return;
    if (!selected && !controller && !places.childElementCount) return;
    reset();
    status.textContent = '입력 내용이 바뀌었습니다. 회사 설립일이 필요하면 다시 조회해주세요.';
  }
  for (const id of ['inputName', 'inBirth', 'inTime']) byId(id).addEventListener('input', cancelManualChange);
  document.querySelectorAll('#segCal button, #segGender button').forEach(button => button.addEventListener('click', cancelManualChange));
  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    if (tab.dataset.tab !== 'input' && controller) cancelManualChange();
  }));
  root.addEventListener('toggle', () => { if (!root.open && controller) cancelManualChange(); });

  window.jansangCompanyLookup = {
    getInputRecord() {
      if (!selected?.foundedOn || byId('inBirth').value !== selected.foundedOn.replace(/-/g, '') ||
        byId('inTime').value !== '' || byId('inputName').value !== selected.name ||
        !document.querySelector('#segCal button[data-val="solar"]').classList.contains('active')) return null;
      return { ...selected };
    },
    restoreRecord(record, chart) {
      if (!record) return null;
      try {
        const normalized = normalizeCompanies({ status: 'found', companies: [record] }).companies[0];
        const date = [chart.year, String(chart.month).padStart(2, '0'), String(chart.day).padStart(2, '0')].join('-');
        return chart.unknown && normalized.foundedOn && date === normalized.foundedOn ? normalized : null;
      } catch (_) { return null; }
    },
  };

  byId('companyApplyBtn').addEventListener('click', openCompanyChart);
})();
