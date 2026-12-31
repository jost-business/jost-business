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

/** What a word beyond the food itself ("with celery", "breaded") counts for when the candidates are ranked. */
const DETAIL = 0.3;
/** "Chia pudding" is a pudding: in English the last word says what it is. */
const LAST_WORD = 1.6;

/** Words that say nothing about which food it is, and how it was cut. Ground meat is another matter, see PHRASES. */
const FILLERS = new Set(
  [
    'a an and average fresh freshly from homemade in made mixed of on or per plain prepared salted style the type uniodised with without',
    'boneless chopped chunk chunks crumbled cubed diced floret florets ground halved leaves peeled piece portion serving skinless slice sliced squeezed',
  ].flatMap(words => words.split(' ')),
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

/** The same food without its water, only its seeds or its oil: several times the calories, so never taken unasked. */
const CONCENTRATED = new Set(['dehydrated', 'dried', 'dry', 'instant', 'oil', 'powder', 'seed']);

/** Not eaten raw or dry: "rice" on a plate is cooked rice. */
const EATEN_COOKED = /cereal products, pulses|meat and offal|^fish|;\s*fish/i;

/** Worth a word only where the table tells such foods apart. */
const PARTS = new Set(['bone', 'grated', 'peel', 'skin']);
const COLOURS = new Set(['green', 'purple', 'red', 'white', 'yellow']);
/** Skin is fat here, so it always counts. */
const FATTY_SKIN = /meat and offal|fish/i;
/** The colour does not change these. It does make another food of beans, rice, wine or bread. */
const ANY_COLOUR = new Set(['apple', 'carrot', 'cauliflower', 'cherry', 'grape', 'kiwi', 'onion', 'pear', 'pepper', 'plum', 'potato', 'radish', 'tomato']);

/** Names a model uses, as the table writes them. */
const SAME: Record<string, string> = {
  arugula: 'rocket',
  brest: 'breast',
  chip: 'crisp',
  drumstick: 'leg',
  fries: 'fry',
  filet: 'fillet',
  noodle: 'pasta',
  polished: 'white',
  prawn: 'shrimp',
  shredded: 'grated',
  soy: 'soya',
  thigh: 'leg',
  unpolished: 'brown',
  wholemeal: 'wholegrain',
  yoghurt: 'yogurt',
};

/** The same for names of several words; both sides are read this way. */
const PHRASES: [RegExp, string][] = [
  [/\bwhole[- ]?(wheat|grain)\b/g, 'wholegrain'],
  [/\bground (beef|meat|pork|veal|lamb)\b/g, 'minced $1'],
  [/\b(beef|meat|pork|veal|lamb), ground\b/g, 'minced $1'],
  [/\bcherry tomato/g, 'tomato'],
  [/\btomato(es)?, cherry\b/g, 'tomato'],
  [/\b(bok|pak) cho[iy]\b/g, 'chinese cabbage'],
  [/\b(fresh|leafy|mixed|salad) greens\b/g, 'leafy salad'],
  [/\b(desiccated|grated|shredded) coconut\b|\bcoconut, (desiccated|grated|shredded)\b/g, 'dried coconut'],
  [/\b(dry|raw|uncooked) oatmeal\b|\boatmeal, (dry|raw|uncooked)\b/g, 'oat flakes'],
  [/\boatmeal\b/g, 'porridge'],
  [/\bbrown sauce\b|\bsauce, brown\b/g, 'gravy'],
  [/\bcorn on the cob\b|^corn(?=,|$)/g, 'sweet corn'],
  [/\b(almond|oat|rice|soya?) milk\b/g, '$1 drink'],
  [/\b(cooking|vegetable) oil\b/g, 'oil'],
  [/\bhash ?browns?( potatoes)?\b/g, 'rosti'],
  [/\bromanesco cauliflower\b/g, 'cauliflower'],
  [/\bsemi[- ]skimmed\b/g, 'partially skimmed'],
  [/\b(acorn|butternut) squash\b/g, 'pumpkin'],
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

/** A question, taken apart: "tuna salad" is the food, "with celery" a detail of it. */
interface Question {
  words: string[];
  /** What the food is, the last word of it apart. */
  food: Set<string>;
  last: string | undefined;
  preparation: Words['preparation'];
}

function readQuestion(text: string): Question {
  const { words, preparation } = read(text);
  const food = read(text.toLowerCase().split(/[,(]| (?:with|in) /)[0]).words.filter(word => words.includes(word));
  return { words, food: new Set(food.length > 0 ? food : words), last: food.at(-1), preparation };
}

interface Candidate {
  food: MatchableFood;
  /** The words before the first comma, bracket or "with", and its other names: what the food is, not how or what else is in it. */
  head: Set<string>;
  own: Words;
  /** Not only made or dressed with it. */
  isOil: boolean;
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
      return {
        food,
        own,
        all,
        isOil: /\boil\s*(?:[,(]|$)/i.test(food.name.split(/[,(]/)[0]),
        head: new Set([...read(food.name.split(/[,(]| with /)[0]).words, ...synonyms]),
      };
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

  /** The question without what no food of this kind is told apart by: "apple with skin" is an apple. */
  #ask(text: string): Question {
    const asked = readQuestion(text);
    const kind = [...asked.food].filter(word => !COLOURS.has(word) && !PARTS.has(word));
    const same = this.#candidates.filter(({ head }) => kind.some(word => head.has(word)));
    const known = new Set(same.flatMap(({ all }) => [...all]));
    if (same.some(({ food }) => FATTY_SKIN.test(food.category))) known.add('skin');
    const anyColour = kind.some(word => ANY_COLOUR.has(word));
    const says = (word: string) => same.length === 0 || known.has(word) || !(PARTS.has(word) || (anyColour && COLOURS.has(word)));
    return { ...asked, words: asked.words.filter(says) };
  }

  #rank(text: string, typing: boolean): Ranked[] {
    const asked = this.#ask(text);
    // Only a preparation typed ("raw"): then it is all there is to go by
    if (asked.words.length === 0) return [];
    const last = asked.words.at(-1) as string;
    const asking = asked.words.reduce((sum, word) => sum + this.#weight(word), 0);
    const worth = (word: string) => this.#weight(word) * (asked.food.has(word) ? (word === asked.last ? LAST_WORD : 1) : DETAIL);
    const worthAll = asked.words.reduce((sum, word) => sum + worth(word), 0);

    return this.#candidates
      .map(({ food, own, all, head, isOil }) => {
        let found = 0;
        let worthFound = 0;
        let inHead = 0;
        let aboutIt = false;
        const used = new Set<string>();
        for (const word of asked.words) {
          const hit = all.has(word) ? word : typing && word === last ? [...all].find(known => known.startsWith(word)) : undefined;
          if (!hit) continue;
          used.add(hit);
          found += this.#weight(word);
          worthFound += worth(word);
          if (!head.has(hit)) continue;
          inHead += this.#weight(word);
          // "Greens" are not whatever is green
          aboutIt ||= asked.food.has(word) && !COLOURS.has(word) && !PARTS.has(word);
        }
        if (found === 0) return undefined;
        const extra = own.words.filter(word => !used.has(word));
        // Nobody eats it as it comes out of the packet
        if (extra.includes('unprepared')) aboutIt = false;
        const score =
          (worthFound / worthAll) * 10 +
          (inHead / asking) * 3 -
          // What the food has beyond the question: in its head it is another food ("rice pudding")
          extra.reduce((sum, word) => sum + (CONCENTRATED.has(word) && (word !== 'oil' || isOil) ? 3 : head.has(word) ? 1 : 0.35), 0) +
          preparationScore(asked.preparation, own.preparation, food.category);
        return { id: food.id, name: food.name, kcal: food.kcal, score, coverage: found / asking, aboutIt };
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
  const eatenCooked = EATEN_COOKED.test(category);
  if (has === 'raw') return eatenCooked ? -2 : 0.5;
  return has && eatenCooked ? 0.5 : 0;
}
