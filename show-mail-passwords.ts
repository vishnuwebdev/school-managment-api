// One-off: prints the SMTP details saved in the LOCAL database, with passwords decrypted.
// Run: npx tsx show-mail-passwords.ts   — then delete this file. Never commit it.
import 'dotenv/config';
import mysql from 'mysql2/promise';
import { decryptSecret } from './src/shared/crypto.js';

const key = process.env.DATA_ENCRYPTION_KEY ?? process.env.JWT_SECRET!; // same key the API uses
const dec = (v?: string | null) => {
  if (!v) return '(none saved)';
  try { return decryptSecret(v, key); } catch { return '(cannot decrypt: different DATA_ENCRYPTION_KEY)'; }
};
const conn = await mysql.createConnection(process.env.DATABASE_URL!);
const [rows] = await conn.query<any[]>(
  "SELECT setting_key, value FROM platform_settings WHERE setting_key = 'mail' OR setting_key LIKE 'mail:%'",
);
if (!rows.length) console.log('No mail settings saved in this database.');
for (const r of rows) {
  const s = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
  console.log(`\n=== ${r.setting_key === 'mail' ? 'Agency (shared) mail server' : 'School ' + r.setting_key.slice(5)} ===`);
  console.log(`Host: ${s.smtp?.host}   Port: ${s.smtp?.port}   Security: ${s.smtp?.secure}`);
  console.log(`Username: ${s.smtp?.user}`);
  console.log(`Password: ${dec(s.smtp?.password_enc)}`);
  if (s.imap) console.log(`Bounce inbox (IMAP): ${s.imap.enabled ? 'on' : 'off'}  ${s.imap.host}:${s.imap.port}`);
  for (const [kind, x] of Object.entries<any>(s.senders ?? {})) {
    console.log(`  Sender ${kind}: ${x.name} <${x.email}>${x.reply_to ? '  reply-to ' + x.reply_to : ''}`);
    if (x.user) console.log(`    own login: ${x.user} / ${dec(x.password_enc)}`);
  }
}
await conn.end();
