// AC5-2 measurement (PRD AC5-2 [MEASURE]): prints, for every neighbouring pair of the growth fixture, the mean
// displacement of shared stations in grid cells after taking out the median translation, drawn with the warm
// start (as the product draws the series) and drawn on its own. Two configs: the default values as asked, and
// the config the main map of the latest release is drawn with (automatic compression applied), which is what
// the product hands the series. A human reads the tables; this script decides nothing.
// Run: npx vite-node scripts/growth-measure.ts
import { withConfig, type MetroConfig } from '../src/ir/config';
import { drawMap } from '../src/pipeline/draw';
import { createEngine } from '../src/pipeline/engine';
import { GROWTH_VERSIONS } from '../tests/fixtures/growth';
import { measureContinuation, versionGraph } from '../tests/growth-measure';

const f = (v: number) => v.toFixed(2);

function table(title: string, config: MetroConfig): void {
  const { rows } = measureContinuation(GROWTH_VERSIONS, config);
  console.log(`\n### ${title}\n`);
  console.log('| 쌍(앞 시점 < 뒤 시점) | 공유 역 / 앞 역, 뒤 역 | 따로 평균(평행이동 뺌) | 이어받기 평균(평행이동 뺌) | 따로, 이어받기 그대로 | LA3(이어받기) |');
  console.log('|---|---|---|---|---|---|');
  for (const r of rows) {
    const rules = r.rules.notOctilinear + r.rules.tooClose + r.rules.passThrough === 0 ? '통과' : JSON.stringify(r.rules);
    console.log(
      `| ${r.older} < ${r.newer} | ${r.shared} / ${r.stationsOlder}, ${r.stationsNewer} | ${f(r.independent.mean)} | ${f(r.warm.mean)} | ${f(r.independent.raw)}, ${f(r.warm.raw)} | ${rules} |`,
    );
  }
  const shorter = rows.filter((r) => r.warm.mean < r.independent.mean).length;
  const avg = (k: 'warm' | 'independent') => rows.reduce((s, r) => s + r[k].mean, 0) / rows.length;
  console.log(`\n이웃한 시점 쌍 ${rows.length}개 중 이어받기 평균이 더 짧은 쌍 ${shorter}개 · 쌍 평균 따로 ${f(avg('independent'))}칸, 이어받기 ${f(avg('warm'))}칸`);
}

const asked = withConfig({});
table('기본값 그대로(압축 없음)', { ...asked, compression: { ...asked.compression, auto: false } });
const drawn = drawMap(createEngine(), versionGraph(GROWTH_VERSIONS[GROWTH_VERSIONS.length - 1]), asked);
const c = drawn.compression;
table(
  `최신 시점 본 지도의 설정(자동 압축 ${c.applied ? `적용, 노선 ${c.from.maxLines}→${c.to.maxLines}, 역 ${c.from.maxStations}→${c.to.maxStations}, NCS ${f(c.ncsBefore)}` : '없음'})`,
  { ...drawn.config, compression: { ...drawn.config.compression, auto: false } },
);
