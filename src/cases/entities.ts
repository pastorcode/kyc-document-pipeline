import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Applicant, Decision, RuleResult } from '../rules/rules.engine';
import type { DocType, Extraction } from '../extraction/schemas';

export type CaseStatus = Decision | 'approved' | 'declined';

@Entity('kyc_cases')
export class KycCase {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'simple-json' }) applicant: Applicant;
  @Index() @Column({ type: 'varchar', default: 'incomplete' }) status: CaseStatus;
  @Column({ type: 'simple-json', nullable: true }) ruleResults: RuleResult[] | null;
  @Column({ type: 'varchar', nullable: true }) reviewer: string | null;
  @Column({ type: 'text', nullable: true }) reviewNote: string | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}

@Entity('kyc_documents')
export class KycDocument {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column() caseId: string;
  @Column() docType: DocType;
  @Column() mimeType: string;
  /** Only a hash of the file is kept; the file itself is not stored by this service. */
  @Index() @Column() contentSha256: string;
  @Column({ type: 'simple-json' }) fields: Extraction; // PII masked
  @Column({ type: 'varchar', nullable: true }) idNumberHash: string | null; // for duplicate-identity detection
  @Column() extractor: string;
  @Column({ type: 'int' }) latencyMs: number;
  @Column({ type: 'int' }) tokens: number;
  @Column({ type: 'simple-json', nullable: true }) corrections: Record<string, string> | null;
  @CreateDateColumn() createdAt: Date;
}

@Entity('kyc_audit')
export class AuditEntry {
  @PrimaryGeneratedColumn('increment') id: number;
  @Index() @Column() caseId: string;
  @Column() actor: string;
  @Column() action: string;
  @Column({ type: 'simple-json', nullable: true }) data: unknown;
  @CreateDateColumn() at: Date;
}

export const ENTITIES = [KycCase, KycDocument, AuditEntry];
