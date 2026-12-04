import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { AuditEntry, KycCase, KycDocument } from './entities';
import { EXTRACTOR, Extraction, ExtractionInput, Extractor, DocType } from '../extraction/schemas';
import { Applicant, evaluate } from '../rules/rules.engine';
import { piiHash, protect, sha256 } from '../common/pii';

const MAX_BYTES = 8 * 1024 * 1024;

@Injectable()
export class CasesService {
  constructor(
    @Inject(EXTRACTOR) private readonly extractor: Extractor,
    @InjectRepository(KycCase) private readonly cases: Repository<KycCase>,
    @InjectRepository(KycDocument) private readonly docs: Repository<KycDocument>,
    @InjectRepository(AuditEntry) private readonly audit: Repository<AuditEntry>,
  ) {}

  private log(caseId: string, actor: string, action: string, data?: unknown) {
    return this.audit.save(this.audit.create({ caseId, actor, action, data: data ?? null }));
  }

  async create(applicant: Applicant) {
    if (applicant.type === 'business' && !applicant.businessName) throw new BadRequestException('businessName is required for business applicants');
    const c = await this.cases.save(this.cases.create({ applicant }));
    await this.log(c.id, 'api', 'case.created', { type: applicant.type });
    return c;
  }

  async get(id: string) {
    const c = await this.cases.findOne({ where: { id } });
    if (!c) throw new NotFoundException();
    const [documents, audit] = await Promise.all([this.docs.find({ where: { caseId: id }, order: { createdAt: 'ASC' } }), this.audit.find({ where: { caseId: id }, order: { id: 'ASC' } })]);
    return { case: c, documents, audit };
  }

  async addDocument(caseId: string, input: ExtractionInput) {
    const c = await this.cases.findOne({ where: { id: caseId } });
    if (!c) throw new NotFoundException();
    if (['approved', 'declined'].includes(c.status)) throw new ConflictException(`Case is ${c.status}`);
    const bytes = input.mimeType === 'text/plain' ? Buffer.byteLength(input.content) : Math.floor((input.content.length * 3) / 4);
    if (bytes > MAX_BYTES) throw new PayloadTooLargeException('Document exceeds 8 MB');

    const hash = sha256(input.content);
    const dup = await this.docs.findOne({ where: { caseId, contentSha256: hash } });
    if (dup) return { document: dup, case: c, deduplicated: true };

    const t0 = Date.now();
    let out;
    try {
      out = await this.extractor.extract(input);
    } catch (e: any) {
      await this.log(caseId, 'system', 'extraction.failed', { docType: input.docType, error: e.message });
      throw new BadRequestException(`Extraction failed: ${e.message}`);
    }
    const rawId = input.docType === 'national_id' ? out.fields.id_number?.value : null;
    const doc = await this.docs.save(this.docs.create({
      caseId, docType: input.docType, mimeType: input.mimeType, contentSha256: hash,
      fields: protect(input.docType, out.fields), idNumberHash: rawId ? piiHash(rawId) : null,
      extractor: this.extractor.name, latencyMs: Date.now() - t0, tokens: out.inputTokens + out.outputTokens,
    }));
    await this.log(caseId, 'system', 'document.extracted', { documentId: doc.id, docType: doc.docType, extractor: doc.extractor });
    return { document: doc, case: await this.reevaluate(c), deduplicated: false };
  }

  /** Re-runs the rules over the latest document of each type. */
  async reevaluate(c: KycCase) {
    const all = await this.docs.find({ where: { caseId: c.id }, order: { createdAt: 'ASC' } });
    const latest: Partial<Record<DocType, Extraction>> = {};
    for (const d of all) latest[d.docType] = this.applyCorrections(d);
    const { decision, results } = evaluate(c.applicant, latest);

    // The same national ID on another open or approved case is a classic synthetic-identity signal.
    const idDoc = [...all].reverse().find((d) => d.docType === 'national_id' && d.idNumberHash);
    if (idDoc) {
      const reused = await this.docs.count({ where: { idNumberHash: idDoc.idNumberHash!, caseId: Not(c.id) } });
      results.push({ rule: 'id_not_reused', docType: 'national_id', outcome: reused ? 'review' : 'pass', message: reused ? `ID number appears on ${reused} other case(s)` : 'ID number unique' });
    }
    const final = decision === 'verified' && results.some((r) => r.outcome === 'review') ? 'needs_review' : decision;
    const before = c.status;
    Object.assign(c, { status: final, ruleResults: results });
    await this.cases.save(c);
    if (before !== final) await this.log(c.id, 'rules', 'case.status_changed', { from: before, to: final });
    return c;
  }

  private applyCorrections(d: KycDocument): Extraction {
    if (!d.corrections) return d.fields;
    const f = { ...d.fields };
    for (const [k, v] of Object.entries(d.corrections)) f[k] = { value: v, confidence: 1 };
    return f;
  }

  queue() {
    return this.cases.find({ where: [{ status: 'needs_review' }, { status: 'rejected' }], order: { updatedAt: 'ASC' } });
  }

  async review(caseId: string, reviewer: string, decision: 'approve' | 'decline', note: string, corrections?: { documentId: string; fields: Record<string, string> }[]) {
    if (!reviewer) throw new BadRequestException('Reviewer is required');
    const c = await this.cases.findOne({ where: { id: caseId } });
    if (!c) throw new NotFoundException();
    if (!['needs_review', 'rejected', 'verified'].includes(c.status)) throw new ConflictException(`Case is ${c.status}`);

    // Reviewer corrections are stored (not overwritten) so they can feed evals and prompt tuning.
    for (const corr of corrections ?? []) {
      const d = await this.docs.findOne({ where: { id: corr.documentId, caseId } });
      if (!d) throw new BadRequestException(`Unknown document ${corr.documentId}`);
      d.corrections = { ...(d.corrections ?? {}), ...corr.fields };
      await this.docs.save(d);
    }
    if (decision === 'approve') {
      await this.reevaluate(c);
      const hardFail = c.ruleResults?.find((r) => r.outcome === 'fail');
      if (hardFail) throw new ConflictException(`Cannot approve: ${hardFail.message}. Request a new document.`);
    }
    Object.assign(c, { status: decision === 'approve' ? 'approved' : 'declined', reviewer, reviewNote: note });
    await this.cases.save(c);
    await this.log(caseId, reviewer, `case.${c.status}`, { note, corrected: (corrections ?? []).map((x) => Object.keys(x.fields)).flat() });
    return c;
  }

  async metrics() {
    const [cases, docs] = await Promise.all([this.cases.find(), this.docs.find()]);
    const count = (s: string) => cases.filter((c) => c.status === s).length;
    const corrected = docs.filter((d) => d.corrections && Object.keys(d.corrections).length).length;
    return {
      cases: cases.length,
      byStatus: Object.fromEntries(['incomplete', 'verified', 'needs_review', 'rejected', 'approved', 'declined'].map((s) => [s, count(s)])),
      documents: docs.length,
      straightThroughRate: cases.length ? Number((count('verified') / cases.length).toFixed(2)) : 0,
      reviewerCorrectionRate: docs.length ? Number((corrected / docs.length).toFixed(2)) : 0,
      avgExtractionMs: docs.length ? Math.round(docs.reduce((a, d) => a + d.latencyMs, 0) / docs.length) : 0,
      totalTokens: docs.reduce((a, d) => a + d.tokens, 0),
    };
  }
}
