import { createHash } from 'crypto';
import { SCHEMAS, DocType, Extraction } from '../extraction/schemas';

/** PII fields are stored as a masked display value plus a salted hash for matching. */
export function protect(docType: DocType, fields: Extraction): Extraction {
  const out: Extraction = {};
  for (const [k, f] of Object.entries(fields)) {
    const spec = SCHEMAS[docType].find((s) => s.key === k);
    out[k] = spec?.pii && f.value
      ? { ...f, value: `*******${f.value.slice(-4)}`, formatValid: spec.format ? spec.format.test(f.value) : true }
      : f;
  }
  return out;
}

export function piiHash(value: string) {
  return createHash('sha256').update(`${process.env.PII_SALT ?? 'dev-salt'}:${value}`).digest('hex');
}

export const sha256 = (buf: string) => createHash('sha256').update(buf).digest('hex');
