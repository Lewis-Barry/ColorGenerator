// OKLCH accent and companion hues, target chroma, canvas bias (-1 dark to +1 light).
// A neutral contributes its undertone and canvas, not a competing accent.
const mood = (accent, base, chroma, tone) => ({ accent, base, chroma, tone });
const profiles = {
  love: mood(15, 350, 0.18, 0.4),
  passion: mood(24, 335, 0.22, -0.6),
  energy: mood(38, 100, 0.23, 0.25),
  danger: mood(28, 82, 0.24, -0.3),
  power: mood(21, 270, 0.19, -1),
  intensity: mood(30, 215, 0.24, -0.7),

  romance: mood(354, 22, 0.13, 0.6),
  delicacy: mood(342, 312, 0.06, 1),
  softness: mood(350, 18, 0.075, 0.9),
  nurture: mood(8, 65, 0.1, 0.8),
  optimism: mood(85, 350, 0.18, 1),
  playfulness: mood(350, 104, 0.22, 0.8),
  fun: mood(336, 96, 0.21, 0.5),

  wisdom: mood(262, 210, 0.105, -0.6),
  dependability: mood(257, 230, 0.14, -0.2),
  calm: mood(252, 220, 0.095, 0.8),
  peace: mood(230, 202, 0.065, 1),
  relaxation: mood(213, 181, 0.08, 0.6),
  coolness: mood(240, 275, 0.15, -0.4),
  sadness: mood(259, 286, 0.065, -1),

  nature: mood(152, 118, 0.125, 0.5),
  freshness: mood(165, 195, 0.14, 0.9),
  health: mood(145, 205, 0.15, 0.7),
  renewal: mood(137, 105, 0.16, 0.8),
  prosperity: mood(159, 94, 0.17, -0.7),
  jealousy: mood(129, 283, 0.18, -0.5),

  hope: mood(97, 215, 0.13, 1),
  joy: mood(89, 34, 0.2, 0.8),
  happiness: mood(100, 43, 0.18, 0.9),
  warmth: mood(62, 94, 0.15, 0.6),
  caution: mood(88, 265, 0.19, -0.4),
  abundance: mood(59, 118, 0.175, -0.2),
  kindness: mood(49, 24, 0.115, 0.9),
  warning: mood(41, 70, 0.24, 0),

  royalty: mood(304, 275, 0.17, -0.7),
  nobility: mood(291, 230, 0.13, -0.5),
  glamour: mood(324, 355, 0.21, -0.6),
  mystery: mood(292, 260, 0.115, -1),
  luxury: mood(311, 276, 0.145, -1),

  elegance: mood(null, 285, 0, -1),
  sophistication: mood(null, 65, 0, -1),
  strength: mood(null, 250, 0, -1),
  grief: mood(null, 225, 0, -1),
  purity: mood(null, 250, 0, 1),
  simplicity: mood(null, 85, 0, 1),
  tranquillity: mood(null, 185, 0, 1),
  openness: mood(null, 220, 0, 1),
};

export const MOOD_WORDS = Object.keys(profiles).sort();

function average(parts, key) {
  return parts.reduce((sum, part) => sum + part[key], 0) / parts.length;
}

// Alphabetical order breaks ties independently of click order.
export function blendMoods(words) {
  if (!words.length) return null;
  const selected = new Set(words);
  const parts = MOOD_WORDS.filter((word) => selected.has(word)).map((word) => profiles[word]);
  if (!parts.length) return null;

  // Give the strongest colour the accent and the quieter ones the larger areas.
  parts.sort((a, b) => b.chroma - a.chroma);
  const [lead, ...others] = parts;
  const neutrals = parts.filter((part) => part.accent === null);
  const canvasVotes = neutrals.length ? neutrals : parts;
  return {
    accent: lead.accent ?? lead.base,
    companions: others.length ? others.map((part) => part.accent ?? part.base) : [lead.base],
    chroma: (lead.chroma + average(parts, 'chroma')) / 2,
    tone: average(canvasVotes, 'tone'),
  };
}
