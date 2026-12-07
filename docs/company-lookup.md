# 회사명으로 설립일 만세력 열기

입력 화면의 **회사 설립일 조회**는 **건물 날짜 조회** 옆에 있다. 넓은 화면에서는 두 상자가 나란히 있고, 좁은 화면에서는 회사 상자가 건물 상자 아래에 붙는다.

회사명을 입력하면 후보가 나온다. 삼성전자처럼 이름이 겹치면 목록에서 고른다. 고른 회사의 설립일이 있으면 그 날짜로 원국이 열리고, 시각은 비워 둔다. 같은 상자 안의 **이 회사 만세력 보기**로 다시 열 수 있다.

설립일은 금융위원회 기업기본정보의 `enpEstbDt`다. 같은 법인이 여러 이력 행으로 오면 가장 최근 행의 설립일을 쓴다. 화면에 적힌 대로, 이 날짜는 공공 기업정보에 기록된 설립일이며 실제 창업일과 다를 수 있다. 설립일이 없는 회사는 원국을 열지 않고, 확인한 날짜를 입력칸에 직접 넣으면 된다.

원국의 년월일 간지는 기존 만세력 계산을 쓴다. 회사 전용 대운 규칙은 없다. 대운·풀이는 기존 사주 설정 기준이다.

## 왜 중계 서버인가

공공데이터포털 API는 브라우저의 CORS를 허용하지 않는다. 인증키를 GitHub Pages에 두면 페이지를 연 사람이 키를 가져갈 수 있다. 건물 조회와 같이 Cloudflare Worker `sineum-building`이 대신 호출한다.

- 페이지: `company-lookup.js` → `https://sineum-building.geukrak.workers.dev/manseCompanyLookup?q=삼성전자`
- 중계: `server/company-gateway.mjs` (같은 Worker, `server/building-gateway.mjs`가 이 경로만 넘긴다)
- 원 API: `getCorpOutline_V2` (금융위원회_기업기본정보, 법인명 부분 일치)

OpenDART 기업개황은 설립일(`est_dt`)이 있지만, 회사 목록 전체(`corpCode.xml`)를 받아 압축을 풀어야 이름을 찾을 수 있다. 정적 페이지와 Worker에는 기업기본정보의 이름 검색이 맞다.

## 운영자가 할 일

페이지를 배포해도, 아래 두 가지가 끝나기 전에는 조회가 되지 않는다. 키 파일은 저장소에 넣지 않는다.

1. [공공데이터포털 금융위원회_기업기본정보](https://www.data.go.kr/data/15043184/openapi.do)에서 활용신청을 하고, **일반 인증키 (Decoding)** 를 받는다. 인코딩 키를 받아도 Worker가 한 번만 붙이도록 되어 있다. 개발계정은 호출 한도가 있으니, 많이 쓰면 운영계정 한도를 신청한다. 검색 한 번이 1회이고, 첫 결과에 정식 명칭이 없을 때만 `(주)`와 `주식회사`로 최대 두 번 더 부른다.
2. 이 저장소를 받은 뒤 Worker를 배포하고 키를 넣는다.

```bash
cd server
npx wrangler secret put DATA_GO_KR_SERVICE_KEY
npx wrangler deploy
```

`secret put`에 키를 붙여 넣으면 Worker 비밀로만 저장된다. 로컬에서 확인하려면 `server/.dev.vars.example`을 `server/.dev.vars`로 복사해 같은 이름으로 키를 넣고 `npx wrangler dev`를 실행한다. `.dev.vars`는 git에 올라가지 않는다.

건물 조회 주소(`/manseBuildingLookup`)는 그대로다. 키 이름은 `DATA_GO_KR_SERVICE_KEY` 하나다.

## 검증

- `node --test tests/company-lookup.test.js`
- `node --test tests/company-gateway.test.js`
- `node --test tests/building-gateway.test.js`
