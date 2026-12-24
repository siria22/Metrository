// S21: v3 screen copy rules (PRD AC8-1 part, R14, R15, R16, R18, R19, R32, R34; OPEN D5, YT-18).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CITY_IDS, imageCopies, imageCopy, screenCopy } from '../src/design/copy';

const COPY_FILE = readFileSync(fileURLToPath(new URL('../src/design/copy.ts', import.meta.url)), 'utf8');
const { ko, en } = screenCopy;

/** OPEN §1 D5: one sentence per city layout and scale value, Korean and English (as Sirius rewrote them, DF8). */
const D5: [string, 'urban' | 'scale', string, string][] = [
  ['Single City', 'urban', '모든 길이 도심으로 모이는 도시예요', 'Every road leads downtown'],
  ['Metropolitan Area', 'urban', '큰 도심 하나를 둘러싸고 주변 동네가 모여 살고 있어요', 'Neighborhoods cluster around one big downtown'],
  ['Intercity Network', 'urban', '여러 도시가 광역 철도로 오가며 함께 성장해요', 'Several cities grow together, linked by intercity rail'],
  ['Archipelago', 'urban', '저마다 따로 사는 도시들이 섬처럼 퍼져 있어요', 'Cities that keep to themselves, scattered like islands'],
  ['Village', 'scale', '골목 몇 개만 돌아보면 될 정도의 작은 마을이에요', 'A small village you can see in just a few alleys'],
  ['Town', 'scale', '하루면 구석구석 둘러볼 수 있는 아담한 소도시예요', 'A cozy town you can explore in a day'],
  ['City', 'scale', '지도가 없으면 길을 헤맬지도 모르는 제법 큰 도시예요', 'A sizable city where you might get lost without a map'],
  ['Metropolis', 'scale', '토박이도 못 가 본 곳이 많은 거대한 도시예요', 'A vast metropolis with corners even locals have never seen'],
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
    // DF28: the plain closeness line is gone (a classified type's value already names the type); what is left is the
    // Unclassified line with the nearest type's shape and the degree word, no number. DF39: and no type name, which
    // the value already says.
    expect(ko.identity.closeToShape('Modular Metropolis', 'somewhat')).toBe('단단히 묶인 부분 여러 개로 나뉜 모양에 조금 가까워요');
    expect(imageCopy.closeToShape('Modular Metropolis', 'somewhat')).toBe('Somewhat close to a shape where stations form several close-knit groups');
    expect(imageCopy.closeToShape('Grid City', 'very')).toBe('Very close to a shape where connections spread evenly');
    for (const tree of [ko.identity, en.identity, imageCopies.en, imageCopies.ko]) expect(Object.keys(tree)).not.toContain('closeTo');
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
      // DF38: Korean names the metro by its city alone; English keeps the proper name.
      expect(ko.identity.metros[id], id).toBe(ko.identity.cities[id]);
      expect(ko.identity.metros[id], id).not.toMatch(/지하철/);
      expect(en.identity.metros[id], id).toMatch(/^[A-Z]/);
    }
  });

  it('writes the three relations as ia.json SC2.7 and SC5.2 and PRD R19 put them', () => {
    // DF4: the subject is 「이 저장소는」, the like form quotes the metro in double quotes. DF38: the city alone.
    expect(ko.identity.compare('osaka', 'like')).toBe('이 저장소는 "오사카"만큼 복잡해요');
    expect(ko.identity.compare('hong-kong', 'simpler')).toBe('이 저장소는 홍콩보다 단순해요');
    expect(ko.identity.compare('new-york', 'more')).toBe('이 저장소는 뉴욕보다 복잡해요');
    expect(en.identity.compare('osaka', 'like')).toBe('This repository is as complex as the Osaka Metro');
    // diff DF5: the poster writes a sign and the metro name, without "the".
    // Diff DF47: the poster note says the sign in words.
    expect(imageCopy.compare('osaka', '=')).toBe('As complex as the Osaka Metro');
    expect(imageCopy.compare('seoul', '≤')).toBe('A bit simpler than the Seoul Metro');
    expect(imageCopy.compare('seoul', '≥')).toBe('A bit more complex than the Seoul Metro');
    expect(imageCopy.compare('hong-kong', '<')).toBe('Simpler than the Hong Kong MTR');
    expect(imageCopy.compare('new-york', '>')).toBe('More complex than the New York City Subway');
    expect(imageCopies.ko.compare('seoul', '=')).toBe('"서울"만큼 복잡함');
    expect(imageCopies.ko.compare('hong-kong', '<')).toBe('"홍콩"보다 단순함');
    expect(imageCopies.ko.compare('new-york', '>')).toBe('"뉴욕"보다 복잡함');
    // DF40 with DF22: the sign line is the Complexity cell's note, so the old note line is gone.
    expect('measuredAgainst' in imageCopy || 'measuredAgainst' in imageCopies.ko).toBe(false);
    expect('stripCaption' in ko.identity || 'stripCaption' in en.identity).toBe(false);
  });

  it('names the source, its table, license and data year on screen and on the poster', () => {
    for (const line of [ko.identity.metroSource, en.identity.metroSource, imageCopy.metroSource, imageCopies.ko.metroSource])
      for (const part of ['Gallotti', '2016', 'Science Advances 2:e1500445', 'Table S1', 'CC BY-NC 4.0', '2009']) expect(line, part).toContain(part);
  });

  it('uses no banned mark in the new strings (COPY §5)', () => {
    const fresh = [
      ...Object.values(ko.identity.metros), ...Object.values(en.identity.metros),
      ko.identity.metroSource, en.identity.metroSource, imageCopy.metroSource,
      ...Object.values(ko.identity.cities), ...Object.values(en.identity.cities), ko.identity.here, en.identity.here, ko.identity.score(24.4, 80, 12), en.identity.score(24.4, 80, 12),
      ...D5.flatMap(([, , k, e]) => [k, e]),
    ];
    for (const s of fresh) expect(s).not.toMatch(/—| · |!/);
  });
});
