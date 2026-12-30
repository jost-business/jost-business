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
  /** What they do with AI, above the topics that show it. */
  ai: string;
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
  claim:
    'I turn complex product ideas into clear systems that stay understandable as they grow, with an AI model I run myself and AI agents that build under clear rules.',
  about: [
    'I have been building software for more than 20 years, from the interface in the browser to the database and the server it runs on. Today I work as a full stack engineer and architect.',
    'What interests me most is the point where a product idea becomes a structure: which parts belong together, which must not know each other, and what a decision will cost in two years. On this site I try such decisions on real products before I recommend them to a team.',
  ],
  ai: 'I work with AI intensively, and from both sides. I run a language model on my own server and built the app that compares it with a hosted one. And I develop with AI agents, to find out which rules, checks and reviews a team needs before it can rely on them.',
  strengths: [
    {
      title: 'AI in practice',
      text: 'Running, measuring and integrating language models, self-hosted and hosted, and developing with AI agents under rules that tools check.',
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
