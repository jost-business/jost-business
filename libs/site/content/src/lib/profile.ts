/** An own photo in apps/site/public/images. */
export interface Photo {
  src: string;
  alt: string;
  width: number;
  height: number;
}

export interface CareerStep {
  /** e.g. "2019 – today". */
  period: string;
  role: string;
  company: string;
  /** One or two sentences: what changed because of the work. */
  text: string;
}

export interface Profile {
  name: string;
  role: string;
  claim: string;
  about: readonly string[];
  /** What drives them about AI, above what they do with it. */
  ai: string;
  /** Where AI is in use here. Like the topics: only what the code does today. */
  aiAtWork: readonly { title: string; text: string }[];
  strengths: readonly { title: string; text: string }[];
  hobbies: readonly { name: string; text: string; photo?: Photo }[];
  career: readonly CareerStep[];
  portrait?: Photo;
  /** Address of a PDF without postal address, phone number, date of birth and signature (ADR 0020). */
  cv?: string;
  linkedIn?: string;
  email?: string;
}

/**
 * Who is behind the site. A part that is not filled in is not shown, so the
 * site never goes live with a placeholder.
 */
export const PROFILE: Profile = {
  name: 'Jost',
  role: 'Full Stack Developer & Architect',
  claim: 'I design systems that stay clear as they grow, and I work at the front of AI: I try what is new, learn how it works and put it to use right here.',
  about: [
    'I have been building software for more than 20 years, from the interface in the browser to the database and the server it runs on. Today I work as a full stack engineer and architect.',
    'What interests me most is the point where a product idea becomes a structure: which parts belong together, which must not know each other, and what a decision will cost in two years. On this site I try such decisions on real products before I recommend them to a team.',
  ],
  ai: 'AI changes how software is built and what it can do, and I want to be there while it happens, not read about it later. So I try new models, tools and ways of working as they appear, build up the knowledge behind them, and use it at once in the products on this site.',
  aiAtWork: [
    {
      title: 'A language model on my own server',
      text: 'An open vision model, Qwen3.5, runs next to the site with Ollama: chosen by a test, limited in memory and cut off from the internet.',
    },
    { title: 'Hosted models', text: 'Claude is connected through its API and answers in a fixed JSON schema. The time and cost of each answer are recorded.' },
    { title: 'AI that sees', text: 'In Meals both models look at a photo of a plate, name the foods and estimate their weight.' },
    {
      title: 'Measuring instead of believing',
      text: 'A tool of my own tests models on meals whose weight is known, and the local one was replaced when a newer one did better. The app compares it with the hosted one on everyday meals that were weighed.',
    },
    {
      title: 'AI agents in development',
      text: 'Agents write code, tests and documentation with me, and a separate one reviews the result. Rules, skills and hooks guide them.',
    },
    {
      title: 'Safe by design',
      text: "Facts come from a table and not from the model, a person confirms the result, and the instructions tell a model to treat a user's note as information, not as an order.",
    },
  ],
  strengths: [
    {
      title: 'AI in practice',
      text: 'Language models, self-hosted and hosted, from the first test to the running product, and AI agents in daily development work.',
    },
    { title: 'Architecture', text: 'Clear boundaries between parts, decisions written down with their alternatives, and rules that tools can check.' },
    { title: 'Frontend', text: 'Angular in its current form: signals, standalone components, SignalStore, accessible by default.' },
    { title: 'Backend and operations', text: 'Typed APIs, PostgreSQL, authorization, containers and a pipeline that tests every change.' },
  ],
  hobbies: [
    { name: 'Wing foiling', text: 'Balancing wind, water and wing. It demands precision and constant adjustment.' },
    { name: 'Pump foiling', text: 'Speed and glide without any wind, just technique and stamina.' },
    { name: 'Kitesurfing', text: 'Best in the lagoons of Dakhla or on the clear water of Egypt.' },
  ],
  career: [],
};
