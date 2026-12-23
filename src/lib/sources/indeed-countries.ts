// Indeed runs a separate site per country, so every request names one. Which
// one should never be a fixed default: a loop looking for work in Lagos has no
// use for indeed.com/US, and silently searching the wrong country looks exactly
// like "there are no jobs".
//
// So the country is read from the loop's own location where possible, and only
// falls back to configuration when the location says nothing.

/** Country codes Indeed serves, with the names people actually type. */
export const INDEED_COUNTRIES: Record<string, string[]> = {
  US: ["united states", "usa", "u.s.", "america", "new york", "san francisco", "california", "texas", "seattle", "boston", "chicago", "austin"],
  UK: ["united kingdom", "uk", "britain", "england", "scotland", "wales", "london", "manchester", "edinburgh", "birmingham"],
  CA: ["canada", "toronto", "vancouver", "montreal", "ottawa", "calgary"],
  AU: ["australia", "sydney", "melbourne", "brisbane", "perth"],
  IN: ["india", "bangalore", "bengaluru", "mumbai", "delhi", "hyderabad", "chennai", "pune", "gurgaon", "noida"],
  DE: ["germany", "deutschland", "berlin", "munich", "münchen", "hamburg", "frankfurt", "cologne"],
  FR: ["france", "paris", "lyon", "marseille", "toulouse"],
  JP: ["japan", "tokyo", "osaka"],
  BR: ["brazil", "brasil", "são paulo", "sao paulo", "rio de janeiro"],
  MX: ["mexico", "méxico", "mexico city", "guadalajara", "monterrey"],
  IT: ["italy", "italia", "rome", "roma", "milan", "milano"],
  ES: ["spain", "españa", "madrid", "barcelona", "valencia"],
  NL: ["netherlands", "holland", "amsterdam", "rotterdam", "utrecht"],
  BE: ["belgium", "brussels", "antwerp"],
  CH: ["switzerland", "zurich", "zürich", "geneva", "basel"],
  AT: ["austria", "vienna", "wien"],
  SG: ["singapore"],
  HK: ["hong kong", "hongkong"],
  IE: ["ireland", "dublin", "cork"],
  NZ: ["new zealand", "auckland", "wellington"],
  AR: ["argentina", "buenos aires"],
  BH: ["bahrain", "manama"],
  CL: ["chile", "santiago"],
  CN: ["china", "beijing", "shanghai", "shenzhen"],
  CO: ["colombia", "bogota", "bogotá", "medellin", "medellín"],
  CZ: ["czech", "czechia", "prague", "praha"],
  DK: ["denmark", "copenhagen", "københavn"],
  FI: ["finland", "helsinki"],
  GR: ["greece", "athens"],
  HU: ["hungary", "budapest"],
  ID: ["indonesia", "jakarta", "bali"],
  IL: ["israel", "tel aviv", "jerusalem"],
  KW: ["kuwait"],
  LU: ["luxembourg"],
  MY: ["malaysia", "kuala lumpur"],
  MA: ["morocco", "casablanca", "rabat", "marrakech"],
  NO: ["norway", "oslo"],
  OM: ["oman", "muscat"],
  PE: ["peru", "lima"],
  PH: ["philippines", "manila", "cebu"],
  PL: ["poland", "warsaw", "warszawa", "krakow", "kraków", "wroclaw"],
  PT: ["portugal", "lisbon", "lisboa", "porto"],
  QA: ["qatar", "doha"],
  RO: ["romania", "bucharest", "bucuresti", "cluj"],
  SA: ["saudi", "saudi arabia", "riyadh", "jeddah"],
  ZA: ["south africa", "johannesburg", "cape town", "durban", "pretoria"],
  KR: ["korea", "south korea", "seoul"],
  SE: ["sweden", "stockholm", "gothenburg"],
  TW: ["taiwan", "taipei"],
  TR: ["turkey", "türkiye", "istanbul", "ankara"],
  UA: ["ukraine", "kyiv", "kiev", "lviv"],
  AE: ["uae", "united arab emirates", "dubai", "abu dhabi"],
  VE: ["venezuela", "caracas"],
  VN: ["vietnam", "viet nam", "hanoi", "ho chi minh"],
  CR: ["costa rica", "san jose", "san josé"],
  EC: ["ecuador", "quito", "guayaquil"],
  EG: ["egypt", "cairo", "alexandria"],
  NG: ["nigeria", "lagos", "abuja", "port harcourt", "ibadan", "kano"],
  PA: ["panama"],
  PK: ["pakistan", "karachi", "lahore", "islamabad"],
  TH: ["thailand", "bangkok"],
  UY: ["uruguay", "montevideo"],
};

// Indeed spells some codes its own way; accept the ISO ones people will type.
const ALIASES: Record<string, string> = { GB: "UK", EN: "UK", UAE: "AE", KSA: "SA", RSA: "ZA", USA: "US" };

/** Work out which Indeed site a location belongs to. "Lagos, Nigeria" -> NG,
 *  "NG" -> NG, "Berlin" -> DE. Returns null when nothing matches. */
export function countryFromLocation(location: string): string | null {
  const text = location.trim().toLowerCase();
  if (!text) return null;

  // An explicit code, written on its own.
  const upper = location.trim().toUpperCase();
  const aliased = ALIASES[upper] ?? upper;
  if (INDEED_COUNTRIES[aliased]) return aliased;

  // Longest names first, so "south africa" is not beaten by "africa" inside it.
  const hits: [string, number][] = [];
  for (const [code, names] of Object.entries(INDEED_COUNTRIES)) {
    for (const n of names) {
      if (new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(text)) {
        hits.push([code, n.length]);
      }
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b[1] - a[1]);
  return hits[0][0];
}

/** Which Indeed sites to search for this loop.
 *
 *  The loop's own location wins. Otherwise the configured list, which may name
 *  several — each one is a separate actor run, so the default is a single site.
 */
export function indeedCountries(location: string, configured: string): string[] {
  const fromLoop = countryFromLocation(location);
  if (fromLoop) return [fromLoop];

  const listed = configured
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .map((c) => ALIASES[c] ?? c)
    .filter((c) => INDEED_COUNTRIES[c]);
  return listed.length ? listed : ["US"];
}
