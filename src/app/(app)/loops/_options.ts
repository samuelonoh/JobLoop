// Option lists shared by the loop form and the per-source run dialog, so the
// wording of a filter never drifts between the two places it appears.

export const SCHEDULES = [
  { v: "manual", l: "Only when I ask" },
  { v: "6h", l: "Every 6 hours" },
  { v: "12h", l: "Twice a day" },
  { v: "daily", l: "Once a day" },
];

export const EMPLOYMENT = [
  { v: "", l: "Any type" },
  { v: "full-time", l: "Full-time" },
  { v: "part-time", l: "Part-time" },
  { v: "contract", l: "Contract" },
  { v: "internship", l: "Internship" },
];

export const WORKPLACE = [
  { v: "", l: "Anywhere" },
  { v: "remote", l: "Remote" },
  { v: "hybrid", l: "Hybrid" },
  { v: "onsite", l: "On-site" },
];

export const POSTED = [
  { v: "0", l: "Any time" },
  { v: "1", l: "Past 24 hours" },
  { v: "3", l: "Past 3 days" },
  { v: "7", l: "Past week" },
  { v: "14", l: "Past 2 weeks" },
];

export const APPLICANTS = [
  { v: "0", l: "Any number" },
  { v: "10", l: "Under 10 applicants" },
];

export const SENIORITY = [
  { v: "", l: "Any level" },
  { v: "entry", l: "Entry / junior" },
  { v: "mid", l: "Mid" },
  { v: "senior", l: "Senior" },
  { v: "lead", l: "Lead / principal" },
];
