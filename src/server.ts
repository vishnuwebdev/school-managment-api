import { createApp } from './app.js';
import { closeDeps, createDeps } from './bootstrap.js';
import type { Deps } from './container.js';
import { startInlineOutboxRelay } from './events/inline-relay.js';
import { buildServices } from './services.js';
import type { MonitoringRecorder } from './modules/monitoring/recorder.js';
import { HealthMonitor } from './modules/monitoring/health.js';

/** Server health (heartbeats, start / stop / crash, outages); set once the app exists. */
let health: HealthMonitor | null = null;

// Anything that kills the process is written to stderr first, so the host's runtime log
// shows why (a crash before listen() otherwise only shows up as a 503).
process.on('uncaughtException', (err) => {
  console.error('[api] uncaught exception:', err);
  // Keep the reason for Monitoring › Uptime (at most 2 s), then stop.
  void (health ? health.crashed(err) : Promise.resolve()).finally(() => process.exit(1));
});
process.on('unhandledRejection', (err) => {
  console.error('[api] unhandled promise rejection:', err);
  // Also show it on the Monitoring page (the process keeps running).
  const e = err instanceof Error ? err : new Error(String(err));
  monitoring()?.capture({
    kind: 'SERVER_ERROR',
    source: 'api',
    title: `Unhandled promise rejection: ${e.message.split('\n')[0]}`,
    place: 'Background',
    app: 'api',
    message: `${e.name}: ${e.message}`,
    stack: e.stack ?? null,
  });
});

let deps: Deps;
try {
  deps = createDeps();
} catch (err) {
  // Usually a missing or invalid environment variable (the message lists which).
  console.error(`[api] could not start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

// No Redis → no separate worker: the API sends outbox events (emails) itself.
const stopRelay = deps.redis ? null : startInlineOutboxRelay(deps);
const app = createApp(deps, buildServices(deps));
health = new HealthMonitor(deps, () => monitoring()?.takeCounts() ?? { requests: 0, errors: 0 });
void health.start();

function monitoring(): MonitoringRecorder | undefined {
  try {
    return (app.locals as { monitoring?: MonitoringRecorder }).monitoring;
  } catch {
    return undefined; // before the app exists
  }
}

// A numeric PORT listens on HOST (default 0.0.0.0); a socket/pipe path is used as given.
const { PORT, HOST } = deps.env;
const onListening = () => {
  deps.log.info({ port: PORT, host: typeof PORT === 'number' ? HOST : undefined }, 'API listening');
  console.log(`[api] listening on ${typeof PORT === 'number' ? `${HOST}:${PORT}` : PORT}`);
};
const server =
  typeof PORT === 'number' ? app.listen(PORT, HOST, onListening) : app.listen(PORT, onListening);
server.on('error', (err) => {
  console.error(`[api] could not listen on ${String(PORT)}:`, err);
  process.exit(1);
});

/** Graceful shutdown: stop accepting, finish in-flight requests, close pools. */
let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  deps.log.info({ signal }, 'shutting down');
  const force = setTimeout(() => process.exit(1), 15_000).unref();
  // Say why we stop first, so the next start can explain the gap (Monitoring › Uptime).
  await health?.stopped(signal);
  server.close(async () => {
    await stopRelay?.();
    await monitoring()?.stop();
    await closeDeps(deps);
    clearTimeout(force);
    process.exit(0);
  });
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
