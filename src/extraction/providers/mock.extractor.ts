import { Extraction, ExtractionInput, Extractor, SCHEMAS } from '../schemas';

const LABELS: Record<string, string[]> = {
  full_name: ['name', 'full name'], id_number: ['nin', 'id number'], date_of_birth: ['date of birth', 'dob'], expiry_date: ['expiry', 'expiry date'],
  account_holder: ['account name', 'customer name'], address: ['address', 'service address'], issue_date: ['bill date', 'date'], provider: ['provider'],
  company_name: ['company name'], rc_number: ['rc number', 'registration number'], registration_date: ['date of incorporation', 'registration date'], directors: ['directors', 'proprietors'],
};

/**
 * Deterministic offline extractor for text-rendered sample documents
 * ("Label: value" lines, as OCR would produce). Values containing "[illegible]"
 * or "?" get low confidence, mimicking a blurry scan. Lets the whole pipeline,
 * tests and evals run without an API key. It is not a document model.
 */
export class MockExtractor implements Extractor {
  readonly name = 'mock';

  async extract(input: ExtractionInput) {
    if (input.mimeType !== 'text/plain') throw new Error('Mock extractor only reads text/plain samples; set EXTRACTOR=anthropic for images and PDFs');
    const lines = input.content.split('\n').map((l) => l.trim());
    const fields: Extraction = {};
    for (const spec of SCHEMAS[input.docType]) {
      const line = lines.find((l) => LABELS[spec.key].some((lab) => l.toLowerCase().startsWith(lab + ':')));
      let value = line ? line.slice(line.indexOf(':') + 1).trim() : null;
      let confidence = value ? 0.97 : 0.2;
      if (value && /\[illegible\]|\?/.test(value)) { value = value.replace(/\[illegible\]|\?/g, '').trim() || null; confidence = 0.45; }
      if (value && /date|dob|expiry/.test(spec.key)) value = this.isoDate(value) ?? value;
      if (value && spec.key === 'rc_number') value = value.replace(/\s+/g, '').toUpperCase();
      fields[spec.key] = { value, confidence };
    }
    return { fields, inputTokens: Math.ceil(input.content.length / 4), outputTokens: 120 };
  }

  private isoDate(v: string) {
    const m = v.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  }
}
