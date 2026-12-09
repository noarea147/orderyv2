/**
 * CLI for the Docker-free local PostgreSQL.
 *
 *   tsx scripts/local-pg.ts run      start (if needed) and stay in the foreground; Ctrl+C stops it
 *   tsx scripts/local-pg.ts start    start detached and return once the server is ready
 *   tsx scripts/local-pg.ts stop     stop the embedded cluster
 *   tsx scripts/local-pg.ts status   print what is listening
 */
import {
  databaseUrl,
  localPostgresStatus,
  redactUrl,
  startLocalPostgres,
  stopLocalPostgres,
} from './pg-lib';

const log = (msg: string): void => console.info(`[db:local] ${msg}`);

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'run';
  switch (command) {
    case 'start': {
      const result = await startLocalPostgres({ log });
      if (result === 'already_running') log(`already running — ${redactUrl(databaseUrl())}`);
      return;
    }
    case 'stop': {
      log((await stopLocalPostgres()) ? 'stopped' : 'not running');
      return;
    }
    case 'status': {
      const status = await localPostgresStatus();
      log(`url        ${redactUrl(status.url)}`);
      log(`reachable  ${status.reachable ? 'yes' : 'no'}`);
      log(`embedded   ${status.embeddedPid ? `running (pid ${status.embeddedPid})` : 'stopped'}`);
      log(`data dir   ${status.dataDir}`);
      return;
    }
    case 'run': {
      const result = await startLocalPostgres({ log });
      if (result === 'already_running') {
        log(`already running — ${redactUrl(databaseUrl())}`);
        return;
      }
      log('press Ctrl+C to stop');
      let stopping = false;
      const shutdown = (): void => {
        if (stopping) return;
        stopping = true;
        log('stopping…');
        stopLocalPostgres()
          .catch((err: unknown) => console.error(err))
          .finally(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      process.on('SIGBREAK', shutdown);
      // Keep the process alive; exit if the server disappears (e.g. `db:local:stop` elsewhere).
      setInterval(() => {
        void localPostgresStatus().then((s) => {
          if (!s.embeddedPid && !stopping) {
            log('server is no longer running');
            process.exit(0);
          }
        });
      }, 5000);
      return;
    }
    default:
      console.error(`Unknown command "${command}". Use: run | start | stop | status`);
      process.exit(2);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
