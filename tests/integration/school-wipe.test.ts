import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../helpers.js';

const year = (c: string) => ({
  code: c,
  name: c,
  start_date: '2026-04-01',
  end_date: '2027-03-31',
});

describe('wiping a school back to "just set up" (testing)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness({ env: { ALLOW_SCHOOL_WIPE: 'true' } });
  });
  afterAll(() => h.close());

  it('empties only that school, keeps the school and its admin login, and needs the code typed', async () => {
    const A = await h.provisionSchool();
    const B = await h.provisionSchool();
    expect((await A.admin.api.post('/academic-years', year('WIPE-A'))).status).toBe(201);
    expect((await B.admin.api.post('/academic-years', year('WIPE-B'))).status).toBe(201);

    expect((await A.root.get('/platform/school-wipe')).body.data.allowed).toBe(true);
    const wrong = await A.root.post(`/platform/tenants/${A.tenantId}/wipe-data`, {
      confirm_code: 'nope',
    });
    expect(wrong.status).toBe(422);

    const ok = await A.root.post(`/platform/tenants/${A.tenantId}/wipe-data`, {
      confirm_code: A.code,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.data.deleted.academic_years).toBe(1);

    // The school admin is still signed in and the school is empty; the other school is untouched.
    const a = await A.admin.api.get('/academic-years');
    expect(a.status).toBe(200);
    expect(a.body.data).toHaveLength(0);
    expect((await B.admin.api.get('/academic-years')).body.data).toHaveLength(1);
    expect((await A.root.get(`/platform/tenants/${A.tenantId}`)).body.data.status).toBe('ACTIVE');
  });
});

describe('wiping is off unless the server allows it', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(() => h.close());

  it('is refused', async () => {
    const A = await h.provisionSchool();
    expect((await A.root.get('/platform/school-wipe')).body.data.allowed).toBe(false);
    const r = await A.root.post(`/platform/tenants/${A.tenantId}/wipe-data`, {
      confirm_code: A.code,
    });
    expect(r.status).toBe(422);
  });
});
