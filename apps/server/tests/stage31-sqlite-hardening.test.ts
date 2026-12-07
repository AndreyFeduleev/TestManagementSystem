import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { createBackupArchive } from '../src/services/backupService.js';

describe('Stage 31: Production SQLite Hardening & Online Backup', () => {
  it('applies production PRAGMAs on file-backed SQLite and creates a valid ZIP backup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testfed-sqlite-hardening-'));
    const dbPath = path.join(tmpDir, 'tms.db');
    const config = loadConfig({
      DATA_DIR: tmpDir,
      DATABASE_URL: `sqlite:${dbPath}`,
    });
    const dbHandle = createDatabase(config);

    try {
      await runMigrations(dbHandle.db);

      expect(dbHandle.dialect).toBe('sqlite');
      expect(dbHandle.sqlite).toBeDefined();

      const sqlite = dbHandle.sqlite!;
      expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(10000);
      expect(String(sqlite.pragma('journal_mode', { simple: true })).toLowerCase()).toBe('wal');
      expect(sqlite.pragma('synchronous', { simple: true })).toBe(1);
      expect(sqlite.pragma('cache_size', { simple: true })).toBe(-64000);
      expect(sqlite.pragma('temp_store', { simple: true })).toBe(2);

      const { filename, buffer } = await createBackupArchive(dbHandle, config);
      expect(filename).toMatch(/^testfed-backup-.*\.zip$/);
      expect(buffer.length).toBeGreaterThan(0);
    } finally {
      await dbHandle.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
