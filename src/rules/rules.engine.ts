import { DocType, Extraction, SCHEMAS } from '../extraction/schemas';
import { nameSimilarity, tokenSimilarity } from './similarity';

export interface Applicant {
  type: 'individual' | 'business';
  fullName: string;
  dateOfBirth?: string;
  address: string;
  businessName?: string;
}

export interface RuleResult {
  rule: string;
  docType: DocType | 'case';
  outcome: 'pass' | 'review' | 'fail';
  message: string;
}

export type Decision = 'incomplete' | 'verified' | 'needs_review' | 'rejected';

export const REQUIRED_DOCS: Record<Applicant['type'], DocType[]> = {
  individual: ['national_id', 'utility_bill'],
  business: ['national_id', 'utility_bill', 'cac_certificate'],
};

const days = (from: string, to: Date) => Math.floor((to.getTime() - new Date(from).getTime()) / 86_400_000);
const val = (e: Extraction | undefined, k: string) => e?.[k]?.value ?? null;

/**
 * Pure, deterministic rules: the model extracts, code decides. Hard failures
 * reject (ask for a new document); soft failures and low confidence route to a
 * human. Nothing is auto-verified unless every rule passes.
 */
export function evaluate(applicant: Applicant, docs: Partial<Record<DocType, Extraction>>, now = process.env.KYC_NOW ? new Date(process.env.KYC_NOW) : new Date(), minConfidence = Number(process.env.MIN_CONFIDENCE ?? 0.85)): { decision: Decision; results: RuleResult[] } {
  const r: RuleResult[] = [];
  const add = (rule: string, docType: RuleResult['docType'], outcome: RuleResult['outcome'], message: string) => r.push({ rule, docType, outcome, message });
  const match = (rule: string, doc: DocType, a: string | null, b: string | undefined, pass = 0.8, label = 'value', sim = nameSimilarity) => {
    if (!a || !b) return add(rule, doc, 'review', `${label} missing`);
    const s = sim(a, b);
    add(rule, doc, s >= pass ? 'pass' : 'review', `${label} similarity ${s.toFixed(2)}`);
  };

  const missing = REQUIRED_DOCS[applicant.type].filter((d) => !docs[d]);
  if (missing.length) add('required_documents', 'case', 'review', `Missing: ${missing.join(', ')}`);

  for (const [docType, fields] of Object.entries(docs) as [DocType, Extraction][]) {
    for (const spec of SCHEMAS[docType]) {
      const f = fields[spec.key];
      if (!f || f.value === null) { if (spec.key !== 'expiry_date') add(`field_present:${spec.key}`, docType, 'review', `${spec.key} not found`); continue; }
      if (f.confidence < minConfidence) add(`confidence:${spec.key}`, docType, 'review', `${spec.key} confidence ${f.confidence.toFixed(2)} < ${minConfidence}`);
      if (spec.format && !(f.formatValid ?? spec.format.test(f.value))) add(`format:${spec.key}`, docType, 'review', `${spec.key} has an unexpected format`);
    }
  }

  const id = docs.national_id;
  if (id) {
    match('name_matches_application', 'national_id', val(id, 'full_name'), applicant.fullName, 0.8, 'Name');
    const dob = val(id, 'date_of_birth');
    if (dob && applicant.dateOfBirth) add('dob_matches_application', 'national_id', dob === applicant.dateOfBirth ? 'pass' : 'review', dob === applicant.dateOfBirth ? 'DOB matches' : 'DOB differs from application');
    if (dob && /^\d{4}-\d{2}-\d{2}$/.test(dob)) add('applicant_is_adult', 'national_id', days(dob, now) >= 18 * 365.25 ? 'pass' : 'fail', 'Applicant must be 18+');
    const exp = val(id, 'expiry_date');
    if (exp && /^\d{4}-\d{2}-\d{2}$/.test(exp)) add('id_not_expired', 'national_id', new Date(exp) > now ? 'pass' : 'fail', new Date(exp) > now ? 'ID valid' : `ID expired on ${exp}`);
  }

  const bill = docs.utility_bill;
  if (bill) {
    const issued = val(bill, 'issue_date');
    if (issued && /^\d{4}-\d{2}-\d{2}$/.test(issued)) {
      const age = days(issued, now);
      add('bill_is_recent', 'utility_bill', age <= 90 && age >= 0 ? 'pass' : 'fail', `Bill is ${age} days old (max 90)`);
    }
    match('bill_address_matches', 'utility_bill', val(bill, 'address'), applicant.address, 0.6, 'Address', tokenSimilarity);
    const holder = val(bill, 'account_holder');
    const owner = applicant.type === 'business' ? applicant.businessName : applicant.fullName;
    // Bills in a family member's name are common: route to review, never auto-reject.
    if (holder && owner) add('bill_holder_matches', 'utility_bill', Math.max(nameSimilarity(holder, applicant.fullName), nameSimilarity(holder, owner)) >= 0.8 ? 'pass' : 'review', 'Bill holder vs applicant');
  }

  const cac = docs.cac_certificate;
  if (cac) {
    match('company_name_matches', 'cac_certificate', val(cac, 'company_name'), applicant.businessName, 0.8, 'Company name');
    const directors = (val(cac, 'directors') ?? '').split(/[,;]/).map((d) => d.trim()).filter(Boolean);
    const best = Math.max(0, ...directors.map((d) => nameSimilarity(d, applicant.fullName)));
    add('applicant_is_director', 'cac_certificate', best >= 0.8 ? 'pass' : 'review', best >= 0.8 ? 'Applicant listed as director' : 'Applicant not found among directors');
  }

  const decision: Decision = r.some((x) => x.outcome === 'fail') ? 'rejected'
    : missing.length ? 'incomplete'
    : r.some((x) => x.outcome === 'review') ? 'needs_review'
    : 'verified';
  return { decision, results: r };
}
