import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { Redis } from 'ioredis';
import mysql from 'mysql2/promise';
import { createDatabase } from '../src/db/client.js';
import { seedCatalog } from '../src/db/seed.js';

/** Fresh schema for every test run: drop, migrate, seed reference data. */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? 'mysql://sms:sms@localhost:3306/sms_test');
  const dbName = url.pathname.slice(1);
  const admin = await mysql.createConnection({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    // CI's MySQL 8.4 has no TLS; this first login fetches its RSA key and warms the auth cache,
    // so the pool and test connections after it log in without one. Test-only, never in src/.
    allowPublicKeyRetrieval: true,
  });
  await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``);
  // MariaDB (production) has no utf8mb4_0900_ai_ci; the tests run on either engine.
  const [[{ v }]] = (await admin.query('SELECT VERSION() AS v')) as unknown as [[{ v: string }]];
  const collation = /mariadb/i.test(v) ? 'utf8mb4_unicode_ci' : 'utf8mb4_0900_ai_ci';
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE ${collation}`);
  await admin.end();

  const { db, pool } = createDatabase(url.toString());
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
  await seedCatalog(db);
  await pool.end();

  const redis = new Redis(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15');
  await redis.flushdb();
  await redis.quit();
}
