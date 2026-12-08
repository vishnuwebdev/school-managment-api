import { afterAll, describe, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { createDatabase } from '../../src/db/client.js';

/**
 * A MySQL server running in India time must not shift database-stamped times (CURRENT_TIMESTAMP
 * defaults) by 5h30: every connection works in UTC, like the driver.
 */
const url = process.env.DATABASE_URL!;

describe('database time zone', () => {
  let restore: string | null = null;
  afterAll(async () => {
    if (restore === null) return;
    const c = await mysql.createConnection(url);
    await c.query('SET GLOBAL time_zone = ?', [restore]);
    await c.end();
  });

  it('CURRENT_TIMESTAMP comes back as the real time even when the server is in IST', async () => {
    const c = await mysql.createConnection(url);
    const [[row]] = (await c.query('SELECT @@global.time_zone AS tz')) as unknown as [
      [{ tz: string }],
    ];
    restore = row.tz;
    await c.query("SET GLOBAL time_zone = '+05:30'");
    await c.end();

    const { pool } = createDatabase(url);
    const [[now]] = (await pool.query('SELECT CURRENT_TIMESTAMP(3) AS t')) as unknown as [
      [{ t: Date }],
    ];
    await pool.end();
    expect(Math.abs(now.t.getTime() - Date.now())).toBeLessThan(60_000);
  });
});
