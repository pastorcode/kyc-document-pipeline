const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const ABBREV: Record<string, string> = { ltd: 'limited', st: 'street', rd: 'road', ave: 'avenue', nig: 'nigeria', plc: 'plc' };

/** Order-insensitive token overlap (handles "SURNAME, First" vs "First Surname"). */
export function tokenSimilarity(a: string, b: string): number {
  const A = new Set(norm(a).map((t) => ABBREV[t] ?? t));
  const B = new Set(norm(b).map((t) => ABBREV[t] ?? t));
  if (!A.size || !B.size) return 0;
  const inter = [...A].filter((t) => B.has(t)).length;
  return inter / Math.max(A.size, B.size);
}

/**
 * Name match that tolerates an omitted middle name ("Amaka Obi" vs
 * "Amaka Grace Obi"): full containment of a 2+ token name counts as a match.
 */
export function nameSimilarity(a: string, b: string): number {
  const A = norm(a), B = norm(b);
  const [short, long] = A.length <= B.length ? [A, new Set(B)] : [B, new Set(A)];
  const contained = short.length >= 2 && short.every((t) => long.has(t));
  return contained ? Math.max(0.9, tokenSimilarity(a, b)) : tokenSimilarity(a, b);
}
