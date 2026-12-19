export const MOOD_COLOURS = {
  red: { hue: 25, words: ['love', 'passion', 'energy', 'danger', 'power', 'intensity'] },
  pink: { hue: 350, words: ['romance', 'delicacy', 'softness', 'nurture', 'optimism', 'playfulness', 'fun'] },
  blue: { hue: 250, words: ['wisdom', 'dependability', 'calm', 'peace', 'relaxation', 'coolness', 'sadness'] },
  green: { hue: 145, words: ['nature', 'freshness', 'health', 'renewal', 'prosperity', 'jealousy'] },
  yellow: { hue: 100, words: ['hope', 'optimism', 'fun', 'joy', 'happiness', 'warmth', 'danger', 'caution'] },
  orange: { hue: 45, words: ['energy', 'warmth', 'optimism', 'abundance', 'kindness', 'warning', 'danger'] },
  purple: { hue: 310, words: ['royalty', 'nobility', 'glamour', 'mystery', 'luxury'] },
  black: { hue: null, words: ['elegance', 'power', 'sophistication', 'strength', 'luxury', 'sadness', 'grief'] },
  white: { hue: null, words: ['purity', 'simplicity', 'tranquillity', 'peace', 'openness'] },
};

export const MOOD_WORDS = [...new Set(Object.values(MOOD_COLOURS).flatMap(({ words }) => words))].sort();

export function pickMoodColour(words, rng) {
  const selected = new Set(words);
  const weighted = Object.entries(MOOD_COLOURS).flatMap(([colour, { words: associated }]) =>
    associated.filter((word) => selected.has(word)).map(() => colour),
  );
  return weighted.length ? weighted[Math.floor(rng() * weighted.length)] : null;
}
