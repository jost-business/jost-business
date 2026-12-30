/** What the matcher reads of a food. */
export interface MatchableFood {
  id: number;
  name: string;
  synonyms: string;
  category: string;
  /** Per 100 g; undefined when the table does not know. */
  kcal: number | undefined;
}

export interface FoodMatch {
  /** Null when nothing is clearly meant: the user has to choose. */
  foodId: number | null;
  /** Other candidates, the likeliest first. */
  alternativeIds: number[];
}

/** How many foods the check page offers besides the match. */
const ALTERNATIVES = 6;
/** Share of the asked words (weighted) a food must have to be taken without asking. */
const CLEAR_COVERAGE = 0.75;
/** Foods this close behind the best are as likely meant... */
const RIVAL_MARGIN = 0.3;
/** ...and which of them it is matters once their calories (per 100 g) differ by more than both of these. */
const SAME_KCAL = 40;
const SAME_KCAL_SHARE = 0.3;

/** Words that say nothing about which food it is. */
const FILLERS = new Set(
  'a an and average fresh from homemade in made of on or peeled per plain piece portion prepared salted serving slice sliced style the type uniodised with without'.split(
    ' ',
  ),
);

/** Ways of preparing, by what they do to a food's values: water in, fat in, water out. */
const PREPARATIONS: Record<string, 'raw' | 'moist' | 'dry' | 'fried'> = {
  raw: 'raw',
  uncooked: 'raw',
  boiled: 'moist',
  cooked: 'moist',
  poached: 'moist',
  steamed: 'moist',
  stewed: 'moist',
  blanched: 'moist',
  baked: 'dry',
  grilled: 'dry',
  roasted: 'dry',
  roast: 'dry',
  toasted: 'dry',
  fried: 'fried',
  sauteed: 'fried',
  sauteeed: 'fried',
  seared: 'fried',
};

/** The same food without its water: several times the calories, so never taken unasked. */
const DRIED = new Set(['dehydrated', 'dried', 'dry', 'instant', 'powder']);

/** Not eaten raw or dry: "rice" on a plate is cooked rice. */
const EATEN_COOKED = /cereal products, pulses|meat and offal|^fish|;\s*fish/i;

/** Names a model uses, as the table writes them. */
const SAME: Record<string, string> = {
  brest: 'breast',
  chip: 'crisp',
  fries: 'fry',
  filet: 'fillet',
  polished: 'white',
  prawn: 'shrimp',
  unpolished: 'brown',
  wholemeal: 'wholegrain',
  yoghurt: 'yogurt',
};

/** The same for names of several words; both sides are read this way. */
const PHRASES: [RegExp, string][] = [
  [/\bwhole[- ]?(wheat|grain)\b/g, 'wholegrain'],
  [/\bground (beef|meat|pork|veal|lamb)\b/g, 'minced $1'],
  [/\bcherry tomato/g, 'tomato'],
  [/\bchicken eggs?\b/g, 'egg'],
  [/\b(icing|powdered|caster|granulated) sugar\b/g, 'white sugar'],
  [/\b(spaghetti|penne|fusilli|macaroni|tagliatelle|linguine|farfalle|rigatoni)\b/g, 'pasta'],
];

interface Words {
  /** What the food is. */
  words: string[];
  preparation: 'raw' | 'moist' | 'dry' | 'fried' | undefined;
}

/** Lower case, without accents, plurals and fillers; the preparation apart. */
function read(text: string): Words {
  const words: string[] = [];
  let preparation: Words['preparation'];
  let plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    // "(without addition of fat and salt)": fat and salt are what it does not have
    .replace(/\b(without|no) [^,;)]*/g, ' ')
    .replace('in salted water', ' ');
  for (const [phrase, same] of PHRASES) plain = plain.replace(phrase, same);
  for (const word of plain.split(/[^a-z]+/)) {
    if (word.length < 2 || FILLERS.has(word)) continue;
    const how = PREPARATIONS[word];
    if (how) {
      // "pan fried" and "raw" win over a "cooked" next to them
      if (!preparation || preparation === 'moist') preparation = how;
      continue;
    }
    const single = singular(word);
    words.push(SAME[single] ?? SAME[word] ?? single);
  }
  return { words: [...new Set(words)], preparation };
}

/** Good enough for food names: potatoes and the table's "potatoe" become potato, berries berry. */
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(o|ch|sh|x)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('oe')) return word.slice(0, -1);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

interface Candidate {
  food: MatchableFood;
  /** The words before the first comma, bracket or "with", and its other names: what the food is, not how or what else is in it. */
  head: Set<string>;
  own: Words;
  all: Set<string>;
}

interface Ranked {
  id: number;
  name: string;
  kcal: number | undefined;
  score: number;
  coverage: number;
  /** Whether the question names what the food is, not only something in it. */
  aboutIt: boolean;
}

/**
 * Finds the food of the table a model or the user means. Plain words and
 * weights, no second model: the same question always gets the same answer,
 * a wrong one can be explained, and a test can hold it.
 *
 * Rare words count more than common ones, a food should have little the
 * question did not ask for, and cooked is taken before raw where a plate
 * cannot hold the raw food. Two foods as likely as each other are only asked
 * about when it makes a difference: any lettuce will do, any cheese will not.
 */
export class FoodMatcher {
  readonly #candidates: Candidate[];
  readonly #weights = new Map<string, number>();
  readonly #rarest: number;

  constructor(foods: readonly MatchableFood[]) {
    const uses = new Map<string, number>();
    this.#candidates = foods.map(food => {
      const own = read(food.name);
      // The last part of the category too: "feta cheese" is "Feta, cow milk" among the cheeses
      const synonyms = read(food.synonyms).words;
      const all = new Set([...own.words, ...synonyms, ...read(food.category.split('/')[1] ?? '').words]);
      for (const word of all) uses.set(word, (uses.get(word) ?? 0) + 1);
      return { food, own, all, head: new Set([...read(food.name.split(/[,(]| with /)[0]).words, ...synonyms]) };
    });
    for (const [word, count] of uses) this.#weights.set(word, Math.log(1 + foods.length / count));
    this.#rarest = Math.log(1 + foods.length);
  }

  /** The food meant by a model's words, or candidates to choose from. */
  match(text: string): FoodMatch {
    const ranked = this.#rank(text, false);
    const [best] = ranked;
    const clear =
      best !== undefined &&
      best.coverage >= CLEAR_COVERAGE &&
      best.aboutIt &&
      this.#sameCalories(ranked.filter(({ score }) => score > best.score - RIVAL_MARGIN));
    const ids = ranked.map(({ id }) => id);
    return clear ? { foodId: best.id, alternativeIds: ids.slice(1, 1 + ALTERNATIVES) } : { foodId: null, alternativeIds: ids.slice(0, ALTERNATIVES) };
  }

  /** Foods for what the user is typing: the last word may be unfinished. */
  search(text: string, limit: number): number[] {
    return this.#rank(text, true)
      .slice(0, limit)
      .map(({ id }) => id);
  }

  #rank(text: string, typing: boolean): Ranked[] {
    const asked = read(text);
    // Only a preparation typed ("raw"): then it is all there is to go by
    if (asked.words.length === 0) return [];
    const last = asked.words.at(-1) as string;
    const asking = asked.words.reduce((sum, word) => sum + this.#weight(word), 0);

    return this.#candidates
      .map(({ food, own, all, head }) => {
        let found = 0;
        let inHead = 0;
        const used = new Set<string>();
        for (const word of asked.words) {
          const hit = all.has(word) ? word : typing && word === last ? [...all].find(known => known.startsWith(word)) : undefined;
          if (!hit) continue;
          used.add(hit);
          found += this.#weight(word);
          if (head.has(hit)) inHead += this.#weight(word);
        }
        if (found === 0) return undefined;
        const extra = own.words.filter(word => !used.has(word));
        const coverage = found / asking;
        const score =
          coverage * 10 +
          (inHead / asking) * 3 -
          // What the food has beyond the question: in its head it is another food ("rice pudding")
          extra.reduce((sum, word) => sum + (head.has(word) || DRIED.has(word) ? 1 : 0.35), 0) +
          preparationScore(asked.preparation, own.preparation, food.category);
        return { id: food.id, name: food.name, kcal: food.kcal, score, coverage, aboutIt: inHead > 0 };
      })
      .filter(candidate => candidate !== undefined)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  #sameCalories(rivals: readonly Ranked[]): boolean {
    const known = rivals.map(({ kcal }) => kcal).filter(kcal => kcal !== undefined);
    const most = Math.max(...known);
    const spread = most - Math.min(...known);
    return known.length < 2 || spread <= SAME_KCAL || spread <= most * SAME_KCAL_SHARE;
  }

  /** A word the table never uses is as telling as its rarest. */
  #weight(word: string): number {
    return this.#weights.get(word) ?? this.#rarest;
  }
}

function preparationScore(asked: Words['preparation'], has: Words['preparation'], category: string): number {
  if (asked) {
    if (asked === has) return 1.5;
    if (asked === 'raw' || has === 'raw') return -2;
    return has ? 0.5 : 0;
  }
  if (has === 'raw') return EATEN_COOKED.test(category) ? -2 : 0.5;
  return 0;
}
