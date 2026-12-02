import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { APP_VERSION } from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { exportProjectJson } from './formatsService.js';
import { buildZip, type ZipEntry } from './zipBuilder.js';

async function collectUploadFiles(uploadsRoot: string): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  let rootStat;
  try {
    rootStat = await fs.lstat(uploadsRoot);
  } catch {
    return entries;
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    return entries;
  }

  async function walk(dir: string) {
    const dirents = await fs.readdir(dir, { withFileTypes: true });
    for (const d of dirents) {
      if (d.isSymbolicLink()) continue;
      const fullPath = path.join(dir, d.name);
      if (d.isDirectory()) {
        await walk(fullPath);
      } else if (d.isFile()) {
        const rel = path.relative(uploadsRoot, fullPath).split(path.sep).join('/');
        const data = await fs.readFile(fullPath);
        entries.push({ name: `uploads/${rel}`, data });
      }
    }
  }

  await walk(uploadsRoot);
  return entries;
}

function formatBackupTimestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

/**
 * Creates a self-contained ZIP backup archive containing:
 * - `tms.db` (WAL-consistent snapshot via better-sqlite3 `.backup()` for file SQLite)
 *   OR `projects/<KEY>.json` exports (for `:memory:` or PostgreSQL)
 * - `uploads/...` (all attachments stored under `DATA_DIR/uploads`)
 * - `manifest.json`
 */
export async function createBackupArchive(
  dbHandle: DbHandle,
  config: AppConfig,
): Promise<{ filename: string; buffer: Buffer }> {
  const now = new Date();
  const entries: ZipEntry[] = [];

  if (
    dbHandle.dialect === 'sqlite' &&
    dbHandle.sqlite &&
    dbHandle.sqlitePath &&
    dbHandle.sqlitePath !== ':memory:'
  ) {
    const tmpFile = path.join(
      os.tmpdir(),
      `testfed-backup-${crypto.randomUUID()}.db`,
    );
    try {
      await dbHandle.sqlite.backup(tmpFile);
      const dbBuffer = await fs.readFile(tmpFile);
      entries.push({ name: 'tms.db', data: dbBuffer });
    } finally {
      await fs.rm(tmpFile, { force: true }).catch(() => {});
    }
  } else {
    const projects = await dbHandle.db
      .selectFrom('projects')
      .select(['id', 'key'])
      .orderBy('created_at', 'asc')
      .execute();

    for (const p of projects) {
      const { bundle } = await exportProjectJson(dbHandle.db, p.id, {});
      entries.push({
        name: `projects/${p.key}.json`,
        data: Buffer.from(JSON.stringify(bundle, null, 2), 'utf8'),
      });
    }
  }

  const uploadEntries = await collectUploadFiles(path.join(config.DATA_DIR, 'uploads'));
  entries.push(...uploadEntries);

  const manifest = {
    app: 'Testfed',
    version: APP_VERSION,
    createdAt: now.toISOString(),
    dialect: dbHandle.dialect,
    authMode: config.AUTH_MODE,
    files: entries.map((e) => ({ name: e.name, bytes: e.data.length })),
  };
  entries.unshift({
    name: 'manifest.json',
    data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
  });

  const buffer = buildZip(entries, now);
  const filename = `testfed-backup-${formatBackupTimestamp(now)}.zip`;
  return { filename, buffer };
}
