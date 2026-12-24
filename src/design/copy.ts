// 화면 문구와 이미지 문구는 모두 이 파일에 둔다. 화면 코드와 렌더러는 이 파일의 키만 부른다.
// screenCopy: 화면 문구, 한국어(ko)와 영어(en)가 같은 키를 가진다(PRD R27, AC7-3).
// imageCopies: 이미지 안 문구, 한국어(ko)와 영어(en)가 같은 키를 가진다. 내려받는 그림은 내려받기 창의 이미지 언어가 고르고(diff DF11),
// 화면에 보이는 노선도는 화면 언어가 고른다(diff DF13, controls.ts screenSvg). imageCopy는 영어 쪽이다.
// localeNames: 화면 언어 칸의 두 이름. 어느 화면 언어에서나 제 언어로 쓰므로 screenCopy 밖에 둔다(OPEN FB15).

import type { PresetId } from './presets';

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** English count with the noun: 1 file, 2 files. */
const plural = (n: number, noun: string) => `${num(n)} ${Math.round(n) === 1 ? noun : `${noun}s`}`;

/** A change with its sign: +12, -3, and 0 without a sign (COPY §4, `_writing.md` §7). The one maker of signed counts. */
export const signed = (n: number): string => {
  const r = Math.round(n);
  return r > 0 ? `+${num(r)}` : r < 0 ? `-${num(-r)}` : '0';
};

/** What stopped a growth series: the GitHub limit or the network (SYSTEM §1 GrowthSeries `stoppedBy`). */
type GrowthStopCode = 'rate-limit' | 'network';

/** Korean explanations of the English type names shown on the artwork, one 해요체 sentence each (COPY §3 카드 설명, OPEN YT-24). */
const ARCHETYPE_KO: Record<string, string> = {
  'Hub City': '노선들이 허브 하나에 몰린 구조예요',
  'Linear Town': '한 줄로 길게 이어진 구조예요',
  'Loop Network': '되돌아오는 순환 노선이 많은 구조예요',
  'Grid City': '연결이 고르게 퍼진 구조예요',
  'Modular Metropolis': '단단히 묶인 부분 여러 개로 나뉘어 있어요',
  'Branching City': '분기 지점마다 갈라지는 계층 구조예요',
};
/** One sentence per city layout and scale value (PRD R15, OPEN D5). No counts: the card reads like a personality test (R13). */
const URBAN_KO: Record<string, string> = {
  'Single City': '모든 길이 도심으로 모이는 도시예요',
  'Metropolitan Area': '큰 도심 하나를 둘러싸고 주변 동네가 모여 살고 있어요',
  'Intercity Network': '여러 도시가 광역 철도로 오가며 함께 성장해요',
  Archipelago: '저마다 따로 사는 도시들이 섬처럼 퍼져 있어요',
};
const SCALE_KO: Record<string, string> = {
  Village: '골목 몇 개만 돌아보면 될 정도의 작은 마을이에요',
  Town: '하루면 구석구석 둘러볼 수 있는 아담한 소도시예요',
  City: '지도가 없으면 길을 헤맬지도 모르는 제법 큰 도시예요',
  Metropolis: '토박이도 못 가 본 곳이 많은 거대한 도시예요',
};

/** Capitalized like the city layout and scale sentences below, which share the card (S29). */
const ARCHETYPE_EN: Record<string, string> = {
  'Hub City': 'Lines gather at one hub',
  'Linear Town': 'One long chain',
  'Loop Network': 'Many lines loop back around',
  'Grid City': 'Connections spread evenly',
  'Modular Metropolis': 'Split into several close-knit groups',
  'Branching City': 'A hierarchy that splits at every junction',
};
/** The English of the same sentences, also used on the poster (PRD R30, OPEN D5). */
const URBAN_EN: Record<string, string> = {
  'Single City': 'Every road leads downtown',
  'Metropolitan Area': 'Neighborhoods cluster around one big downtown',
  'Intercity Network': 'Several cities grow together, linked by intercity rail',
  Archipelago: 'Cities that keep to themselves, scattered like islands',
};
const SCALE_EN: Record<string, string> = {
  Village: 'A small village you can see in just a few alleys',
  Town: 'A cozy town you can explore in a day',
  City: 'A sizable city where you might get lost without a map',
  Metropolis: 'A vast metropolis with corners even locals have never seen',
};

// S21: closeness words, comparison cities and their source (PRD R14, R16, R18, R19; OPEN D5, YT-16, YT-18).

/** How close the nearest type is (PRD R14). M4 picks one from the similarity (OPEN YT-16: under 50, 50 to 74, 75 and up). */
export type Closeness = 'somewhat' | 'fairly' | 'very';
/** Where the repository sits against the comparison cities (SYSTEM §1 ComplexityResult `relation`). */
export type MetroRelation = 'simpler' | 'like' | 'more';
/** The 15 comparison cities of Gallotti et al. (2016) Table S1. M4 `src/identity/cities.ts` keys its rows by these ids (OPEN YT-18). */
export const CITY_IDS = [
  'new-york', 'paris', 'seoul', 'tokyo', 'london', 'berlin', 'madrid', 'shanghai',
  'chicago', 'barcelona', 'moscow', 'mexico-city', 'beijing', 'osaka', 'hong-kong',
] as const;
export type CityId = (typeof CITY_IDS)[number];
const closenessKo: Record<Closeness, string> = { somewhat: '조금', fairly: '꽤', very: '상당히' };
const closenessEn: Record<Closeness, string> = { somewhat: 'Somewhat', fairly: 'Fairly', very: 'Very' };

// Diff DF25, DF28, DF39: the screen card, the first screen's example cards and the poster Type cell write the same type
// lines. Classified: the type's structure sentence alone (DF28 dropped the closeness line, which repeated the value).
// Unclassified: one closeness line with the nearest type's shape and no type name, since the value already names the
// type (DF39 dropped the unique-shape line of DF7, which read against that value).

/** Each type's shape as a modifier before 「모양」, cut from the `ARCHETYPE_KO` sentences (Sirius 2026-12-23, DF25, DF39). */
const ARCHETYPE_SHAPE_KO: Record<string, string> = {
  'Hub City': '노선들이 허브 하나에 몰린',
  'Linear Town': '한 줄로 길게 이어진',
  'Loop Network': '되돌아오는 순환 노선이 많은',
  'Grid City': '연결이 고르게 퍼진',
  'Modular Metropolis': '단단히 묶인 부분 여러 개로 나뉜',
  'Branching City': '분기 지점마다 갈라지는',
};
/**
 * The same shapes in English, a where-clause after 「a shape」, worded after `ARCHETYPE_EN` (DF25, DF39). Modular
 * Metropolis says form, so the poster Type cell takes a line less at the 25 note size.
 */
const ARCHETYPE_SHAPE_EN: Record<string, string> = {
  'Hub City': 'lines gather at one hub',
  'Linear Town': 'stations run in one long chain',
  'Loop Network': 'many lines loop back around',
  'Grid City': 'connections spread evenly',
  'Modular Metropolis': 'stations form several close-knit groups',
  'Branching City': 'lines split at every junction',
};
/** The type's structure sentence, or the mixed form when a second type shows (S29, OPEN YT-24). */
const typeGlossKo = (primary: string, secondary: string | null) => (secondary ? `${primary}에 ${secondary} 성격이 섞인 구조예요` : (ARCHETYPE_KO[primary] ?? ''));
const typeGlossEn = (primary: string, secondary: string | null) => (secondary ? `${primary} with traits of ${secondary}` : (ARCHETYPE_EN[primary] ?? ''));
/** The nearest type and how close it is, no number (PRD R14, ia.json SC2.7): `closeToShape*` for a type with no shape. */
const closeToKo = (type: string, closeness: Closeness) => `${type}에 ${closenessKo[closeness]} 가까워요`;
const closeToEn = (type: string, closeness: Closeness) => `${closenessEn[closeness]} close to ${type}`;
/** DF39 over DF25: the closeness line with the nearest type's shape and without its name: 「연결이 고르게 퍼진 모양에 조금 가까워요」. */
const closeToShapeKo = (type: string, closeness: Closeness) => (ARCHETYPE_SHAPE_KO[type] ? `${ARCHETYPE_SHAPE_KO[type]} 모양에 ${closenessKo[closeness]} 가까워요` : closeToKo(type, closeness));
const closeToShapeEn = (type: string, closeness: Closeness) => (ARCHETYPE_SHAPE_EN[type] ? `${closenessEn[closeness]} close to a shape where ${ARCHETYPE_SHAPE_EN[type]}` : closeToEn(type, closeness));
/** English names read after "the": As complex as the Osaka Metro (PRD AC7-1, ia.json SC5.2). */
const metroEn: Record<CityId, string> = {
  'new-york': 'New York City Subway',
  paris: 'Paris Métro',
  seoul: 'Seoul Metro',
  tokyo: 'Tokyo Subway',
  london: 'London Underground',
  berlin: 'Berlin U-Bahn',
  madrid: 'Madrid Metro',
  shanghai: 'Shanghai Metro',
  chicago: 'Chicago "L"',
  barcelona: 'Barcelona Metro',
  moscow: 'Moscow Metro',
  'mexico-city': 'Mexico City Metro',
  beijing: 'Beijing Subway',
  osaka: 'Osaka Metro',
  'hong-kong': 'Hong Kong MTR',
};
/** The data source, its license and its year (RISKS K3 recommendation 2, decision ledger RC7: non-commercial with a source line). */
const CITY_SOURCE = 'Gallotti, Porter & Barthelemy (2016), Science Advances 2:e1500445, Table S1, CC BY-NC 4.0';
/** DF4: the city names under the drawings of the screen card's complexity row. */
const cityNamesKo: Record<CityId, string> = {
  'new-york': '뉴욕',
  paris: '파리',
  seoul: '서울',
  tokyo: '도쿄',
  london: '런던',
  berlin: '베를린',
  madrid: '마드리드',
  shanghai: '상하이',
  chicago: '시카고',
  barcelona: '바르셀로나',
  moscow: '모스크바',
  'mexico-city': '멕시코시티',
  beijing: '베이징',
  osaka: '오사카',
  'hong-kong': '홍콩',
};
const cityNamesEn: Record<CityId, string> = {
  'new-york': 'New York',
  paris: 'Paris',
  seoul: 'Seoul',
  tokyo: 'Tokyo',
  london: 'London',
  berlin: 'Berlin',
  madrid: 'Madrid',
  shanghai: 'Shanghai',
  chicago: 'Chicago',
  barcelona: 'Barcelona',
  moscow: 'Moscow',
  'mexico-city': 'Mexico City',
  beijing: 'Beijing',
  osaka: 'Osaka',
  'hong-kong': 'Hong Kong',
};
/**
 * Each city's metro by its screen name. Korean names the city alone (diff DF38: 「오사카」, not 「오사카 지하철」), so it
 * is the city name under the drawings; English keeps the metro's proper name (`metroEn`).
 */
const metroKo: Record<CityId, string> = cityNamesKo;
/**
 * DF40: the complexity value of the screen's score card and the poster Complexity cell (diff DF22), the G as a whole
 * number and the stations and lines of the network G counted (`ComplexityResult.parts` S and L), counts as COPY §4.
 */
const scoreKo = (g: number, stations: number, lines: number) => `${num(g)}: 역 ${num(stations)}개, 노선 ${num(lines)}개`;
const scoreEn = (g: number, stations: number, lines: number) => `${num(g)}: ${plural(stations, 'station')}, ${plural(lines, 'line')}`;
/** DF4: the mark under this repository's map in the complexity row; its spoken name is `identity.here`. */
const HERE_MARK = '▲';

// S25 (v3): SC1 first-screen guide and form, SC6 token guide (PRD R1, R2, R3; ia.json SC1, SC6; OPEN D8, YT-23).

/** Placeholder of the repository field in both languages (PRD R1, ia.json SC1.4). */
const REPO_PLACEHOLDER = 'https://github.com/user/metrository';
/** Placeholder of the token field in both languages (ia.json SC1.6). */
const TOKEN_PLACEHOLDER = 'github_pat_*******';
/** The six languages the analysis reads (PRD AC1-1), listed on the line under the repository field. */
const SUPPORTED = 'TypeScript, JavaScript, Kotlin, Java, Python, Rust';
/** GitHub's page that makes a new fine-grained token (OPEN D8, checked 2026-12-23). */
const TOKEN_CREATE_URL = 'https://github.com/settings/personal-access-tokens/new';
/** GitHub Docs on personal access tokens, by screen language (OPEN D8, checked 2026-12-23). */
const TOKEN_DOCS_KO = 'https://docs.github.com/ko/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens';
const TOKEN_DOCS_EN = 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token';

/** Map-only aspects of the download dialog (S17), the names of the map controls' 비율 segment (IA SC2.13). */
type AspectKey = 'auto' | 'landscape' | 'square';
const aspectNamesKo: Record<AspectKey, string> = { auto: '자동', landscape: '가로', square: '정사각' };
const aspectNamesEn: Record<AspectKey, string> = { auto: 'Auto', landscape: 'Landscape', square: 'Square' };

// S31 (v3): the 호출 한도 패널 on SC1 and SC4 (PRD R26, AC6-1; ia.json SC1 오류, SC4 오류; Figma 152:855).

/** GitHub's primary REST limits per hour: without a token per IP address, with a token per account (PRD R26, RISKS K6). */
const LIMIT_ANONYMOUS = 60;
const LIMIT_TOKEN = 5000;
const pad2 = (n: number) => String(n).padStart(2, '0');
/** Local time of an epoch-ms instant as 「오후 3:42」 (ia.json SC1 오류, CASES H-1e). */
const clockKo = (ms: number): string => {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${pad2(d.getMinutes())}`;
};
/** The same instant as 「3:42 PM」. */
const clockEn = (ms: number): string => {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad2(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Diff DF33: the version label right of the brand, major.minor of package.json: 「(v1.0)」, the same in both languages. */
const versionLabel = (version: string) => `(v${version.split('.').slice(0, 2).join('.')})`;

const presetNamesKo: Record<PresetId, string> = { simple: '간단히', normal: '보통', detailed: '자세히' };
const presetNamesEn: Record<PresetId, string> = { simple: 'Simple', normal: 'Standard', detailed: 'Detailed' };

const ko = {
  brand: 'Metrository',
  headline: '내 저장소는 어떤 모습일까요?',
  /** SC1.3: three paragraphs (ia.json SC1, PRD R1). */
  intro: [
    '모든 저장소에는 저마다의 세계가 있어요.',
    '도시가 역과 노선으로 이어져 하나의 교통망을 이루듯, 수많은 코드와 모듈들도 서로 연결되어 하나의 프로젝트를 이뤄요.',
    'Metrository는 당신의 프로젝트를 세상에 단 하나뿐인 지하철 노선도로 표현해요.',
  ] as string[],
  close: '닫기',

  top: {
    locale: '화면 언어',
    /** S27: the top bar button that opens the load panel over SC2 (PRD R9, ia.json SC2.1). */
    load: '다른 저장소 불러오기',
    version: versionLabel,
  },

  form: {
    repoLabel: 'GitHub 저장소',
    repoHelp: 'owner/repo 형식이나 GitHub 저장소 주소를 입력해 보세요.',
    repoPlaceholder: REPO_PLACEHOLDER,
    /** SC1.5: the supported-language line under the repository field. */
    supported: `지원 언어: ${SUPPORTED}`,
    generate: '노선도 만들기',
    generating: '노선도 만드는 중',
    /** DF32: the field names the token GitHub issues, with PAT as its gloss (COPY §2). */
    tokenLabel: 'GitHub 토큰 (PAT)',
    tokenPlaceholder: TOKEN_PLACEHOLDER,
    /** SC1.7 and the token error alert: opens SC6 (PRD R3). */
    guideLink: '토큰은 어떻게 발급받나요?',
    /** DF32: what a token opens and, for a public repository, the hourly limit it raises (the S31 limits, so the numbers follow them). */
    tokenHelp: `비공개 저장소는 Contents 읽기 권한이 있는 fine-grained 토큰이 있어야 열려요. 공개 저장소도 토큰을 넣으면 호출 한도가 시간당 ${num(LIMIT_ANONYMOUS)}회에서 ${num(LIMIT_TOKEN)}회로 늘어나요. 토큰은 이 탭에서만 쓰고, 절대 수집하지 않아요.`,
  },

  /** The four steps listed on the first screen while a map is being built. */
  steps: {
    repo: '저장소 정보',
    tree: '파일 목록',
    files: '소스 파일',
    draw: '노선도 그리기',
  },

  status: {
    repo: '저장소 정보를 받는 중',
    tree: '파일 목록을 받는 중',
    files: (done: number, total: number) => `소스 파일을 받는 중 (${num(done)}/${num(total)})`,
    drawing: '노선도를 그리는 중',
    done: (stations: number, lines: number) => `역 ${num(stations)}개, 노선 ${num(lines)}개로 그렸어요.`,
    capped: (n: number) => `파일이 많아 ${num(n)}개는 받지 않고 그렸어요.`,
  },

  errors: {
    'bad-input': '저장소 주소를 읽지 못했어요. owner/repo 형식으로 넣어 주세요.',
    'not-found-or-private': '저장소를 찾지 못했어요. 주소를 확인하거나, 비공개 저장소면 토큰 칸에 토큰을 넣어 주세요.',
    'bad-token': '토큰으로 저장소를 열지 못했어요. 토큰이 맞는지, 만료되지 않았는지 확인해 주세요. 조직 저장소는 조직이 fine-grained 토큰을 허용해야 열려요.',
    empty: '빈 저장소예요. 커밋이 있는 저장소 주소를 넣어 주세요.',
    'no-source': 'TypeScript, JavaScript, Kotlin, Java, Python, Rust 파일이 없어요. 다른 저장소 주소를 넣어 주세요.',
    network: 'GitHub에서 파일을 받지 못했어요. 네트워크 연결을 확인하고 다시 시도해 주세요.',
    'all-excluded': '파일 트리에서 모든 파일을 제외해 노선도에 넣을 역이 없어요. 제외를 몇 개 풀어 주세요.',
    unknown: '노선도를 그리지 못했어요. 설정을 바꿔 다시 시도해 주세요.',
  },

  /** SC2: the right panel (노선도 설정) and the compression notice above the map (S15). */
  controls: {
    title: '노선도 설정',
    lines: '표시할 노선 수',
    stations: '표시할 역 수',
    theme: '테마',
    /** DF41: the names of the sun and moon buttons, their tooltip and accessible name; the ids stay `paper` and `night`. */
    themes: { paper: '낮 테마', night: '밤 테마' },
    aspect: '비율',
    /** ia.json SC2 wording: no counts, though the caller still passes them. */
    compressed: (_ncs: number, _linesFrom: number, _linesTo: number, _stationsFrom: number, _stationsTo: number) =>
      '복잡도가 높아 일부 노선과 역이 생략되었어요. 표시할 노선 수와 역 수는 노선도 설정 패널에서 조정할 수 있어요.',
    need: (need: number) => `포함한 파일과 폴더를 담으려면 역이 ${num(need)}개 필요해요. 표시할 역 수를 ${num(need)}개 이상으로 두거나 포함을 빼 주세요.`,
  },

  /** SC3: 고급 설정, the expanded part of the right panel (S15). */
  advanced: {
    title: '고급 설정',
    scope: '분석 범위',
    tests: '테스트 파일 포함',
    testsHelp: '*.test.ts, tests 폴더 같은 테스트 파일도 분석해요.',
    defaults: '기본 제외',
    defaultsHelp: '설정 파일과 examples, benchmarks 같은 보조 폴더를 빼요.',
    analyzed: (files: number) => `분석한 파일 ${num(files)}개`,
    fetching: (done: number, total: number) => `새로 분석할 파일을 받는 중 (${num(done)}/${num(total)})`,
    tree: '파일 트리',
    search: '파일이나 폴더 이름으로 찾기',
    /** Analysed files that did not become a station of the map on screen (PRD R22, COPY §2 `excludedFiles`). */
    excluded: (n: number) => `현재 노선도에서 제외된 파일: ${num(n)}개`,
    name: '이름',
    include: '포함',
    exclude: '제외',
    includePath: (path: string) => `${path} 포함`,
    excludePath: (path: string) => `${path} 제외`,
    stations: (n: number) => `역 ${num(n)}`,
    noMatch: (query: string) => `'${query}'에 맞는 파일이나 폴더가 없어요. 이름을 줄여 다시 찾아 보세요.`,
    refused: (path: string, extra: number, remaining: number) =>
      `${path} 포함에는 역이 ${num(extra)}개 더 필요해 더 포함할 수 있는 역 ${num(remaining)}개를 넘어요. 표시할 역 수를 늘리거나 다른 포함을 빼 주세요.`,
    /** A scope toggle that fetched no new file goes back (PRD R21, ia.json SC3 오류). 기본 제외 was turned off, so it asks to turn it off again. */
    scopeUnfetched: (toggle: 'tests' | 'defaults'): string =>
      toggle === 'tests'
        ? '새 파일을 하나도 받지 못해 테스트 파일 포함을 되돌렸어요. 네트워크 연결을 확인하고 다시 켜 주세요.'
        : '새 파일을 하나도 받지 못해 기본 제외를 되돌렸어요. 네트워크 연결을 확인하고 다시 꺼 주세요.',
  },

  preset: {
    label: '프리셋',
    names: presetNamesKo,
  },

  /** SC2: the map card and the notices above it. */
  map: {
    label: (repo: string) => `${repo} 노선도`,
    notFound: (repo: string) => `${repo} 저장소를 찾지 못했어요. 주소를 확인하거나, 비공개 저장소면 토큰 칸에 토큰을 넣어 주세요.`,
    keptPrevious: '아래는 이전 노선도예요.',
    /** Chosen files whose body could not be fetched, left out of the map (PRD R21, ia.json SC3.2). */
    unfetched: (n: number) => `파일 ${num(n)}개를 받지 못해 빼고 그렸어요.`,
    download: '내려받기',
    /** S27: title of the legend tooltip, every folder a line holds (PRD R10, Figma 범례 툴팁 참고 189:475). */
    folders: (line: string, n: number) => `${line} 노선에 묶인 폴더 ${num(n)}개`,
    /** DF2: the zoom buttons over the map. The group's name, the names of + and −, and the text of 맞춤. */
    zoom: '노선도 확대와 축소',
    zoomIn: '확대',
    zoomOut: '축소',
    fit: '맞춤',
  },

  /** SC2: the Identity card. Type, city and scale names stay in English with a Korean gloss (COPY §6). */
  identity: {
    title: '아이덴티티 카드',
    type: '유형',
    urban: '도시 구성',
    scale: '규모',
    complexity: '복잡도',
    /** A classified type item's only line (DF25, DF28: the poster's `typeLine` is the same sentence). */
    typeGloss: typeGlossKo,
    urbanGloss: (urban: string) => URBAN_KO[urban] ?? '',
    scaleGloss: (scale: string) => SCALE_KO[scale] ?? '',
    /** S21 (v3): closeness words, the comparison sentence, the metro names and the data source (PRD R14, R16, R18, R19). */
    closeness: closenessKo,
    /** DF39: an Unclassified type item's only line, the closeness with the nearest type's shape, no name, no number (PRD R14). */
    closeToShape: closeToShapeKo,
    metros: metroKo,
    /** Complexity cell heading: this repository against the nearest comparison city (PRD R16, R19, ledger diff DF4). */
    compare: (city: CityId, relation: MetroRelation) =>
      relation === 'like' ? `이 저장소는 "${metroKo[city]}"만큼 복잡해요` : `이 저장소는 ${metroKo[city]}보다 ${relation === 'simpler' ? '단순해요' : '복잡해요'}`,
    /**
     * DF40 over DF22: the value of the 복잡도 score card, the repository's G as a whole number and the stations and lines
     * of the network G counted (`ComplexityResult.parts` S and L): 「22: 역 80개, 노선 12개」.
     */
    score: scoreKo,
    /** DF22: the score card's sign line, the poster Complexity cell's sign and the nearest metro (diff DF5, DF38): 「= 베이징」. */
    sign: (city: CityId, sign: ComplexitySign) => `${sign} ${metroKo[city]}`,
    /** City names under the four drawings of the complexity row (DF4). */
    cities: cityNamesKo,
    /** The mark under this repository's map in the row, and what a screen reader says for it (DF4). */
    hereMark: HERE_MARK,
    here: '이 저장소',
    /** Source of the comparison table, with its license and data year (PRD R18, RISKS K3, decision ledger RC7, DF4). */
    metroSource: `비교 자료: ${CITY_SOURCE}. 논문이 밝힌 자료 시점은 2009년이라 지금 노선망과 다를 수 있어요.`,
  },

  /** SC4: the growth view, its snapshot slider and the commit picker (S16, S30, ia.json SC4). `open` is the SC2.5 button. */
  growth: {
    open: '성장 보기',
    title: '성장 보기',
    back: '노선도로 돌아가기',
    slider: '시점',
    position: (index: number, total: number) => `시점 ${num(total)}개 중 ${num(index)}번째`,
    prev: '이전 시점',
    next: '다음 시점',
    /** Change from the snapshot before, signed (COPY §4). */
    change: (files: number, stations: number) => `파일 ${signed(files)}, 역 ${signed(stations)}`,
    /** The first snapshot has nothing before it: its own counts. */
    counts: (files: number, stations: number) => `파일 ${num(files)}개, 역 ${num(stations)}개`,
    map: (label: string) => `${label} 시점 노선도`,
    /** Caption under the slider (ia.json SC4.6). */
    auto: '시점마다 자동 압축으로 역 수를 정해요.',
    skipped: (labels: string[]) => `분석할 소스 파일이 없는 시점 ${num(labels.length)}개(${labels.join(', ')})는 건너뛰었어요.`,
    building: (done: number, total: number) => `시점 노선도를 만드는 중 (${num(done)}/${num(total)})`,
    /** What a limit or network stop left (ia.json SC4 오류 「그린 수」): picked commits and snapshots made. */
    stopped: (code: GrowthStopCode, picked: number, made: number) => {
      const cause = code === 'network' ? 'GitHub에서 파일을 받지 못해' : '호출 한도에 막혀';
      return made === 0 ? `${cause} 시점 노선도를 만들지 못했어요.` : `${cause} 고른 커밋 ${num(picked)}개 가운데 ${num(made)}개까지만 만들었어요.`;
    },
    retry: '다시 시도',
    /** The card before any series (ia.json SC4 빈 상태). */
    emptyPick: '커밋 목록에서 시점으로 삼을 커밋을 2개 이상 골라 주세요.',
    /** A finished series with nothing to draw at any picked commit. */
    emptyDrawable: (drawable: number) =>
      `이 저장소는 그릴 소스 파일이 있는 시점이 ${drawable === 0 ? '없어요' : '하나뿐이에요'}. 노선도로 돌아가면 지금 구조를 볼 수 있어요.`,
    /** The commit picker panel (ia.json SC4.7 to SC4.12, Figma 189:589). */
    pickerTitle: '커밋 고르기',
    pickerHelp: '성장 시점으로 삼을 커밋을 2개부터 12개까지 골라요.',
    picked: (n: number) => `고른 커밋 ${num(n)}개`,
    /** Second line of a commit row: author name and commit date, never an e-mail address (PRD R24). */
    commitMeta: (author: string, day: string) => (author ? `${author}, ${day}` : day),
    listLoading: '커밋 목록을 받는 중',
    more: '더 보기',
    build: '시점 노선도 만들기',
    buildBusy: '만드는 중',
  },

  /** SC5: the download dialog. */
  dialog: {
    title: '내려받기',
    preview: '미리보기',
    poster: '포스터로 꾸미기',
    posterHelp: '저장소 이름, 마지막 커밋 날짜, 아이덴티티 카드, 공유 링크 QR을 노선도와 한 장에 넣어요.',
    posterSize: '세로 포스터, PNG 2400×3600',
    /** The image language choice (diff DF11); its two options are `localeNames`. */
    imageLanguage: '이미지 언어',
    shareLabel: '공유 링크',
    shareHelp: '링크를 연 사람의 브라우저에서 노선도를 다시 만들어요.',
  },

  export: {
    svg: 'SVG 내려받기',
    png: 'PNG 내려받기',
    pngBusy: 'PNG 만드는 중',
    pngFailed: (width: number, height: number) =>
      `PNG를 만들지 못했어요. 브라우저가 ${width}×${height} 크기의 이미지를 처리하지 못했어요. SVG로 내려받거나 다시 시도해 주세요.`,
  },

  /** SC5 (S17): map-only size line, share link copy, and the private-repository case (Figma 105:6579, 105:6296). */
  download: {
    posterHelpPrivate: '저장소 이름, 마지막 커밋 날짜, 아이덴티티 카드를 노선도와 한 장에 넣어요.',
    aspects: aspectNamesKo,
    mapSize: (aspect: AspectKey, width: number, height: number) => `${aspectNamesKo[aspect]} 비율, PNG ${width}×${height}`,
    copyLink: '링크 복사',
    copied: '링크를 복사했어요.',
    copyFailed: '링크를 복사하지 못했어요. 링크 칸의 주소를 직접 복사해 주세요.',
    privateReason: '비공개 저장소라 공유 링크와 공유 버튼을 두지 않고, 포스터에도 QR을 넣지 않아요. 링크를 받은 사람은 이 저장소를 열 수 없어요.',
    /** S32: share buttons (ia.json SC5.8) and the text the X post and the device share sheet carry (OPEN D6). */
    shareX: 'X에 공유',
    shareFacebook: 'Facebook에 공유',
    shareDevice: '다른 앱으로 공유',
    shareText: (repo: string) => `${repo}의 지하철 노선도예요.`,
  },

  /** SC1.7: the example maps that change every six seconds (PRD R6). Each picture is labelled with `map.label`. */
  example: {
    title: '예시 노선도',
  },

  /** SC6 token guide overlay (ia.json SC6, PRD R3). GitHub menu names stay in English (AC1-2). */
  tokenGuide: {
    title: '토큰 발급 안내',
    intro: '비공개 저장소를 열려면 GitHub의 fine-grained personal access token(PAT)이 필요해요.',
    steps: [
      '1. GitHub 오른쪽 위 프로필을 눌러 Settings로 가요.',
      '2. 왼쪽 메뉴 맨 아래 Developer settings에서 Personal access tokens > Fine-grained tokens를 눌러요.',
      '3. Generate new token 버튼을 눌러요.',
      '4. Token name과 Description은 자유롭게 적고, 만료 기간(Expiration)은 되도록 짧게 정해요.',
      '5. Repository access에서 Only select repositories를 고르고 열 저장소를 골라요. 모든 저장소를 열려면 All repositories를 골라요.',
      '6. Permissions에서 Add permissions 버튼을 누르고 Contents를 Read-only로 정해요.',
      '7. Generate token을 누른 뒤 토큰을 복사해 토큰 칸에 붙여 넣어요. 이 토큰은 GitHub에서 다시 볼 수 없어요.',
    ] as string[],
    notes: [
      '조직 저장소는 조직이 fine-grained 토큰을 허용해야 열려요.',
      '다 쓴 토큰은 GitHub에서 지워 주세요.',
      '토큰은 이 탭에만 있고 api.github.com으로만 가요. 절대 수집하지 않아요.',
    ] as string[],
    create: 'GitHub에서 토큰 만들기',
    createUrl: TOKEN_CREATE_URL,
    docs: 'GitHub 공식 문서',
    docsUrl: TOKEN_DOCS_KO,
  },

  /** S31: the 호출 한도 패널 under SC1 노선도 만들기 and in the SC4 notice slot (PRD R26, Figma 152:855). */
  rateLimit: {
    alert: '현재 환경에서의 호출 한도를 모두 소모했어요.',
    title: 'GitHub 호출 한도',
    anonymous: `토큰 없이 부르면 IP 주소마다 시간당 ${num(LIMIT_ANONYMOUS)}회예요. 같은 IP를 쓰는 사람끼리 나눠 써요.`,
    token: `토큰을 넣으면 그 계정마다 시간당 ${num(LIMIT_TOKEN)}회로 늘어나요.`,
    /** When the limit refills, local time; GitHub gives no time for a secondary limit (SYSTEM §4-9 v3, RISKS K6). */
    refill: (at: number | null): string =>
      at === null ? '한도가 다시 차는 시각은 GitHub가 알려 주지 않았어요. 적어도 1분 기다린 뒤 다시 시도해 주세요.' : `한도는 ${clockKo(at)}에 다시 차요.`,
    addToken: '토큰 넣기',
    /** The token field the panel opens on SC4 (Figma 180:4388, 토큰 넣기 참고 189:650). */
    tokenLabel: '토큰',
    tokenHelp: '토큰은 이 탭에서만 사용하고, 절대 수집하지 않아요.',
  },
};

export type ScreenCopy = typeof ko;

const en: ScreenCopy = {
  brand: 'Metrository',
  headline: 'What does my repository look like?',
  intro: [
    'Every repository has its own world.',
    'Just as stations and lines join a city into one transit network, countless pieces of code and modules connect into one project.',
    'Metrository draws your project as a subway map unlike any other in the world.',
  ],
  close: 'Close',

  top: {
    locale: 'Screen language',
    load: 'Load another repository',
    version: versionLabel,
  },

  form: {
    repoLabel: 'GitHub repository',
    repoHelp: 'Enter owner/repo or a GitHub repository address.',
    repoPlaceholder: REPO_PLACEHOLDER,
    supported: `Supported languages: ${SUPPORTED}`,
    generate: 'Build map',
    generating: 'Building map',
    tokenLabel: 'GitHub token (PAT)',
    tokenPlaceholder: TOKEN_PLACEHOLDER,
    guideLink: 'How do I get a token?',
    tokenHelp: `A private repository needs a fine-grained token with Contents read access. For a public repository, a token raises the rate limit from ${num(LIMIT_ANONYMOUS)} to ${num(LIMIT_TOKEN)} calls an hour. The token is used only in this tab and is never collected.`,
  },

  steps: {
    repo: 'Repository info',
    tree: 'File list',
    files: 'Source files',
    draw: 'Drawing the map',
  },

  status: {
    repo: 'Fetching repository info',
    tree: 'Fetching file list',
    files: (done, total) => `Fetching source files (${num(done)}/${num(total)})`,
    drawing: 'Drawing the map',
    done: (stations, lines) => `Drew the map with ${plural(stations, 'station')} and ${plural(lines, 'line')}.`,
    capped: (n) => `The map leaves out ${plural(n, 'file')} because the repository has too many files.`,
  },

  errors: {
    'bad-input': 'Could not read the repository address. Enter it as owner/repo.',
    'not-found-or-private': 'Repository not found. Check the address, or add a token in the token field if the repository is private.',
    'bad-token': 'The token could not open the repository. Check that the token is correct and has not expired. An organization repository opens only if the organization allows fine-grained tokens.',
    empty: 'The repository is empty. Enter the address of a repository with commits.',
    'no-source': 'No TypeScript, JavaScript, Kotlin, Java, Python, or Rust files were found. Enter a different repository address.',
    network: 'Could not fetch files from GitHub. Check your network connection and try again.',
    'all-excluded': 'Every file is excluded in the file tree, so the map has no station. Clear some excludes.',
    unknown: 'Could not draw the map. Change the settings and try again.',
  },

  controls: {
    title: 'Map settings',
    lines: 'Lines to show',
    stations: 'Stations to show',
    theme: 'Theme',
    themes: { paper: 'Day theme', night: 'Night theme' },
    aspect: 'Aspect',
    compressed: (_ncs, _linesFrom, _linesTo, _stationsFrom, _stationsTo) => 'The map is complex, so some lines and stations are left out. You can adjust Lines to show and Stations to show in the map settings panel.',
    need: (need) => `Your included files and folders need ${plural(need, 'station')}. Keep Stations to show at ${num(need)} or more, or remove an include.`,
  },

  advanced: {
    title: 'Advanced settings',
    scope: 'Analysis scope',
    tests: 'Include test files',
    testsHelp: 'Also analyzes test files such as *.test.ts and the tests folder.',
    defaults: 'Default exclusions',
    defaultsHelp: 'Leaves out config files and side folders such as examples and benchmarks.',
    analyzed: (files) => `Analyzed ${plural(files, 'file')}`,
    fetching: (done, total) => `Fetching new files to analyze (${num(done)}/${num(total)})`,
    tree: 'File tree',
    search: 'Find by file or folder name',
    excluded: (n) => `Files left off the current map: ${num(n)}`,
    name: 'Name',
    include: 'Include',
    exclude: 'Exclude',
    includePath: (path) => `Include ${path}`,
    excludePath: (path) => `Exclude ${path}`,
    stations: (n) => plural(n, 'station'),
    noMatch: (query) => `No file or folder matches ${query}. Try a shorter name.`,
    refused: (path, extra, remaining) =>
      `Including ${path} needs ${plural(extra, 'more station')}, more than the ${num(remaining)} you can still include. Raise Stations to show or remove another include.`,
    scopeUnfetched: (toggle) =>
      toggle === 'tests'
        ? 'No new file could be fetched, so Include test files was turned back off. Check your network connection and turn it on again.'
        : 'No new file could be fetched, so Default exclusions was turned back on. Check your network connection and turn it off again.',
  },

  preset: {
    label: 'Preset',
    names: presetNamesEn,
  },

  map: {
    label: (repo) => `Map of ${repo}`,
    notFound: (repo) => `Repository ${repo} not found. Check the address, or add a token in the token field if the repository is private.`,
    keptPrevious: 'The map below is the previous one.',
    unfetched: (n) => `Could not fetch ${plural(n, 'file')}, so the map was drawn without them.`,
    download: 'Download',
    folders: (line, n) => `Folders on the ${line} line: ${num(n)}`,
    zoom: 'Map zoom',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit',
  },

  identity: {
    title: 'Identity card',
    type: 'Type',
    urban: 'City',
    scale: 'Scale',
    complexity: 'Complexity',
    typeGloss: typeGlossEn,
    urbanGloss: (urban) => URBAN_EN[urban] ?? '',
    scaleGloss: (scale) => SCALE_EN[scale] ?? '',
    closeness: closenessEn,
    closeToShape: closeToShapeEn,
    metros: metroEn,
    compare: (city, relation) =>
      `This repository is ${relation === 'like' ? 'as complex as' : relation === 'simpler' ? 'simpler than' : 'more complex than'} the ${metroEn[city]}`,
    score: scoreEn,
    sign: (city, sign) => `${sign} ${metroEn[city]}`,
    cities: cityNamesEn,
    hereMark: HERE_MARK,
    here: 'This repository',
    metroSource: `Comparison data: ${CITY_SOURCE}. The paper dates the data to 2009, so today's networks may differ.`,
  },

  growth: {
    open: 'View growth',
    title: 'Growth view',
    back: 'Back to map',
    slider: 'Snapshot',
    position: (index, total) => `Snapshot ${num(index)} of ${num(total)}`,
    prev: 'Previous snapshot',
    next: 'Next snapshot',
    change: (files, stations) => `Files ${signed(files)}, stations ${signed(stations)}`,
    counts: (files, stations) => `${plural(files, 'file')}, ${plural(stations, 'station')}`,
    map: (label) => `Map at ${label}`,
    auto: 'Automatic compression sets the station count of each snapshot.',
    skipped: (labels) => `Left out ${plural(labels.length, 'snapshot')} with no source files to analyze: ${labels.join(', ')}.`,
    building: (done, total) => `Building snapshot maps (${num(done)}/${num(total)})`,
    stopped: (code, picked, made) => {
      const cause = code === 'network' ? 'Could not fetch files from GitHub' : 'The API rate limit was reached';
      return made === 0 ? `${cause}, so no snapshot map was built.` : `${cause}, so only ${num(made)} of the ${plural(picked, 'picked commit')} were built.`;
    },
    retry: 'Try again',
    emptyPick: 'Pick at least 2 commits from the commit list to use as snapshots.',
    emptyDrawable: (drawable) =>
      `${drawable === 0 ? 'No snapshot' : 'Only one snapshot'} of this repository has source files to draw. Go back to the map to see its current structure.`,
    pickerTitle: 'Pick commits',
    pickerHelp: 'Pick 2 to 12 commits to use as growth snapshots.',
    picked: (n) => `${plural(n, 'commit')} picked`,
    commitMeta: (author, day) => (author ? `${author}, ${day}` : day),
    listLoading: 'Fetching the commit list',
    more: 'Show more',
    build: 'Build snapshot maps',
    buildBusy: 'Building',
  },

  dialog: {
    title: 'Download',
    preview: 'Preview',
    poster: 'Make it a poster',
    posterHelp: 'Puts the repository name, last commit date, Identity card, and share link QR on one sheet with the map.',
    posterSize: 'Portrait poster, PNG 2400×3600',
    imageLanguage: 'Image language',
    shareLabel: 'Share link',
    shareHelp: 'Opening the link rebuilds the map in that person\'s browser.',
  },

  export: {
    svg: 'Download SVG',
    png: 'Download PNG',
    pngBusy: 'Making PNG',
    pngFailed: (width, height) => `Could not make the PNG. The browser could not handle a ${width}×${height} image. Download the SVG or try again.`,
  },

  download: {
    posterHelpPrivate: 'Puts the repository name, last commit date, and Identity card on one sheet with the map.',
    aspects: aspectNamesEn,
    mapSize: (aspect, width, height) => `${aspectNamesEn[aspect]} aspect, PNG ${width}×${height}`,
    copyLink: 'Copy link',
    copied: 'Copied the link.',
    copyFailed: 'Could not copy the link. Copy the address in the link field yourself.',
    privateReason: 'This is a private repository, so there is no share link or share button, and the poster has no QR. People who get a link cannot open this repository.',
    shareX: 'Share on X',
    shareFacebook: 'Share on Facebook',
    shareDevice: 'Share to other apps',
    shareText: (repo) => `${repo} as a metro map.`,
  },

  example: {
    title: 'Example maps',
  },

  tokenGuide: {
    title: 'Getting a token',
    intro: 'To open a private repository, you need a GitHub fine-grained personal access token (PAT).',
    steps: [
      '1. Click your profile picture at the top right of GitHub and go to Settings.',
      '2. At the bottom of the left menu, open Developer settings > Personal access tokens > Fine-grained tokens.',
      '3. Click Generate new token.',
      '4. Fill in Token name and Description as you like, and keep the Expiration as short as you can.',
      '5. Under Repository access, choose Only select repositories and pick the repositories to open. To open every repository, choose All repositories.',
      '6. Under Permissions, click Add permissions and set Contents to Read-only.',
      '7. Click Generate token, copy the token and paste it into the token field. GitHub does not show this token again.',
    ],
    notes: [
      'An organization repository opens only if the organization allows fine-grained tokens.',
      'Delete the token on GitHub when you are done with it.',
      'The token stays in this tab, goes only to api.github.com, and is never collected.',
    ],
    create: 'Create a token on GitHub',
    createUrl: TOKEN_CREATE_URL,
    docs: 'GitHub documentation',
    docsUrl: TOKEN_DOCS_EN,
  },

  rateLimit: {
    alert: 'The GitHub API rate limit for your current setup is used up.',
    title: 'GitHub rate limit',
    anonymous: `Without a token, each IP address gets ${num(LIMIT_ANONYMOUS)} requests an hour. People on the same IP address share them.`,
    token: `With a token, each account gets ${num(LIMIT_TOKEN)} requests an hour.`,
    refill: (at) => (at === null ? 'GitHub did not say when the limit refills. Wait at least a minute and try again.' : `The limit refills at ${clockEn(at)}.`),
    addToken: 'Add a token',
    tokenLabel: 'Token',
    tokenHelp: 'The token is used only in this tab and is never collected.',
  },
};

/** Screen copy by screen language. Both languages have the same keys. */
export const screenCopy = { ko, en };
export type Locale = keyof typeof screenCopy;

/** Names on the screen-language buttons, each in its own language regardless of the screen language (OPEN FB15). */
export const localeNames: Record<Locale, string> = { ko: '한국어', en: 'English' };

/**
 * The Complexity cell's relation sign (diff DF5): `=` within 5% of the nearest city's G, `≤` or `≥` farther from it,
 * `<` below the simplest city and `>` above the most complex one. M4 `complexitySign` picks it.
 */
export type ComplexitySign = '=' | '≤' | '≥' | '<' | '>';

/**
 * Diff DF47 (Sirius 2026-12-24, 「포스터만 말로」): the poster Complexity cell's note says the sign in words. Korean
 * follows the quoted city name (「"오사카"만큼 복잡함」), English comes before `the` and the metro's name.
 */
const COMPARE_KO: Record<ComplexitySign, string> = { '=': '만큼 복잡함', '≤': '보다 조금 단순함', '≥': '보다 조금 복잡함', '<': '보다 단순함', '>': '보다 복잡함' };
const COMPARE_EN: Record<ComplexitySign, string> = { '=': 'As complex as', '≤': 'A bit simpler than', '≥': 'A bit more complex than', '<': 'Simpler than', '>': 'More complex than' };

/** Text inside the exported image, English (PRD R24 as v2 wrote it; diff DF11 adds the Korean image below). */
export const imageCopy = {
  brand: 'Metrository',
  slogan: 'Every repository has its own world.',
  legend: 'Lines',
  /** Line name as drawn; `nth` (2, 3, ...) tells apart lines that would otherwise share a name (PRD R13). */
  lineName: (name: string, extra: number, nth = 1) => `${name}${nth > 1 ? ` ${nth}` : ''}${extra > 0 ? ` +${extra}` : ''}`,
  /** Notation rows of the legend under the line rows (PRD R12; OPEN D1, D4). */
  keys: { interchange: 'Interchange', passage: 'Transfer passage', intercity: 'Intercity rail' },
  stats: (files: number, stations: number, lines: number) => `${plural(files, 'file')}, ${plural(stations, 'station')}, ${plural(lines, 'line')}`,
  /** Names of the four Identity slots on the poster. */
  slots: { type: 'Type', urban: 'City', scale: 'Scale', complexity: 'Complexity' },
  /**
   * S21 (v3): the poster cells in English (PRD R30, AC7-1; OPEN D5, YT-18). DF25, DF28, DF39: the Type cell's lines, as
   * the screen card writes them (`identity.typeGloss`, `identity.closeToShape`).
   */
  typeLine: typeGlossEn,
  closeToShape: closeToShapeEn,
  /** Note line of the City and Scale cells, by value id (OPEN D5). */
  urbanLine: (urban: string) => URBAN_EN[urban] ?? '',
  scaleLine: (scale: string) => SCALE_EN[scale] ?? '',
  /**
   * Value line of the Complexity cell, as the screen's score card (diff DF22, DF40): the G and the stations and lines of
   * the network it counted, `22: 80 stations, 12 lines`.
   */
  score: scoreEn,
  /**
   * Note line of the Complexity cell (diff DF47 over DF5, DF22): the relation the sign stands for, in words, with the
   * nearest metro, `As complex as the Osaka Metro`. The screen's score card keeps the sign (`identity.sign`).
   */
  compare: (city: CityId, sign: ComplexitySign) => `${COMPARE_EN[sign]} the ${metroEn[city]}`,
  /** Source line on the poster (RISKS K3, decision ledger RC7); its head is the screen's `identity.metroSource` head (diff DF15). */
  metroSource: `Comparison data: ${CITY_SOURCE}, data from 2009`,
};

export type ImageCopy = typeof imageCopy;

/**
 * The same keys in Korean (diff DF11). Type, city layout and scale names stay English (COPY §6), the brand stays
 * Metrository, the slogan stays the English sentence (diff DF14), and the source line keeps the paper's citation.
 */
const imageCopyKo: ImageCopy = {
  brand: 'Metrository',
  slogan: imageCopy.slogan,
  legend: '노선',
  lineName: imageCopy.lineName,
  keys: { interchange: '환승역', passage: '환승 통로', intercity: '광역 철도' },
  stats: (files, stations, lines) => `파일 ${num(files)}개, 역 ${num(stations)}개, 노선 ${num(lines)}개`,
  slots: { type: '유형', urban: '도시 구성', scale: '규모', complexity: '복잡도' },
  typeLine: typeGlossKo,
  closeToShape: closeToShapeKo,
  urbanLine: (urban) => URBAN_KO[urban] ?? '',
  scaleLine: (scale) => SCALE_KO[scale] ?? '',
  score: scoreKo,
  compare: (city, sign) => `"${metroKo[city]}"${COMPARE_KO[sign]}`,
  metroSource: `비교 자료: ${CITY_SOURCE}, 2009년 자료`,
};

/** Image copy by image language: the download dialog's 이미지 언어, the screen language until one is picked (diff DF11). */
export const imageCopies: Record<Locale, ImageCopy> = { ko: imageCopyKo, en: imageCopy };

export { num as formatNumber };
