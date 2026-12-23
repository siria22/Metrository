// S21: v3 screen copy rules (PRD AC8-1 part, R14, R15, R16, R18, R19, R32, R34; OPEN D5, YT-18).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_IDS, imageCopies, imageCopy, screenCopy } from '../src/design/copy';

const COPY_FILE = readFileSync(fileURLToPath(new URL('../src/design/copy.ts', import.meta.url)), 'utf8');
const { ko, en } = screenCopy;

/** OPEN §1 D5: one sentence per city layout and scale value, Korean and English. */
const D5: [string, 'urban' | 'scale', string, string][] = [
  ['Single City', 'urban', '모든 길이 한 도심으로 모이는 도시예요', 'Every line runs through one downtown'],
  ['Metropolitan Area', 'urban', '큰 도심 하나를 둘러싸고 주변 동네가 모여 사는 도시예요', 'A big downtown with neighborhoods gathered around it'],
  ['Intercity Network', 'urban', '여러 도시가 광역 철도로 오가며 함께 움직여요', 'Several cities that travel back and forth by intercity rail'],
  ['Archipelago', 'urban', '저마다 따로 사는 섬 같은 도시들이 모여 있어요', 'Island cities that each keep to themselves'],
  ['Village', 'scale', '골목 몇 개면 다 돌아보는 작은 마을이에요', 'A small village you can walk around in an afternoon'],
  ['Town', 'scale', '하루면 구석구석 둘러볼 수 있는 아담한 소도시예요', 'A cozy town you can explore in a day'],
  ['City', 'scale', '지도가 있어야 길을 찾는 제법 큰 도시예요', 'A sizable city where you need a map to find your way'],
  ['Metropolis', 'scale', '끝에서 끝까지 한참 걸리는 거대 도시예요', 'A vast metropolis that takes a long ride end to end'],
];

describe('해요체 and the single fixes (AC8-1 part, R32, R34)', () => {
  it('has no 합니다체 ending in the copy file', () => {
    expect(COPY_FILE.match(/[가-힣]*(습니다|합니다|됩니다)/g) ?? []).toEqual([]);
  });

  it('has none of the old Korean phrases R34 replaces', () => {
    for (const old of ['Identity 카드', '아래에 토큰을', '와 맞는', '를 포함하려면']) expect(COPY_FILE, old).not.toContain(old);
    expect(ko.identity.title).toBe('아이덴티티 카드');
    expect(ko.errors['not-found-or-private']).toContain('토큰 칸에 토큰을');
    expect(ko.advanced.noMatch('layoutt')).toBe("'layoutt'에 맞는 파일이나 폴더가 없어요. 이름을 줄여 다시 찾아 보세요.");
    expect(ko.advanced.refused('src/analyze', 3, 2)).toMatch(/^src\/analyze 포함에는 역이 3개/);
  });

  it('writes the two English fixes and drops the old wording', () => {
    expect(en.advanced.defaults).toBe('Default exclusions');
    // diff DF11: the dialog picks the image language, so the sentence saying images are in English is gone.
    expect(COPY_FILE).not.toContain('Text in the image is in English');
    expect(COPY_FILE).not.toContain('화면 언어와 상관없이 영어로');
    expect([Object.keys(ko.dialog), Object.keys(en.dialog)].flat()).not.toContain('englishNote');
    expect([ko.dialog.imageLanguage, en.dialog.imageLanguage]).toEqual(['이미지 언어', 'Image language']);
    for (const old of ['Default excludes', 'whatever the screen language']) expect(COPY_FILE, old).not.toContain(old);
  });

  it('names the right panel 노선도 설정 and the sliders 표시할 노선 수, 표시할 역 수 (COPY §2, IA SC2.11)', () => {
    expect([ko.controls.title, ko.controls.lines, ko.controls.stations]).toEqual(['노선도 설정', '표시할 노선 수', '표시할 역 수']);
    expect(COPY_FILE).not.toContain('노선도 조절');
  });
});

describe('closeness words and city descriptions (R14, R15, OPEN D5)', () => {
  it('writes one sentence per value in Korean and English, on screen and on the poster', () => {
    for (const [value, slot, k, e] of D5) {
      const pick = slot === 'urban' ? 'urbanGloss' : 'scaleGloss';
      expect(ko.identity[pick](value), value).toBe(k);
      expect(en.identity[pick](value), value).toBe(e);
      expect((slot === 'urban' ? imageCopy.urbanLine : imageCopy.scaleLine)(value), value).toBe(e);
      expect(k, value).not.toMatch(/[0-9]/);
    }
  });

  it('has three closeness words and a numberless type sentence', () => {
    expect(ko.identity.closeness).toEqual({ somewhat: '조금', fairly: '꽤', very: '상당히' });
    expect(en.identity.closeness).toEqual({ somewhat: 'Somewhat', fairly: 'Fairly', very: 'Very' });
    expect(ko.identity.closeTo('Modular Metropolis', 'somewhat')).toBe('Modular Metropolis에 조금 가까워요');
    expect(imageCopy.closeTo('Modular Metropolis', 'somewhat')).toBe('Somewhat close to Modular Metropolis');
    expect(imageCopy.closeTo('Grid City', 'very')).toBe('Very close to Grid City');
  });
});

describe('comparison sentences, metro names and the source line (R16, R18, R19, OPEN YT-18)', () => {
  it('keeps 15 distinct city ids, each with a Korean and an English metro name', () => {
    expect(new Set(CITY_IDS).size).toBe(15);
    for (const tree of [ko.identity.metros, en.identity.metros]) {
      expect(Object.keys(tree).sort()).toEqual([...CITY_IDS].sort());
      expect(new Set(Object.values(tree)).size).toBe(15);
    }
    for (const id of CITY_IDS) {
      expect(ko.identity.metros[id], id).toMatch(/지하철$/);
      expect(en.identity.metros[id], id).toMatch(/^[A-Z]/);
    }
  });

  it('writes the three relations as ia.json SC2.7 and SC5.2 and PRD R19 put them', () => {
    expect(ko.identity.compare('vitejs/vite', 'osaka', 'like')).toBe("vitejs/vite은(는) '오사카 지하철'만큼 복잡해요");
    expect(ko.identity.compare('sindresorhus/ky', 'hong-kong', 'simpler')).toBe('sindresorhus/ky은(는) 홍콩 지하철보다 단순해요');
    expect(ko.identity.compare('a/b', 'new-york', 'more')).toBe('a/b은(는) 뉴욕 지하철보다 복잡해요');
    expect(en.identity.compare('vitejs/vite', 'osaka', 'like')).toBe('vitejs/vite is as complex as the Osaka Metro');
    // diff DF5: the poster writes a sign and the metro name, without "the".
    expect(imageCopy.compare('osaka', '=')).toBe('= Osaka Metro');
    expect(imageCopy.compare('seoul', '≤')).toBe('≤ Seoul Metro');
    expect(imageCopy.compare('seoul', '≥')).toBe('≥ Seoul Metro');
    expect(imageCopy.compare('hong-kong', '<')).toBe('< Hong Kong MTR');
    expect(imageCopy.compare('new-york', '>')).toBe('> New York City Subway');
    expect(imageCopies.ko.compare('seoul', '=')).toBe('= 서울 지하철');
    expect(imageCopies.ko.compare('hong-kong', '<')).toBe('< 홍콩 지하철');
    expect(imageCopies.ko.compare('new-york', '>')).toBe('> 뉴욕 지하철');
    expect(imageCopy.measuredAgainst).toBe('Measured against 15 real metro maps');
    expect(imageCopies.ko.measuredAgainst).toBe('실제 지하철 노선도 15곳과 비교했어요');
    expect(ko.identity.stripCaption).toBe('왼쪽일수록 단순하고 오른쪽일수록 복잡해요');
  });

  it('names the source, its table, license and data year on screen and on the poster', () => {
    for (const line of [ko.identity.metroSource, en.identity.metroSource, imageCopy.metroSource, imageCopies.ko.metroSource])
      for (const part of ['Gallotti', '2016', 'Science Advances 2:e1500445', 'Table S1', 'CC BY-NC 4.0', '2009']) expect(line, part).toContain(part);
  });

  it('uses no banned mark in the new strings (COPY §5)', () => {
    const fresh = [
      ...Object.values(ko.identity.metros), ...Object.values(en.identity.metros),
      ko.identity.metroSource, en.identity.metroSource, imageCopy.metroSource, ko.identity.stripCaption, en.identity.stripCaption,
      ...D5.flatMap(([, , k, e]) => [k, e]),
    ];
    for (const s of fresh) expect(s).not.toMatch(/—| · |!/);
  });
});
