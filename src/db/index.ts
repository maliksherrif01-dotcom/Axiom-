import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err: any) => {
      const code = String(err?.code || '');
      const msg = String(err?.message || err || '');
      const isExpectedIdleClose =
        code === '57P01' ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === 'EPIPE' ||
        /Connection terminated unexpectedly|terminating connection|socket hang up/i.test(msg);

      if (isExpectedIdleClose) {
        // Cloud SQL scale-to-zero or proxy closed an idle socket; pg.Pool evicts it and reconnects automatically.
        console.warn(`[DB] Idle pool connection closed and will reconnect on next query (${code || msg})`);
        return;
      }
      console.error('[DB] Unexpected error on idle SQL pool client:', msg);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
