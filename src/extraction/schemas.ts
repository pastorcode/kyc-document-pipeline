/**
 * Field schemas per document type. The extractor must return every field with
 * a value (or null) and a confidence in [0, 1]. Schemas double as the JSON
 * schema handed to the model, so extraction is structured, not free text.
 */
export type DocType = 'national_id' | 'utility_bill' | 'cac_certificate';

export interface FieldSpec {
  key: string;
  description: string;
  pii?: boolean; // masked in API responses and never logged
  format?: RegExp;
}

export const SCHEMAS: Record<DocType, FieldSpec[]> = {
  national_id: [
    { key: 'full_name', description: 'Full name as printed (surname, first name, middle name)' },
    { key: 'id_number', description: '11-digit National Identification Number', pii: true, format: /^\d{11}$/ },
    { key: 'date_of_birth', description: 'Date of birth, ISO YYYY-MM-DD', format: /^\d{4}-\d{2}-\d{2}$/ },
    { key: 'expiry_date', description: 'Expiry date, ISO YYYY-MM-DD, or null if none printed', format: /^\d{4}-\d{2}-\d{2}$/ },
  ],
  utility_bill: [
    { key: 'account_holder', description: 'Name of the bill account holder' },
    { key: 'address', description: 'Service address in one line' },
    { key: 'issue_date', description: 'Bill date, ISO YYYY-MM-DD', format: /^\d{4}-\d{2}-\d{2}$/ },
    { key: 'provider', description: 'Utility provider name' },
  ],
  cac_certificate: [
    { key: 'company_name', description: 'Registered company name' },
    { key: 'rc_number', description: 'Registration number, e.g. RC1234567 or BN1234567', format: /^(RC|BN)\d{5,8}$/ },
    { key: 'registration_date', description: 'Date of incorporation, ISO YYYY-MM-DD', format: /^\d{4}-\d{2}-\d{2}$/ },
    { key: 'directors', description: 'Comma-separated list of directors or proprietors' },
  ],
};

export interface ExtractedField {
  value: string | null;
  confidence: number;
  /** Set when a PII value was masked after its format was checked on the raw value. */
  formatValid?: boolean;
}
export type Extraction = Record<string, ExtractedField>;

export interface ExtractionInput {
  docType: DocType;
  mimeType: 'text/plain' | 'image/png' | 'image/jpeg' | 'application/pdf';
  content: string; // UTF-8 text for text/plain, base64 otherwise
}

export interface Extractor {
  readonly name: string;
  extract(input: ExtractionInput): Promise<{ fields: Extraction; inputTokens: number; outputTokens: number }>;
}
export const EXTRACTOR = Symbol('EXTRACTOR');
