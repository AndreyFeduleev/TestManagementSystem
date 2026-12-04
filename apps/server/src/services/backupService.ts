import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { APP_VERSION } from '@testfed/shared';

const execFileAsync = promisify(execFile);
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
  now: Date = new Date(),
): Promise<{ filename: string; buffer: Buffer }> {
  const entries: ZipEntry[] = [];
  let pgDumpIncluded = false;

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
    if (dbHandle.dialect === 'postgres' && config.DATABASE_URL) {
      try {
        const { stdout } = await execFileAsync(
          'pg_dump',
          ['--no-owner', '--no-privileges', config.DATABASE_URL],
          { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
        );
        if (stdout && stdout.length > 0) {
          entries.push({ name: 'database.sql', data: stdout });
          pgDumpIncluded = true;
        }
      } catch {
        // pg_dump may not be installed locally; JSON exports below still succeed
      }
    }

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
    pgDumpIncluded,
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

export async function runScheduledBackupAndRotate(
  dbHandle: DbHandle,
  config: AppConfig,
  opts?: { backupDir?: string; retentionCount?: number; now?: Date },
): Promise<{
  filePath: string;
  filename: string;
  bytes: number;
  deletedFiles: string[];
}> {
  const dir = path.resolve(
    opts?.backupDir || config.BACKUP_DIR || path.join(config.DATA_DIR, 'backups'),
  );
  const retention = Math.max(1, opts?.retentionCount ?? config.BACKUP_RETENTION_COUNT ?? 14);
  const now = opts?.now ?? new Date();

  await fs.mkdir(dir, { recursive: true });
  const { filename: baseName, buffer } = await createBackupArchive(dbHandle, config, now);

  let filename = baseName;
  let filePath = path.join(dir, filename);
  try {
    await fs.access(filePath);
    const suffix = crypto.randomBytes(2).toString('hex');
    filename = baseName.replace(/\.zip$/i, `-${suffix}.zip`);
    filePath = path.join(dir, filename);
  } catch {
    // file does not exist yet
  }

  await fs.writeFile(filePath, buffer);

  const allFiles = (await fs.readdir(dir))
    .filter((f) => /^testfed-backup-.*\.zip$/i.test(f))
    .sort((a, b) => b.localeCompare(a));

  const deletedFiles: string[] = [];
  for (const oldFile of allFiles.slice(retention)) {
    await fs.rm(path.join(dir, oldFile), { force: true });
    deletedFiles.push(oldFile);
  }

  return { filePath, filename, bytes: buffer.length, deletedFiles };
}

export function startBackupScheduler(
  dbHandle: DbHandle,
  config: AppConfig,
  logger?: { info: (obj: unknown, msg?: string) => void; error: (obj: unknown, msg?: string) => void },
): () => void {
  if (!config.BACKUP_SCHEDULE_HOURS || config.BACKUP_SCHEDULE_HOURS <= 0) {
    return () => {};
  }

  const intervalMs = config.BACKUP_SCHEDULE_HOURS * 3600 * 1000;
  const timer = setInterval(() => {
    void runScheduledBackupAndRotate(dbHandle, config)
      .then((res) => {
        logger?.info(
          { filename: res.filename, bytes: res.bytes, rotated: res.deletedFiles.length },
          'Scheduled backup completed',
        );
      })
      .catch((err) => {
        logger?.error(err, 'Scheduled backup failed');
      });
  }, intervalMs);

  timer.unref();
  return () => clearInterval(timer);
}
