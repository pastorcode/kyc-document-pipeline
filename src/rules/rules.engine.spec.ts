import { evaluate } from './rules.engine';
import { nameSimilarity } from './similarity';

const f = (value: string | null, confidence = 0.97) => ({ value, confidence });
const now = new Date('2026-12-01');
const applicant = { type: 'individual' as const, fullName: 'Amaka Grace Obi', dateOfBirth: '1990-04-12', address: '14 Allen Avenue, Ikeja, Lagos' };
const id = { full_name: f('OBI, Amaka Grace'), id_number: f('12345678901'), date_of_birth: f('1990-04-12'), expiry_date: f('2031-01-01') };
const bill = { account_holder: f('Amaka Obi'), address: f('14 Allen Ave, Ikeja, Lagos'), issue_date: f('2026-11-05'), provider: f('X') };

describe('rules engine', () => {
  it('verifies a clean individual', () => {
    expect(evaluate(applicant, { national_id: id, utility_bill: bill }, now).decision).toBe('verified');
  });
  it('rejects an expired ID (hard fail beats everything)', () => {
    const r = evaluate(applicant, { national_id: { ...id, expiry_date: f('2025-01-01') }, utility_bill: bill }, now);
    expect(r.decision).toBe('rejected');
  });
  it('routes low confidence to review instead of trusting it', () => {
    const r = evaluate(applicant, { national_id: { ...id, id_number: f('12345678901', 0.5) }, utility_bill: bill }, now);
    expect(r.decision).toBe('needs_review');
  });
  it('is incomplete when a required document is missing', () => {
    expect(evaluate(applicant, { national_id: id }, now).decision).toBe('incomplete');
  });
  it('never verifies with a malformed ID number', () => {
    expect(evaluate(applicant, { national_id: { ...id, id_number: f('1234') }, utility_bill: bill }, now).decision).toBe('needs_review');
  });
});

describe('nameSimilarity', () => {
  it('tolerates order and omitted middle names', () => {
    expect(nameSimilarity('OBI, Amaka Grace', 'Amaka Grace Obi')).toBe(1);
    expect(nameSimilarity('Amaka Obi', 'Amaka Grace Obi')).toBeGreaterThanOrEqual(0.9);
  });
  it('does not match a different first name with the same surname', () => {
    expect(nameSimilarity('Segun Adeyemi', 'Funke Adeyemi')).toBeLessThan(0.8);
  });
});
