import 'dotenv/config';
import { buildApp } from './app.js';
import { assertSafeProductionConfig, loadConfig } from './config.js';
import { createDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { startBackupScheduler } from './services/backupService.js';

async function main(): Promise<void> {
  const config = loadConfig();
  assertSafeProductionConfig(config);
  const dbHandle = createDatabase(config);
  await runMigrations(dbHandle.db);

  const app = await buildApp({ config, dbHandle, logger: true });
  const stopBackupScheduler = startBackupScheduler(dbHandle, config, app.log);

  const shutdown = async () => {
    stopBackupScheduler();
    await app.close();
    await dbHandle.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: config.HOST });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
