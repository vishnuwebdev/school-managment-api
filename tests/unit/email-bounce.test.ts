import { describe, expect, it } from 'vitest';
import { parseBounce } from '../../src/modules/email/bounces.js';

const DSN = [
  'From: Mail Delivery System <MAILER-DAEMON@smtp.hostinger.com>',
  'Message-ID: <bounce-123@smtp.hostinger.com>',
  'Subject: Undelivered Mail Returned to Sender',
  'Content-Type: multipart/report; report-type=delivery-status; boundary="B"',
  '',
  '--B',
  'Content-Type: text/plain',
  '',
  'This is the mail system. Your message could not be delivered.',
  '--B',
  'Content-Type: message/delivery-status',
  '',
  'Reporting-MTA: dns; smtp.hostinger.com',
  '',
  'Final-Recipient: rfc822; Parent.Wrong@Gmail.com',
  'Original-Recipient: rfc822;parent.wrong@gmail.com',
  'Action: failed',
  'Status: 5.1.1',
  'Diagnostic-Code: smtp; 550-5.1.1 The email account that you tried to reach does',
  "    not exist. Please try double-checking the recipient's email address",
  '--B',
  'Content-Type: text/rfc822-headers',
  '',
  'From: Green Valley School <info@school.in>',
  'Message-ID: <a1b2c3@school.in>',
  'Subject: Fee invoice',
  '--B--',
].join('\r\n');

describe('parseBounce', () => {
  it('reads the recipient, status, reason and the bounced email’s Message-ID', () => {
    expect(parseBounce(DSN)).toEqual({
      recipient: 'parent.wrong@gmail.com',
      originalMessageId: '<a1b2c3@school.in>',
      status: '5.1.1',
      action: 'failed',
      diagnostic:
        "550-5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient's email address",
    });
  });
  it('a delay notice is read as delayed (not a failure)', () => {
    const b = parseBounce(
      DSN.replace('Action: failed', 'Action: delayed').replace('Status: 5.1.1', 'Status: 4.4.1'),
    );
    expect([b?.action, b?.status]).toEqual(['delayed', '4.4.1']);
  });
  it('ignores ordinary email', () => {
    expect(
      parseBounce('From: parent@x.in\r\nSubject: Thanks\r\n\r\nThank you for the update.'),
    ).toBeNull();
  });
});
