// 화면 문구와 이미지 문구는 모두 이 파일에 둔다. 화면 코드와 렌더러는 이 파일의 키만 부른다.
// screenCopy: 화면 문구, 한국어(ko)와 영어(en)가 같은 키를 가진다(PRD R27, AC7-3).
// imageCopy: 이미지 안 문구, 화면 언어와 상관없이 영어다(PRD R24).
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
/** How the snapshots were picked (SYSTEM §4-7); null never reaches the screen with snapshots. */
type GrowthBasis = 'releases' | 'tags' | 'monthly';

/** Korean explanations of the English type names shown on the artwork. */
const ARCHETYPE_KO: Record<string, string> = {
  'Hub City': '허브 하나에 연결이 몰린 구조',
  'Linear Town': '한 줄로 길게 이어진 구조',
  'Loop Network': '되돌아오는 순환 경로가 많은 구조',
  'Grid City': '연결이 고르게 퍼진 구조',
  'Modular Metropolis': '단단히 묶인 부분 여러 개로 나뉜 구조',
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

/** Map-only aspects of the download dialog (S17), the names of the map controls' 비율 segment (IA SC2.13). */
type AspectKey = 'auto' | 'landscape' | 'square';
const aspectNamesKo: Record<AspectKey, string> = { auto: '자동', landscape: '가로', square: '정사각' };
const aspectNamesEn: Record<AspectKey, string> = { auto: 'Auto', landscape: 'Landscape', square: 'Square' };

const presetNamesKo: Record<PresetId, string> = { simple: '간단히', normal: '보통', detailed: '자세히' };
const presetNamesEn: Record<PresetId, string> = { simple: 'Simple', normal: 'Standard', detailed: 'Detailed' };

const ko = {
  brand: 'Metrository',
  headline: '저장소마다 고유한 노선도',
  intro: 'GitHub 저장소의 파일 의존 관계를 지하철 노선도로 그립니다. 노선도는 README에 올릴 SVG와 PNG로 내려받습니다.',
  close: '닫기',

  top: {
    token: '토큰',
    locale: '화면 언어',
  },

  form: {
    repoLabel: 'GitHub 저장소',
    repoHelp: 'owner/repo 형식이나 저장소 주소를 넣습니다. TypeScript, JavaScript, Kotlin, Java, Python, Rust 파일을 분석합니다.',
    repoPlaceholder: 'vitejs/vite',
    generate: '노선도 만들기',
    generating: '노선도 만드는 중',
    tokenLabel: '비공개 저장소 토큰',
    tokenPlaceholder: 'github_pat_로 시작하는 토큰',
    tokenHelp: '공개 저장소는 비워 둡니다. Contents 읽기 권한만 준 fine-grained 토큰을 넣습니다. 토큰은 이 탭에만 있고 새로 고치면 사라집니다.',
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
    done: (stations: number, lines: number) => `역 ${num(stations)}개, 노선 ${num(lines)}개로 그렸습니다.`,
    capped: (n: number) => `파일이 많아 ${num(n)}개는 받지 않고 그렸습니다.`,
  },

  errors: {
    'bad-input': '저장소 주소를 읽지 못했습니다. owner/repo 형식으로 넣어 주세요.',
    'not-found-or-private': '저장소를 찾지 못했습니다. 주소를 확인하거나, 비공개 저장소면 아래에 토큰을 넣어 주세요.',
    'bad-token': '토큰으로 저장소를 열지 못했습니다. 토큰이 맞는지, 만료되지 않았는지 확인해 주세요. 조직 저장소는 조직이 fine-grained 토큰을 허용해야 열립니다.',
    'rate-limit': 'GitHub API 호출 한도에 걸렸습니다. 한 시간쯤 뒤에 다시 시도해 주세요.',
    empty: '빈 저장소입니다. 커밋이 있는 저장소 주소를 넣어 주세요.',
    'no-source': 'TypeScript, JavaScript, Kotlin, Java, Python, Rust 파일이 없습니다. 다른 저장소 주소를 넣어 주세요.',
    network: 'GitHub에서 파일을 받지 못했습니다. 네트워크 연결을 확인하고 다시 시도해 주세요.',
    'all-excluded': '파일 트리에서 모든 파일을 제외해 노선도에 넣을 역이 없습니다. 제외를 몇 개 풀어 주세요.',
    unknown: '노선도를 그리지 못했습니다. 설정을 바꿔 다시 시도해 주세요.',
  },

  /** SC2: the right panel (노선도 조절) and the compression notice above the map (S15). */
  controls: {
    title: '노선도 조절',
    lines: '노선 수',
    stations: '역 수',
    theme: '테마',
    themes: { paper: '종이', night: '밤' },
    aspect: '비율',
    compressed: (ncs: number, linesFrom: number, linesTo: number, stationsFrom: number, stationsTo: number) =>
      `복잡도가 ${num(ncs)}/100이라 노선을 ${num(linesFrom)}개에서 ${num(linesTo)}개로, 역을 ${num(stationsFrom)}개에서 ${num(stationsTo)}개로 줄였습니다. 노선 수와 역 수로 되돌릴 수 있습니다.`,
    need: (need: number) => `포함한 파일과 폴더를 담으려면 역이 ${num(need)}개 필요합니다. 역 수를 ${num(need)}개 이상으로 두거나 포함을 빼 주세요.`,
  },

  /** SC3: 고급 설정, the expanded part of the right panel (S15). */
  advanced: {
    title: '고급 설정',
    scope: '분석 범위',
    tests: '테스트 파일 포함',
    testsHelp: '*.test.ts, tests 폴더 같은 테스트 파일도 분석합니다.',
    defaults: '기본 제외',
    defaultsHelp: '설정 파일과 examples, benchmarks 같은 보조 폴더를 뺍니다.',
    analyzed: (files: number) => `분석한 파일 ${num(files)}개`,
    fetching: (done: number, total: number) => `새로 분석할 파일을 받는 중 (${num(done)}/${num(total)})`,
    tree: '파일 트리',
    search: '파일이나 폴더 이름으로 찾기',
    remaining: (n: number) => `더 포함할 수 있는 역 ${num(n)}개`,
    name: '이름',
    include: '포함',
    exclude: '제외',
    includePath: (path: string) => `${path} 포함`,
    excludePath: (path: string) => `${path} 제외`,
    stations: (n: number) => `역 ${num(n)}`,
    noMatch: (query: string) => `${query}와 맞는 파일이나 폴더가 없습니다. 이름을 줄여 다시 찾아 보세요.`,
    refused: (path: string, extra: number, remaining: number) =>
      `${path}를 포함하려면 역이 ${num(extra)}개 더 필요해 더 포함할 수 있는 역 ${num(remaining)}개를 넘습니다. 역 수를 늘리거나 다른 포함을 빼 주세요.`,
  },

  preset: {
    label: '프리셋',
    names: presetNamesKo,
  },

  /** SC2: the map card and the notices above it. */
  map: {
    label: (repo: string) => `${repo} 노선도`,
    result: (files: number, stations: number, lines: number) => `파일 ${num(files)}개를 분석해 역 ${num(stations)}개, 노선 ${num(lines)}개로 그렸습니다.`,
    previous: '이전 노선도입니다. 새 노선도가 나오면 바뀝니다.',
    notFound: (repo: string) => `저장소 ${repo}를 찾지 못했습니다. 주소를 확인하거나, 비공개 저장소면 토큰을 넣어 주세요.`,
    keptPrevious: '아래는 이전 노선도입니다.',
    download: '내려받기',
  },

  /** SC2: the Identity card. Type, city and scale names stay in English with a Korean gloss (COPY §6). */
  identity: {
    title: 'Identity 카드',
    type: '유형',
    urban: '도시 구성',
    scale: '규모',
    complexity: '복잡도',
    unclassified: '미분류',
    nearest: (name: string, similarity: number) => `가장 가까운 유형 ${name}, 유사도 ${Math.round(similarity)}%`,
    weak: (second: string) => `약한 일치입니다. 다음으로 가까운 유형은 ${second}입니다.`,
    typeGloss: (primary: string, secondary: string | null) => (secondary ? `${primary}에 ${secondary} 성격이 섞인 구조` : (ARCHETYPE_KO[primary] ?? '')),
    urbanGloss: (urban: string) => URBAN_KO[urban] ?? '',
    scaleGloss: (scale: string) => SCALE_KO[scale] ?? '',
    complexityValue: (score: number) => `${Math.round(score)}/100`,
    /** Ends of the complexity bar in its picture. */
    low: '0',
    high: '100',
  },

  /** SC4: the growth view and its snapshot slider (S16, ia.json SC4). `open` is the SC2.5 button. */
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
    basis: (mode: GrowthBasis, points: number, cap: number) =>
      mode === 'monthly'
        ? `릴리스 태그가 없어 달마다 마지막 커밋으로 시점을 나눴습니다. 달이 ${num(cap)}개보다 많으면 처음과 마지막을 넣어 고르게 뽑습니다.`
        : `릴리스 태그 ${num(points)}개로 시점을 나눴습니다. 태그가 ${num(cap)}개보다 많으면 처음과 마지막을 넣어 고르게 뽑습니다.`,
    skipped: (labels: string[]) => `분석할 소스 파일이 없는 시점 ${num(labels.length)}개(${labels.join(', ')})는 건너뛰었습니다.`,
    starting: '시점 노선도를 만드는 중',
    building: (done: number, total: number) => `시점 노선도를 만드는 중 (${num(done)}/${num(total)})`,
    /** A stopped series keeps what it made; `clock` is when the limit resets (HH:MM), null when GitHub did not say. */
    stopped: (code: GrowthStopCode, made: number, rest: number, clock: string | null) => {
      if (made === 0)
        return code === 'network'
          ? 'GitHub에서 파일을 받지 못해 시점 노선도를 만들지 못했습니다. 네트워크 연결을 확인하고 다시 시도해 주세요.'
          : `GitHub 호출 한도에 걸려 시점 노선도를 만들지 못했습니다. ${clock ?? '한 시간쯤'} 뒤에 다시 시도해 주세요.`;
      return code === 'network'
        ? `GitHub에서 파일을 받지 못해 시점 ${num(made)}개까지만 만들었습니다. 네트워크 연결을 확인하고 다시 시도하면 남은 ${num(rest)}개를 이어서 만듭니다.`
        : `GitHub 호출 한도에 걸려 시점 ${num(made)}개까지만 만들었습니다. ${clock ?? '한 시간쯤'} 뒤에 다시 시도하면 남은 ${num(rest)}개를 이어서 만듭니다.`;
    },
    retry: '다시 시도',
    emptyTitle: '시점을 나눌 수 없는 저장소',
    /** No tags and every commit in one month (ia.json SC4 빈 상태). */
    emptyMonthly: '이 저장소는 릴리스 태그가 없고 커밋도 한 달 안에만 있어 시점이 하나뿐입니다. 노선도로 돌아가면 지금 구조를 볼 수 있습니다.',
    /** At most one snapshot had source files to draw. */
    emptyDrawable: (drawable: number) =>
      `이 저장소는 그릴 소스 파일이 있는 시점이 ${drawable === 0 ? '없습니다' : '하나뿐입니다'}. 노선도로 돌아가면 지금 구조를 볼 수 있습니다.`,
  },

  /** SC5: the download dialog. */
  dialog: {
    title: '내려받기',
    preview: '미리보기',
    poster: '포스터로 꾸미기',
    posterHelp: '저장소 이름, 마지막 커밋 날짜, Identity 카드, 공유 링크 QR을 노선도와 한 장에 넣습니다.',
    posterSize: '세로 포스터, PNG 2400×3600',
    englishNote: '이미지 안 문구는 화면 언어와 상관없이 영어로 들어갑니다.',
    shareLabel: '공유 링크',
    shareHelp: '링크를 연 사람의 브라우저에서 노선도를 다시 만듭니다.',
  },

  export: {
    svg: 'SVG 내려받기',
    png: 'PNG 내려받기',
    pngBusy: 'PNG 만드는 중',
    pngFailed: (width: number, height: number) =>
      `PNG를 만들지 못했습니다. 브라우저가 ${width}×${height} 크기의 이미지를 처리하지 못했습니다. SVG로 내려받거나 다시 시도해 주세요.`,
  },

  /** SC5 (S17): map-only size line, share link copy, and the private-repository case (Figma 105:6579, 105:6296). */
  download: {
    posterHelpPrivate: '저장소 이름, 마지막 커밋 날짜, Identity 카드를 노선도와 한 장에 넣습니다.',
    aspects: aspectNamesKo,
    mapSize: (aspect: AspectKey, width: number, height: number) => `${aspectNamesKo[aspect]} 비율, PNG ${width}×${height}`,
    copyLink: '링크 복사',
    copied: '링크를 복사했습니다.',
    copyFailed: '링크를 복사하지 못했습니다. 링크 칸의 주소를 직접 복사해 주세요.',
    privateReason: '비공개 저장소라 공유 링크를 만들지 않고, 포스터에도 QR을 넣지 않습니다. 링크를 받은 사람은 이 저장소를 열 수 없습니다.',
  },

  /** SC1.7: the example maps that change every five seconds. Each picture is labelled with `map.label`. */
  example: {
    title: '예시 노선도',
  },
};

export type ScreenCopy = typeof ko;

const en: ScreenCopy = {
  brand: 'Metrository',
  headline: 'A metro map for every repository',
  intro: 'Draws the file dependencies of a GitHub repository as a subway map. You can download the map as SVG and PNG for your README.',
  close: 'Close',

  top: {
    token: 'Token',
    locale: 'Screen language',
  },

  form: {
    repoLabel: 'GitHub repository',
    repoHelp: 'Enter owner/repo or a repository address. TypeScript, JavaScript, Kotlin, Java, Python, and Rust files are analyzed.',
    repoPlaceholder: 'vitejs/vite',
    generate: 'Build map',
    generating: 'Building map',
    tokenLabel: 'Private repository token',
    tokenPlaceholder: 'Token starting with github_pat_',
    tokenHelp: 'Leave it empty for a public repository. Enter a fine-grained token with Contents read access only. The token stays in this tab and is gone when you reload.',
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
    'not-found-or-private': 'Repository not found. Check the address, or add a token below if the repository is private.',
    'bad-token': 'The token could not open the repository. Check that the token is correct and has not expired. An organization repository opens only if the organization allows fine-grained tokens.',
    'rate-limit': 'The GitHub API rate limit was reached. Try again in about an hour.',
    empty: 'The repository is empty. Enter the address of a repository with commits.',
    'no-source': 'No TypeScript, JavaScript, Kotlin, Java, Python, or Rust files were found. Enter a different repository address.',
    network: 'Could not fetch files from GitHub. Check your network connection and try again.',
    'all-excluded': 'Every file is excluded in the file tree, so the map has no station. Clear some excludes.',
    unknown: 'Could not draw the map. Change the settings and try again.',
  },

  controls: {
    title: 'Map controls',
    lines: 'Lines',
    stations: 'Stations',
    theme: 'Theme',
    themes: { paper: 'Paper', night: 'Night' },
    aspect: 'Aspect',
    compressed: (ncs, linesFrom, linesTo, stationsFrom, stationsTo) =>
      `Complexity is ${num(ncs)}/100, so the map has ${plural(linesTo, 'line')} instead of ${num(linesFrom)} and ${plural(stationsTo, 'station')} instead of ${num(stationsFrom)}. You can change them back with Lines and Stations.`,
    need: (need) => `Your included files and folders need ${plural(need, 'station')}. Keep Stations at ${num(need)} or more, or remove an include.`,
  },

  advanced: {
    title: 'Advanced settings',
    scope: 'Analysis scope',
    tests: 'Include test files',
    testsHelp: 'Also analyzes test files such as *.test.ts and the tests folder.',
    defaults: 'Default excludes',
    defaultsHelp: 'Leaves out config files and side folders such as examples and benchmarks.',
    analyzed: (files) => `Analyzed ${plural(files, 'file')}`,
    fetching: (done, total) => `Fetching new files to analyze (${num(done)}/${num(total)})`,
    tree: 'File tree',
    search: 'Find by file or folder name',
    remaining: (n) => `Stations you can still include: ${num(n)}`,
    name: 'Name',
    include: 'Include',
    exclude: 'Exclude',
    includePath: (path) => `Include ${path}`,
    excludePath: (path) => `Exclude ${path}`,
    stations: (n) => plural(n, 'station'),
    noMatch: (query) => `No file or folder matches ${query}. Try a shorter name.`,
    refused: (path, extra, remaining) =>
      `Including ${path} needs ${plural(extra, 'more station')}, more than the ${num(remaining)} you can still include. Raise Stations or remove another include.`,
  },

  preset: {
    label: 'Preset',
    names: presetNamesEn,
  },

  map: {
    label: (repo) => `Map of ${repo}`,
    result: (files, stations, lines) => `Analyzed ${plural(files, 'file')} and drew ${plural(stations, 'station')} on ${plural(lines, 'line')}.`,
    previous: 'This is the previous map. It changes when the new map is ready.',
    notFound: (repo) => `Repository ${repo} not found. Check the address, or add a token if the repository is private.`,
    keptPrevious: 'The map below is the previous one.',
    download: 'Download',
  },

  identity: {
    title: 'Identity card',
    type: 'Type',
    urban: 'City',
    scale: 'Scale',
    complexity: 'Complexity',
    unclassified: 'Unclassified',
    nearest: (name, similarity) => `Nearest type ${name}, ${Math.round(similarity)}% similar`,
    weak: (second) => `This is a weak match. The next nearest type is ${second}.`,
    typeGloss: (primary, secondary) => (secondary ? `${primary} with traits of ${secondary}` : (ARCHETYPE_EN[primary] ?? '')),
    urbanGloss: (urban) => URBAN_EN[urban] ?? '',
    scaleGloss: (scale) => SCALE_EN[scale] ?? '',
    complexityValue: (score) => `${Math.round(score)}/100`,
    low: '0',
    high: '100',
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
    basis: (mode, points, cap) =>
      mode === 'monthly'
        ? `The repository has no release tags, so snapshots follow the last commit of each month. With more than ${num(cap)} months, the first and last are kept and the rest are picked evenly.`
        : `Snapshots follow ${plural(points, 'release tag')}. With more than ${num(cap)} tags, the first and last are kept and the rest are picked evenly.`,
    skipped: (labels) => `Left out ${plural(labels.length, 'snapshot')} with no source files to analyze: ${labels.join(', ')}.`,
    starting: 'Building snapshot maps',
    building: (done, total) => `Building snapshot maps (${num(done)}/${num(total)})`,
    stopped: (code, made, rest, clock) => {
      if (made === 0)
        return code === 'network'
          ? 'Could not fetch files from GitHub, so no snapshot map was built. Check your network connection and try again.'
          : `The GitHub API rate limit stopped the snapshot maps before any was built. Try again ${clock ? `after ${clock}` : 'in about an hour'}.`;
      return code === 'network'
        ? `Could not fetch files from GitHub, so the build stopped after ${plural(made, 'snapshot')}. Check your network connection and try again to build the remaining ${num(rest)}.`
        : `The GitHub API rate limit stopped the build after ${plural(made, 'snapshot')}. Try again ${clock ? `after ${clock}` : 'in about an hour'} to build the remaining ${num(rest)}.`;
    },
    retry: 'Try again',
    emptyTitle: 'No snapshots to compare',
    emptyMonthly: 'This repository has no release tags and all its commits fall within one month, so it has only one snapshot. Go back to the map to see its current structure.',
    emptyDrawable: (drawable) =>
      `${drawable === 0 ? 'No snapshot' : 'Only one snapshot'} of this repository has source files to draw. Go back to the map to see its current structure.`,
  },

  dialog: {
    title: 'Download',
    preview: 'Preview',
    poster: 'Make it a poster',
    posterHelp: 'Puts the repository name, last commit date, Identity card, and share link QR on one sheet with the map.',
    posterSize: 'Portrait poster, PNG 2400×3600',
    englishNote: 'Text in the image is in English whatever the screen language.',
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
    privateReason: 'This is a private repository, so no share link is made and the poster has no QR. People who get a link cannot open this repository.',
  },

  example: {
    title: 'Example maps',
  },
};

/** Screen copy by screen language. Both languages have the same keys. */
export const screenCopy = { ko, en };
export type Locale = keyof typeof screenCopy;

/** Names on the screen-language buttons, each in its own language whatever the screen language (OPEN FB15). */
export const localeNames: Record<Locale, string> = { ko: '한국어', en: 'English' };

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

export { num as formatNumber };
