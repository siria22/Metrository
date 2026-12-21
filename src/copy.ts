// 화면 문구는 모두 이 파일에 둔다. 화면 코드는 이 객체의 키만 부른다.

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const copy = {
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
    'not-found': '저장소를 찾지 못했습니다. 주소가 맞는지, 공개 저장소인지 확인해 주세요.',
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
  },

  emptyPreview: '아직 그린 노선도가 없습니다. 저장소 주소를 넣거나 예시 저장소로 그려 보세요.',

  artwork: {
    legend: '노선',
    lineName: (name: string, extra: number) => (extra > 0 ? `${name} 외 ${extra}` : name),
    stats: (files: number, stations: number, lines: number) => `파일 ${num(files)}개, 역 ${num(stations)}개, 노선 ${num(lines)}개`,
  },
};

export { num as formatNumber };
