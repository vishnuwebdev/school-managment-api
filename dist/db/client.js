import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import * as schema from './schema/index.js';
export function createDatabase(url, opts = {}) {
    const pool = mysql.createPool({
        uri: url,
        connectionLimit: opts.connectionLimit ?? 10,
        timezone: 'Z', // store and read all DATETIMEs as UTC
        dateStrings: false,
        supportBigNumbers: true,
    });
    // The driver reads/writes DATETIME as UTC ('Z'), so the server must stamp defaults such as
    // CURRENT_TIMESTAMP in UTC too; a MySQL on an India machine would otherwise store them 5h30 ahead.
    pool.pool.on('connection', (conn) => {
        conn.query("SET time_zone = '+00:00'");
    });
    const db = drizzle(pool, { schema, mode: 'default' });
    return { db, pool };
}
export { schema };
