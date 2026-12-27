// India market (2026-12-22): the API sets the address country; a request can't change it.
import { describe, expect, it } from 'vitest';
import { CreateTeacherBody } from '../../src/modules/teachers/teachers.schemas.js';
import { inIndia } from '../../src/shared/address.js';

describe('addresses are in India', () => {
  it('any filled-in address gets IN, whatever was sent; an empty one is left alone', () => {
    expect(inIndia({ city: 'Pune', country: 'ZA' })).toEqual({ city: 'Pune', country: 'IN' });
    expect(inIndia({ line1: ' ', city: null })).toEqual({ line1: ' ', city: null });
    expect(inIndia(null)).toBeNull();
    expect(inIndia(undefined)).toBeUndefined();
  });

  it('the request schemas apply it', () => {
    const parsed = CreateTeacherBody.shape.address.parse({ city: 'Pune', country: 'ZA' });
    expect(parsed).toMatchObject({ city: 'Pune', country: 'IN' });
  });
});
