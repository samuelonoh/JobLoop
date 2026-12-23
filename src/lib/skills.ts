// Lexical layer for the ATS report: how a job description is read, and how the
// terms it screens for are split into hard skills, soft skills and plain
// keywords. Kept separate from scoring so each can be reasoned about alone.
//
// Structure follows the Jobscan match report: hard skills carry the most
// weight, then education and job title, then soft skills, then one-word
// keywords. Jobscan's own algorithm is server-side and ships in none of its
// clients, so the weights here are ours, stated explicitly rather than guessed.

export const STOP = new Set([
  "the", "and", "for", "with", "you", "your", "our", "are", "will", "have", "has", "that", "this", "from",
  "they", "their", "them", "who", "what", "when", "where", "which", "how", "why", "can", "all", "any", "but",
  "not", "out", "use", "using", "used", "work", "working", "role", "team", "teams", "job", "jobs", "position",
  "experience", "experiences", "years", "year", "ability", "able", "strong", "good", "great", "etc", "including",
  "include", "includes", "well", "about", "into", "across", "within", "also", "more", "most", "other", "others",
  "new", "like", "help", "helping", "build", "building", "company", "companies", "candidate",
  "candidates", "looking", "join", "please", "apply", "benefits", "salary", "remote", "hybrid", "office",
  "need", "needs", "want", "wants", "seeking", "seek", "every", "some", "many", "few", "here",
  "there", "then", "than", "been", "were", "was", "its", "get", "got", "make", "making", "made",
  "full", "time", "part", "day", "days", "week", "weeks", "month", "months", "requirements", "required",
  "preferred", "plus", "nice", "must", "should", "would", "could", "may", "per", "via", "both", "each", "one",
  "two", "three", "high", "level", "levels", "senior", "junior", "lead", "manager",
  "developer", "developers", "development", "technical", "technology", "technologies", "skills",
  "skill", "knowledge", "understanding", "responsibilities", "responsible", "opportunity", "opportunities",
  // Boilerplate that marketing blurbs and closing paragraphs are full of.
  "own", "owns", "owning", "bring", "such", "anyone", "anyones", "world", "worlds", "today", "mission",
  "objective", "objectives", "closely", "directly", "quickly", "rather", "expect", "value", "values",
  "goal", "goals", "hands", "best", "top", "global", "globally", "truly", "mention", "word", "words",
  "tag", "show", "read", "post", "completely", "spam", "applicants", "find", "human", "humans", "offer",
  "interview", "interviews", "schedule", "virtual", "onsite", "meetings", "decision", "decisions",
  "transparency", "efficiency", "speed", "rapid", "balance", "shipping", "learning", "density", "talent",
  "ideas", "things", "people", "members", "minimal", "basic", "major", "modern", "deep", "believe",
  "focuses", "focus", "aim", "aims", "takes", "take", "put", "move", "moves", "reach", "appears",
  "conducted", "evaluated", "require", "requires", "mindset", "exceptional", "billion", "billions",
  "complex", "users", "products", "applications", "stuff", "areas", "surfaces", "pieces",
]);

// Named technologies: an ATS and a recruiter both scan for these, and a posting
// usually names them only once or twice.
export const TECH = new Set([
  "react", "react.js", "angular", "vue", "svelte", "next.js", "nextjs", "nuxt", "remix", "node", "node.js",
  "express", "nestjs", "deno", "bun", "typescript", "javascript", "python", "java", "golang", "rust", "ruby",
  "rails", "php", "laravel", "c#", ".net", "swift", "kotlin", "flutter", "dart", "scala", "elixir",
  "graphql", "rest", "grpc", "trpc", "websocket", "websockets", "webrtc", "sse", "streaming",
  "redux", "zustand", "mobx", "recoil", "rxjs", "tailwind", "css", "scss", "sass", "html", "html5", "css3",
  "webpack", "vite", "rollup", "esbuild", "babel", "turbopack",
  "jest", "vitest", "cypress", "playwright", "selenium", "storybook", "testing", "tdd",
  "git", "github", "gitlab", "bitbucket", "docker", "kubernetes", "terraform", "ansible",
  "aws", "azure", "gcp", "vercel", "netlify", "firebase", "supabase", "cloudflare",
  "postgres", "postgresql", "mysql", "sqlite", "mongodb", "redis", "dynamodb", "elasticsearch",
  "kafka", "rabbitmq", "prisma", "sequelize", "drizzle", "django", "flask", "fastapi", "spring",
  "jenkins", "circleci", "ci/cd", "devops", "microservices", "serverless", "monorepo",
  "accessibility", "a11y", "wcag", "seo", "ssr", "csr", "spa", "pwa", "api", "apis", "sdk",
  "oauth", "jwt", "saml", "sso", "agile", "scrum", "kanban", "jira", "figma", "sketch",
  "ux", "ui", "responsive", "performance", "caching", "observability", "monitoring",
  "llm", "llms", "openai", "anthropic", "rag", "embeddings", "pytorch", "tensorflow", "pandas", "numpy",
  "sql", "nosql", "etl", "airflow", "spark", "tableau", "powerbi", "excel",
  "frontend", "backend", "fullstack", "full-stack", "architecture", "state", "scheduling",
]);

// Concepts, not products: present in a résumé, but not a skill claim anyone has
// to vouch for in an interview.
export const CONCEPTS = new Set([
  "testing", "tdd", "accessibility", "a11y", "wcag", "seo", "ssr", "csr", "spa", "pwa", "api", "apis", "sdk",
  "agile", "scrum", "kanban", "devops", "microservices", "serverless", "monorepo", "responsive",
  "performance", "caching", "observability", "monitoring", "frontend", "backend", "fullstack", "full-stack",
  "architecture", "state", "scheduling", "streaming", "rest", "sql", "nosql", "etl", "ux", "ui", "ci/cd",
]);

// Multi-word hard skills that would otherwise read as generic prose.
export const HARD_PHRASES = new Set([
  "project management", "product management", "program management", "data management",
  "database management", "state management", "release management", "incident management",
  "machine learning", "deep learning", "data analysis", "data engineering", "data modeling",
  "data visualization", "business intelligence", "financial modeling", "financial analysis",
  "quality assurance", "unit testing", "integration testing", "end-to-end testing",
  "continuous integration", "continuous delivery", "continuous deployment",
  "version control", "code review", "system design", "api design", "ui design", "ux design",
  "technical writing", "test automation", "infrastructure as code", "cloud architecture",
  "distributed systems", "real-time systems", "rich-text editing", "collaborative editing",
  "frontend architecture", "backend architecture", "web performance", "cross-browser testing",
  "responsive design", "design systems", "component libraries", "state machines",
  "search engine optimization", "a/b testing", "growth marketing", "content strategy",
]);

// Multi-word names that really are tools, so they survive the tools-line prune
// even though neither word alone is in TECH.
export const TOOL_PHRASES = new Set([
  "restful apis", "rest apis", "rest api", "restful api", "graphql apis", "web apis",
  "node.js", "next.js", "react.js", "vue.js", "express.js", "socket.io",
  "github actions", "gitlab ci", "google cloud", "amazon web services",
  "sql server", "power bi", "adobe xd", "after effects", "visual studio",
  "react native", "spring boot", "ruby on rails", "asp.net", "tailwind css",
]);

// A phrase ending in one of these reads as a hard, teachable skill.
const HARD_SUFFIX = /\b(management|development|design|analysis|analytics|testing|engineering|architecture|modeling|modelling|optimization|optimisation|automation|migration|integration|deployment|administration|reporting|forecasting|budgeting|compliance|research|operations|security|infrastructure|provisioning|instrumentation)$/i;

// Soft skills — checked before the hard rules, so "time management" does not
// get swept up by the "management" suffix.
export const SOFT_SKILLS = new Set([
  "communication", "written communication", "verbal communication", "communication skills",
  "collaboration", "teamwork", "team collaboration", "cross-functional collaboration",
  "leadership", "mentoring", "mentorship", "coaching", "stakeholder management",
  "problem solving", "problem-solving", "critical thinking", "analytical thinking",
  "time management", "attention to detail", "detail oriented", "detail-oriented",
  "adaptability", "flexibility", "creativity", "curiosity", "initiative", "ownership",
  "accountability", "autonomy", "independence", "self-starter", "self starter",
  "organization", "organisation", "prioritization", "prioritisation", "multitasking",
  "interpersonal skills", "relationship building", "conflict resolution", "negotiation",
  "presentation", "public speaking", "storytelling", "customer service", "client facing",
  "empathy", "work ethic", "judgment", "judgement", "decision making", "decision-making",
  "resourcefulness", "resilience", "patience", "proactive", "self-motivated",
]);

// Clichés a recruiter has read ten thousand times — Jobscan calls these
// negative keywords. They take up space without proving anything.
export const CLICHES = [
  "team player", "hard worker", "hard-working", "hardworking", "go-getter", "go getter",
  "think outside the box", "outside the box", "results-driven", "results driven",
  "detail-oriented", "detail oriented", "self-motivated", "self motivated",
  "synergy", "guru", "ninja", "rockstar", "rock star", "wheelhouse", "thought leader",
  "best of breed", "value add", "value-add", "dynamic individual", "people person",
  "responsible for", "duties included", "references available upon request",
  "passionate about", "track record of success", "proven track record",
  "excellent communication skills", "works well under pressure", "goes above and beyond",
];

// Spellings of one skill that no amount of regex tolerance will connect.
// Listed explicitly rather than matched by substring, which would make "rest"
// hit "restaurant" and "java" hit "javascript".
export const SYNONYMS: Record<string, string[]> = {
  rest: ["restful", "rest api", "rest apis"],
  restful: ["rest"],
  api: ["apis"],
  postgres: ["postgresql", "psql"],
  postgresql: ["postgres", "psql"],
  kubernetes: ["k8s"],
  k8s: ["kubernetes"],
  javascript: ["js", "es6", "ecmascript"],
  typescript: ["ts"],
  "ci/cd": ["cicd", "continuous integration", "continuous delivery"],
  websockets: ["websocket", "socket.io", "ws"],
  websocket: ["websockets", "socket.io"],
  accessibility: ["a11y", "wcag"],
  a11y: ["accessibility"],
  "machine learning": ["ml"],
  "react.js": ["react", "reactjs"],
  "node.js": ["node", "nodejs"],
  "next.js": ["next", "nextjs"],
  tailwind: ["tailwindcss"],
  gcp: ["google cloud"],
  aws: ["amazon web services"],
};

// A posting is not flat prose: its requirements and tech-stack sections are what
// an ATS is configured from, while the "About us" blurb and the closing
// boilerplate are noise. Weight each section accordingly.
const SECTION_WEIGHTS: [RegExp, number][] = [
  [/\b(tech(nology)? stack|our stack|requirements?|qualifications?|what we(?:'|’)?re looking for|who you are|you(?:'|’)?ll (?:need|have)|you have|must[- ]haves?|skills? (?:and|&) experience)\b/i, 3],
  [/\b(what you(?:'|’)?ll (?:own|do|be doing)|responsibilities|the role|your role|day[- ]to[- ]day|outcomes?|nice[- ]to[- ]haves?|bonus points?|preferred qualifications?)\b/i, 2],
  [/\b(about (?:us|the (?:company|team|role))|about [A-Z][\w.]*|our mission|how we work|why (?:join|us|work)|what we offer|benefits?|perks?|compensation|equal (?:employment )?opportunity|interview process|our values|please mention)\b/, 0.25],
];

export type Seg = { text: string; weight: number };

/** Split a posting into weighted segments. Postings often arrive as one blob,
 *  so sectioning keys off the heading phrases rather than line breaks. */
export function weightedSegments(jd: string): Seg[] {
  const marks: { at: number; weight: number; len: number }[] = [];
  for (const [re, weight] of SECTION_WEIGHTS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of jd.matchAll(g)) marks.push({ at: m.index ?? 0, weight, len: m[0].length });
  }
  marks.sort((a, b) => a.at - b.at);
  if (!marks.length) return [{ text: jd, weight: 1 }];

  const segs: Seg[] = [];
  if (marks[0].at > 0) segs.push({ text: jd.slice(0, marks[0].at), weight: 1 });
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].at : jd.length;
    segs.push({ text: jd.slice(m.at + m.len, end), weight: m.weight });
  });
  return segs;
}

export const tokenize = (s: string) =>
  (s.toLowerCase().match(/[a-z][a-z0-9+#./-]{2,}/g) ?? [])
    .map((t) => t.replace(/[./-]+$/, ""))
    .filter((t) => t.length >= 3 && !/^\d/.test(t));

/** Clauses, so a comma list ("Chat, Notes, Calendar") never yields the phrase
 *  "chat notes". Splitting never breaks a token like node.js or ci/cd. */
export const clauses = (s: string) => s.split(/[,;:!?()\n•|]|\.(?=\s|$)|\s\/\s/);

export type SkillKind = "hard" | "soft" | "other";
export type Skill = {
  term: string; kind: SkillKind; jdCount: number; weight: number;
  /** A named product you can list under Tools (React, Docker), as opposed to a
   *  capability you have to show in a bullet (performance, state management). */
  isTool: boolean;
};

/** Is this the name of a tool, or the name of a capability? A recruiter reads
 *  "Tools: React, Docker, performance, scheduling" as padding, so the two have
 *  to be placed differently even though both are hard skills. */
export function isToolName(phrase: string): boolean {
  const t = phrase.toLowerCase();
  if (CONCEPTS.has(t)) return false;
  if (HARD_PHRASES.has(t)) return false;        // "state management", "real-time systems"
  if (SOFT_SKILLS.has(t)) return false;
  if (TECH.has(t) || TOOL_PHRASES.has(t)) return true;   // React, Docker, RESTful APIs
  return false;                                          // anything else is a capability
}

function classify(phrase: string, words: string[]): SkillKind | null {
  if (SOFT_SKILLS.has(phrase)) return "soft";
  if (HARD_PHRASES.has(phrase) || TECH.has(phrase)) return "hard";
  if (words.length > 1 && HARD_SUFFIX.test(phrase)) return "hard";
  if (words.length === 1) return TECH.has(phrase) ? "hard" : "other";
  return null; // a multi-word phrase matching nothing is prose, not a skill
}

/** The terms a posting is screening for, split the way a match report reads. */
export function extractSkills(jd: string, company = ""): Skill[] {
  if (!jd.trim()) return [];
  const banned = new Set(tokenize(company));
  const acc = new Map<string, Skill>();

  const add = (phrase: string, kind: SkillKind, weight: number) => {
    const cur = acc.get(phrase);
    if (cur) { cur.jdCount += 1; cur.weight += weight; return; }
    acc.set(phrase, { term: phrase, kind, jdCount: 1, weight, isTool: isToolName(phrase) });
  };

  for (const seg of weightedSegments(jd)) {
    for (const clause of clauses(seg.text)) {
      const toks = tokenize(clause);
      for (let i = 0; i < toks.length; i++) {
        for (let n = 1; n <= 3 && i + n <= toks.length; n++) {
          const words = toks.slice(i, i + n);
          if (words.some((w) => banned.has(w))) continue;
          // A stop word anywhere makes it prose: "product and design" is not a skill.
          if (words.some((w) => STOP.has(w))) continue;
          const phrase = words.join(" ");
          const kind = classify(phrase, words);
          if (kind) add(phrase, kind, seg.weight);
        }
      }
    }
  }

  // Dampen repetition, then favour the kinds an ATS is actually configured on.
  const boost: Record<SkillKind, number> = { hard: 2.5, soft: 1.2, other: 1 };
  const ranked = [...acc.values()]
    .map((s) => {
      void 0;
      // A named technology is what a parser is configured on; a phrase that
      // merely ends in "management" or "design" is softer evidence.
      const named = TECH.has(s.term) || HARD_PHRASES.has(s.term) ? 1.5 : 1;
      const phrase = s.term.includes(" ") ? 1.2 : 1;
      return { ...s, weight: Math.sqrt(s.weight) * boost[s.kind] * named * phrase };
    })
    .sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term));

  // A phrase outranks the words inside it; drop those to free up slots.
  const kept: Skill[] = [];
  for (const s of ranked) {
    const swallowed = kept.some((k) => k.term !== s.term && ` ${k.term} `.includes(` ${s.term} `));
    if (!swallowed) kept.push(s);
  }

  const cap: Record<SkillKind, number> = { hard: 16, soft: 8, other: 8 };
  const count: Record<SkillKind, number> = { hard: 0, soft: 0, other: 0 };
  return kept.filter((s) => (count[s.kind] += 1) <= cap[s.kind]);
}
