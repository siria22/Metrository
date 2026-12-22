// 화면 문구와 이미지 문구는 모두 이 파일에 둔다. 화면 코드와 렌더러는 이 파일의 키만 부른다.
// screenCopy: 화면 문구, 한국어(ko)와 영어(en)가 같은 키를 가진다(PRD R27, AC7-3).
// imageCopy: 이미지 안 문구, 화면 언어와 상관없이 영어다(PRD R24).
// copy: v1 모양 그대로 둔 한국어 묶음. S5가 screenCopy[locale]로 옮길 때까지 main.ts가 읽는다. 렌더러는 imageCopy만 읽는다(S3).

import type { PresetId } from './presets';

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** English count with the noun: 1 file, 2 files. */
const plural = (n: number, noun: string) => `${num(n)} ${Math.round(n) === 1 ? noun : `${noun}s`}`;

/** Korean explanations of the English type names shown on the artwork. */
const ARCHETYPE_KO: Record<string, string> = {
  'Hub City': '허브 하나에 연결이 몰린 구조',
  'Linear Town': '한 줄로 길게 이어진 구조',
  'Loop Network': '되돌아오는 순환 경로가 많은 구조',
  'Grid City': '연결이 고르게 퍼진 구조',
  'Modular Metropolis': '응집된 군집 여러 개로 나뉜 구조',
  'Branching City': '위에서 아래로 갈라지는 계층 구조',
};
const URBAN_KO: Record<string, string> = {
  'Single City': '중심 구조가 하나인 도시',
  'Metropolitan Area': '중심 노선 하나에 주변 노선이 모인 도시',
  'Intercity Network': '도시 여러 개가 광역 철도로 이어진 구성',
  Archipelago: '서로 이어지지 않은 도시 여러 개',
};
const SCALE_KO: Record<string, string> = {
  Village: '파일 50개 미만',
  Town: '파일 300개 미만',
  City: '파일 1,500개 미만',
  Metropolis: '파일 1,500개 이상',
};

const ARCHETYPE_EN: Record<string, string> = {
  'Hub City': 'connections gather at one hub',
  'Linear Town': 'one long chain',
  'Loop Network': 'many paths loop back',
  'Grid City': 'connections spread evenly',
  'Modular Metropolis': 'split into several close-knit groups',
  'Branching City': 'branches out from top to bottom',
};
const URBAN_EN: Record<string, string> = {
  'Single City': 'a city with one center',
  'Metropolitan Area': 'one main line with lines gathered around it',
  'Intercity Network': 'several cities joined by intercity rail',
  Archipelago: 'several cities with no links between them',
};
const SCALE_EN: Record<string, string> = {
  Village: 'fewer than 50 files',
  Town: 'fewer than 300 files',
  City: 'fewer than 1,500 files',
  Metropolis: '1,500 files or more',
};

const presetNamesKo: Record<PresetId, string> = { simple: '간단히', normal: '보통', detailed: '자세히' };
const presetNamesEn: Record<PresetId, string> = { simple: 'Simple', normal: 'Standard', detailed: 'Detailed' };

const ko = {
  brand: 'Metrository',
  slogan: 'Every repository has its own world.',
  intro: '공개 GitHub 저장소의 파일 의존 관계를 지하철 노선도로 그립니다.',

  form: {
    repoLabel: 'GitHub 저장소',
    repoHelp: 'owner/repo 형식이나 저장소 주소를 넣습니다. JavaScript와 TypeScript 파일을 분석합니다.',
    repoPlaceholder: 'vitejs/vite',
    generate: '노선도 만들기',
    sample: '예시 저장소로 그려 보기',
  },

  status: {
    idle: '저장소 주소를 넣고 노선도 만들기를 누르세요.',
    repo: '저장소 정보를 받는 중',
    tree: '파일 목록을 받는 중',
    files: (done: number, total: number) => `소스 파일을 받는 중 (${num(done)}/${num(total)})`,
    drawing: '노선도를 그리는 중',
    done: (stations: number, lines: number) => `역 ${num(stations)}개, 노선 ${num(lines)}개로 그렸습니다.`,
    capped: (n: number) => `파일이 많아 ${num(n)}개는 받지 않고 그렸습니다.`,
  },

  errors: {
    'bad-input': '저장소 주소를 읽지 못했습니다. owner/repo 형식으로 넣어 주세요.',
    'not-found-or-private': '저장소를 찾지 못했습니다. 주소를 확인하거나, 비공개 저장소면 아래에 토큰을 넣어 주세요.',
    'bad-token': '토큰으로 저장소를 열지 못했습니다. 토큰이 맞는지, 만료되지 않았는지 확인해 주세요. 조직 저장소는 조직이 fine-grained 토큰을 허용해야 열립니다.',
    'rate-limit': 'GitHub API 호출 한도에 걸렸습니다. 한 시간쯤 뒤에 다시 시도해 주세요.',
    empty: '빈 저장소입니다. 커밋이 있는 저장소 주소를 넣어 주세요.',
    'no-source': 'JavaScript나 TypeScript 파일이 없습니다. 다른 저장소 주소를 넣어 주세요.',
    network: 'GitHub에서 파일을 받지 못했습니다. 네트워크 연결을 확인하고 다시 시도해 주세요.',
    conflict: (files: string[]) => `같은 파일을 강제 포함과 강제 제외에 함께 넣었습니다. 한쪽에서 빼 주세요: ${files.join(', ')}`,
    'unknown-file': (files: string[]) => `분석 범위에 없는 파일입니다. 경로를 확인해 주세요: ${files.join(', ')}`,
    'pinned-over-budget': (need: number) => `강제 포함 파일이 ${num(need)}개라 역 수보다 많습니다. 역 수를 늘리거나 강제 포함을 줄여 주세요.`,
    'minimum-over-budget': (need: number) => `노선마다 역 2개를 두려면 역이 ${num(need)}개 필요합니다. 역 수를 늘리거나 노선 수를 줄여 주세요.`,
    unknown: '노선도를 그리지 못했습니다. 설정을 바꿔 다시 시도해 주세요.',
  },

  controls: {
    title: '노선도 조절',
    lines: '노선 수',
    stations: '역 수',
    tests: '테스트 파일 포함',
    theme: '밤 테마',
    labels: '역 이름 표시',
    pinned: '강제 포함',
    excluded: '강제 제외',
    pathHelp: '파일 경로를 한 줄에 하나씩 넣습니다.',
    apply: '다시 그리기',
  },

  preset: {
    label: '프리셋',
    names: presetNamesKo,
  },

  export: {
    svg: 'SVG 내려받기',
    png: 'PNG 내려받기',
  },

  report: {
    title: '축약 결과',
    files: '분석한 파일',
    stations: '표시한 역',
    modules: '물리 모듈',
    lines: '노선',
    edges: '원본 의존 관계',
    direct: '보존한 직접 관계',
    indirect: '축약한 간접 관계',
    pairs: '노선 사이 관계 보존',
    pairsValue: (kept: number, total: number) => `${num(kept)}/${num(total)}`,
    isolated: '생략한 작은 그룹 파일',
    archetype: '도시 유형',
    archetypeValue: (combined: string, primary: string | null, secondary: string | null, nearest: string) => {
      if (!primary) return `미분류, 가장 가까운 유형은 ${nearest}`;
      if (!secondary) return `${primary}, ${ARCHETYPE_KO[primary] ?? ''}`;
      return `${combined}, ${primary}에 ${secondary} 성격이 섞인 구조`;
    },
    urban: '도시 구성',
    urbanValue: (urban: string) => `${urban}, ${URBAN_KO[urban] ?? ''}`,
    scale: '규모',
    scaleValue: (scale: string) => `${scale}, ${SCALE_KO[scale] ?? ''}`,
    ncs: '노선망 복잡도',
    ncsValue: (score: number) => `${Math.round(score)}/100`,
    cycles: '순환 의존 묶음',
    cyclesValue: (count: number, largest: number) => (count === 0 ? '없음' : `${num(count)}개, 가장 큰 묶음은 파일 ${num(largest)}개`),
  },

  emptyPreview: '아직 그린 노선도가 없습니다. 저장소 주소를 넣거나 예시 저장소로 그려 보세요.',
};

export type ScreenCopy = typeof ko;

const en: ScreenCopy = {
  brand: 'Metrository',
  slogan: 'Every repository has its own world.',
  intro: 'Draws the file dependencies of a public GitHub repository as a subway map.',

  form: {
    repoLabel: 'GitHub repository',
    repoHelp: 'Enter owner/repo or a repository address. JavaScript and TypeScript files are analyzed.',
    repoPlaceholder: 'vitejs/vite',
    generate: 'Build map',
    sample: 'Try a sample repository',
  },

  status: {
    idle: 'Enter a repository address and press Build map.',
    repo: 'Fetching repository info',
    tree: 'Fetching file list',
    files: (done, total) => `Fetching source files (${num(done)}/${num(total)})`,
    drawing: 'Drawing the map',
    done: (stations, lines) => `Drew the map with ${plural(stations, 'station')} and ${plural(lines, 'line')}.`,
    capped: (n) => `The map leaves out ${plural(n, 'file')} because the repository has too many files.`,
  },

  errors: {
    'bad-input': 'Could not read the repository address. Enter it as owner/repo.',
    'not-found-or-private': 'Repository not found. Check the address, or add a token if the repository is private.',
    'bad-token': 'The token could not open the repository. Check that the token is correct and has not expired. An organization repository opens only if the organization allows fine-grained tokens.',
    'rate-limit': 'The GitHub API rate limit was reached. Try again in about an hour.',
    empty: 'The repository is empty. Enter the address of a repository with commits.',
    'no-source': 'No JavaScript or TypeScript files were found. Enter a different repository address.',
    network: 'Could not fetch files from GitHub. Check your network connection and try again.',
    conflict: (files) => `These files are both included and excluded. Remove them from one list: ${files.join(', ')}`,
    'unknown-file': (files) => `These files are not in the analysis scope. Check the paths: ${files.join(', ')}`,
    'pinned-over-budget': (need) => `You included ${plural(need, 'file')}, more than the station count. Raise the station count or include fewer files.`,
    'minimum-over-budget': (need) => `Two stations per line need ${plural(need, 'station')}. Raise the station count or lower the line count.`,
    unknown: 'Could not draw the map. Change the settings and try again.',
  },

  controls: {
    title: 'Map controls',
    lines: 'Lines',
    stations: 'Stations',
    tests: 'Include test files',
    theme: 'Night theme',
    labels: 'Show station names',
    pinned: 'Include files',
    excluded: 'Exclude files',
    pathHelp: 'Enter one file path per line.',
    apply: 'Redraw',
  },

  preset: {
    label: 'Preset',
    names: presetNamesEn,
  },

  export: {
    svg: 'Download SVG',
    png: 'Download PNG',
  },

  report: {
    title: 'Reduction summary',
    files: 'Files analyzed',
    stations: 'Stations shown',
    modules: 'Modules',
    lines: 'Lines',
    edges: 'Original dependencies',
    direct: 'Direct links kept',
    indirect: 'Indirect links condensed',
    pairs: 'Links between lines kept',
    pairsValue: (kept, total) => `${num(kept)}/${num(total)}`,
    isolated: 'Files in small groups left out',
    archetype: 'Type',
    archetypeValue: (combined, primary, secondary, nearest) => {
      if (!primary) return `Unclassified, nearest type is ${nearest}`;
      if (!secondary) return `${primary}, ${ARCHETYPE_EN[primary] ?? ''}`;
      return `${combined}, ${primary} with traits of ${secondary}`;
    },
    urban: 'City',
    urbanValue: (urban) => `${urban}, ${URBAN_EN[urban] ?? ''}`,
    scale: 'Scale',
    scaleValue: (scale) => `${scale}, ${SCALE_EN[scale] ?? ''}`,
    ncs: 'Complexity',
    ncsValue: (score) => `${Math.round(score)}/100`,
    cycles: 'Circular dependency groups',
    cyclesValue: (count, largest) => (count === 0 ? 'None' : `${num(count)}, the largest has ${plural(largest, 'file')}`),
  },

  emptyPreview: 'No map yet. Enter a repository address or try a sample repository.',
};

/** Screen copy by screen language. Both languages have the same keys. */
export const screenCopy = { ko, en };
export type Locale = keyof typeof screenCopy;

/** Text inside the exported image. English whatever the screen language (PRD R24). */
export const imageCopy = {
  brand: 'Metrository',
  slogan: 'Every repository has its own world.',
  /** Type names stay in English on the artwork (Sirius 2026-12-21). */
  identity: (combined: string, urban: string, scale: string) => `${combined}, ${urban}, ${scale}`,
  legend: 'Lines',
  /** Line name as drawn; `nth` (2, 3, ...) tells apart lines that would otherwise share a name (PRD R13). */
  lineName: (name: string, extra: number, nth = 1) => `${name}${nth > 1 ? ` ${nth}` : ''}${extra > 0 ? ` +${extra}` : ''}`,
  /** Notation rows of the legend under the line rows (PRD R12; OPEN D1, D4). */
  keys: { interchange: 'Interchange', passage: 'Transfer passage', intercity: 'Intercity rail' },
  stats: (files: number, stations: number, lines: number) => `${plural(files, 'file')}, ${plural(stations, 'station')}, ${plural(lines, 'line')}`,
  lastCommit: (date: string) => `Last commit ${date}`,
  /** Names of the four Identity slots on the poster. */
  slots: { type: 'Type', urban: 'City', scale: 'Scale', complexity: 'Complexity' },
  unclassified: 'Unclassified',
  /** Note lines under Unclassified in the Type cell (PRD AC4-1): the nearest type and its similarity, then on a weak match the next type. */
  nearestType: (type: string, similarity: number) => `Nearest ${type}, ${Math.round(similarity)}%`,
  weakMatch: (second: string) => `Weak match, next ${second}`,
  complexityValue: (score: number) => `${Math.round(score)}/100`,
  /** Ends of the Complexity bar in its picture. */
  complexityScale: { low: '0', high: '100' },
  drawnWith: 'Drawn with Metrository',
  scanHint: 'Scan to open the live map.',
};

/** v1 shape: the Korean screen copy. main.ts reads it until S5 moves the screens to screenCopy[locale]. */
export const copy = { ...ko };

export { num as formatNumber };
