import { describe, expect, it } from 'vitest';
import { classifySmtpError, MailError } from '../../src/infrastructure/mail/smtp.js';

describe('classifySmtpError', () => {
  const c = (e: unknown) => {
    const r = classifySmtpError(e);
    return [r.code, r.retryable];
  };
  it('bad login', () => expect(c({ code: 'EAUTH' })).toEqual(['AUTH_FAILED', false]));
  it('server unreachable', () => {
    for (const code of ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET'])
      expect(c({ code })).toEqual(['SERVER_UNREACHABLE', true]);
  });
  it('recipient refused keeps the server reply', () => {
    const r = classifySmtpError({ responseCode: 550, response: '550 5.1.1 User unknown' });
    expect([r.code, r.retryable]).toEqual(['RECIPIENT_REJECTED', false]);
    expect(r.detail).toContain('User unknown');
  });
  it('temporary reject', () =>
    expect(c({ responseCode: 451 })).toEqual(['TEMPORARY_REJECT', true]));
  it('bad address', () => expect(c({ code: 'EENVELOPE' })).toEqual(['INVALID_ADDRESS', false]));
  // nodemailer reports a refused RCPT as EENVELOPE with the server's 5xx reply.
  it('refused at RCPT is a rejected recipient, not a bad address', () =>
    expect(c({ code: 'EENVELOPE', responseCode: 550, response: '550 5.1.1 User unknown' })).toEqual(
      ['RECIPIENT_REJECTED', false],
    ));
  it('a temporary RCPT refusal is retryable', () =>
    expect(c({ code: 'EENVELOPE', responseCode: 452 })).toEqual(['TEMPORARY_REJECT', true]));
  it('anything else', () => expect(c(new Error('x'))).toEqual(['OTHER', true]));
  it('a MailError passes through', () => {
    const e = new MailError('MAIL_NOT_SET_UP', 'not configured', true);
    expect(classifySmtpError(e)).toBe(e);
  });
});
