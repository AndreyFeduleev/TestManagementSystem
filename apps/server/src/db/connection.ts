import fs from 'node:fs';
import path from 'node:path';
import DatabaseConstructor from 'better-sqlite3';
import { Kysely, PostgresDialect, SqliteDialect } from 'kysely';
import { Pool } from 'pg';
import type { DbDialect } from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { Database } from './types.js';

export interface DbHandle {
  db: Kysely<Database>;
  dialect: DbDialect;
  sqlite?: DatabaseConstructor.Database;
  sqlitePath?: string;
  close: () => Promise<void>;
}

export function createDatabase(config: AppConfig): DbHandle {
  const url = config.DATABASE_URL.trim();

  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    const pool = new Pool({ connectionString: url });
    const db = new Kysely<Database>({
      dialect: new PostgresDialect({ pool }),
    });

    return {
      db,
      dialect: 'postgres',
      close: async () => {
        await db.destroy();
      },
    };
  }

  let sqlitePath: string;
  if (url === ':memory:') {
    sqlitePath = ':memory:';
  } else if (url.startsWith('sqlite:')) {
    sqlitePath = url.slice('sqlite:'.length) || path.join(config.DATA_DIR, 'tms.db');
  } else {
    sqlitePath = path.join(config.DATA_DIR, 'tms.db');
  }

  if (sqlitePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true });
  }

  const sqlite = new DatabaseConstructor(sqlitePath);
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 10000');
  sqlite.pragma('temp_store = MEMORY');
  if (sqlitePath !== ':memory:') {
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('synchronous = NORMAL');
    sqlite.pragma('cache_size = -64000');
    sqlite.pragma('mmap_size = 268435456');
  }

  const db = new Kysely<Database>({
    dialect: new SqliteDialect({ database: sqlite }),
  });

  return {
    db,
    dialect: 'sqlite',
    sqlite,
    sqlitePath,
    close: async () => {
      if (sqlitePath !== ':memory:') {
        try {
          sqlite.pragma('optimize');
        } catch {
          // ignore if database is already closing
        }
      }
      await db.destroy();
    },
  };
}
