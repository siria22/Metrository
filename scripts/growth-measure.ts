// AC5-2 measurement (PRD AC5-2 [MEASURE]): prints, for every neighbouring pair of the growth fixture, the mean
// displacement of shared stations in grid cells after taking out the median translation, drawn with the warm
// start (as the product draws the series) and drawn on its own. A human reads the table; this script decides
// nothing. Run: npx vite-node scripts/growth-measure.ts
import { measureContinuation } from '../tests/growth-measure';

const { rows } = measureContinuation();
const f = (v: number) => v.toFixed(2);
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
