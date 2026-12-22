// The degree word of the Type cell (PRD R14, SYSTEM §4-5 v3, OPEN YT-16, provisional): how close the nearest
// type is, in place of the similarity percent. M9 copy writes the word (조금 / 꽤 / 상당히, Somewhat / Fairly / Very).

export const DEGREES = ['somewhat', 'fairly', 'very'] as const;
export type Degree = (typeof DEGREES)[number];

/** Lowest similarity of each word above `somewhat` (OPEN YT-16): fairly from 50, very from 75. */
export const DEGREE_FROM = Object.freeze({ fairly: 50, very: 75 });

/** Similarity is the whole percent 0-100 of the nearest type: below 50 somewhat, 50 to 74 fairly, 75 and up very. */
export function degreeOf(similarity: number): Degree {
  if (similarity >= DEGREE_FROM.very) return 'very';
  if (similarity >= DEGREE_FROM.fairly) return 'fairly';
  return 'somewhat';
}
