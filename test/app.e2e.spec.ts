import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

process.env.DB_TYPE = 'sqlite';
process.env.DB_PATH = ':memory:';
process.env.EXTRACTOR = 'mock';
process.env.OPERATOR_API_KEY = 'test-key';
process.env.KYC_NOW = '2026-12-01';

describe('KYC pipeline (e2e)', () => {
  let app: INestApplication;
  const api = (m: 'get' | 'post', path: string, who = 'compliance.officer') =>
    request(app.getHttpServer())[m](path).set('x-api-key', 'test-key').set('x-operator-id', who);
  const ID = 'Name: OBI, Amaka Grace\nNIN: 12345678901\nDate of Birth: 12/04/1990\nExpiry: 2031-01-01';
  const BILL = 'Account Name: Segun Obi\nService Address: 14 Allen Ave, Ikeja, Lagos\nBill Date: 2026-11-05\nProvider: Sample';

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await app.init();
  });
  afterAll(() => app.close());

  it('requires an API key', () => request(app.getHttpServer()).get('/review-queue').expect(401));

  it('extracts, masks PII, routes to review, and lets a reviewer correct and approve', async () => {
    const c = (await api('post', '/cases').send({ type: 'individual', fullName: 'Amaka Grace Obi', address: '14 Allen Avenue, Ikeja, Lagos' }).expect(201)).body;
    const idRes = (await api('post', `/cases/${c.id}/documents`).send({ docType: 'national_id', mimeType: 'text/plain', content: ID }).expect(201)).body;
    expect(idRes.document.fields.id_number.value).toBe('*******8901');
    expect(JSON.stringify(idRes)).not.toContain('12345678901');
    expect(idRes.case.status).toBe('incomplete');

    const billRes = (await api('post', `/cases/${c.id}/documents`).send({ docType: 'utility_bill', mimeType: 'text/plain', content: BILL }).expect(201)).body;
    expect(billRes.case.status).toBe('needs_review'); // bill is in a family member's name

    const again = (await api('post', `/cases/${c.id}/documents`).send({ docType: 'utility_bill', mimeType: 'text/plain', content: BILL }).expect(201)).body;
    expect(again.deduplicated).toBe(true);

    const queue = (await api('get', '/review-queue').expect(200)).body;
    expect(queue.map((q: any) => q.id)).toContain(c.id);

    const reviewed = (await api('post', `/cases/${c.id}/review`).send({ decision: 'approve', note: 'Bill holder is spouse; marriage certificate sighted.', corrections: [{ documentId: billRes.document.id, fields: { account_holder: 'Amaka Obi' } }] }).expect(201)).body;
    expect(reviewed).toMatchObject({ status: 'approved', reviewer: 'compliance.officer' });

    const detail = (await api('get', `/cases/${c.id}`).expect(200)).body;
    expect(detail.audit.map((a: any) => a.action)).toEqual(expect.arrayContaining(['case.created', 'document.extracted', 'case.approved']));
  });

  it('blocks approval while a hard rule fails', async () => {
    const c = (await api('post', '/cases').send({ type: 'individual', fullName: 'Bayo Ade', address: '2 Herbert Macaulay Way, Yaba' }).expect(201)).body;
    await api('post', `/cases/${c.id}/documents`).send({ docType: 'national_id', mimeType: 'text/plain', content: 'Name: ADE, Bayo\nNIN: 22345678901\nDate of Birth: 01/01/1985\nExpiry: 2024-06-30' }).expect(201);
    await api('post', `/cases/${c.id}/documents`).send({ docType: 'utility_bill', mimeType: 'text/plain', content: 'Account Name: Bayo Ade\nService Address: 2 Herbert Macaulay Way, Yaba\nBill Date: 2026-11-20\nProvider: X' }).expect(201);
    const res = await api('post', `/cases/${c.id}/review`).send({ decision: 'approve', note: 'looks fine' }).expect(409);
    expect(res.body.message).toMatch(/expired/);
  });

  it('validates input', async () => {
    await api('post', '/cases').send({ type: 'business', fullName: 'X', address: 'Y' }).expect(400);
    await api('post', '/cases').send({ type: 'alien', fullName: 'X', address: 'Y' }).expect(400);
  });

  it('reports straight-through and correction rates', async () => {
    const m = (await api('get', '/metrics').expect(200)).body;
    expect(m.cases).toBeGreaterThan(0);
    expect(m).toHaveProperty('reviewerCorrectionRate');
  });
});
