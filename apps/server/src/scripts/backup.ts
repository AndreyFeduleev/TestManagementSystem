import fs from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { createDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';
import { createBackupArchive, runScheduledBackupAndRotate } from '../services/backupService.js';

async function main() {
  const config = loadConfig();
  const dbHandle = createDatabase(config);
  try {
    await runMigrations(dbHandle.db);
    const args = process.argv.slice(2);
    if (args.includes('--rotate')) {
      const res = await runScheduledBackupAndRotate(dbHandle, config);
      const kb = (res.bytes / 1024).toFixed(1);
      console.log(`Backup created: ${res.filePath} (${kb} KB)`);
      if (res.deletedFiles.length > 0) {
        console.log(`Rotated old backups: ${res.deletedFiles.join(', ')}`);
      }
      return;
    }

    const { filename, buffer } = await createBackupArchive(dbHandle, config);

    const argPath = args[0];
    const targetPath = argPath
      ? path.resolve(argPath)
      : path.resolve(process.cwd(), 'backups', filename);

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);

    const kb = (buffer.length / 1024).toFixed(1);
    console.log(`Backup created: ${targetPath} (${kb} KB)`);
  } finally {
    await dbHandle.close();
  }
}

main().catch((err) => {
  console.error('Backup failed:', err);
  process.exit(1);
});
