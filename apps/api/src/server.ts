import { createApiBootstrap, type ApiBootstrap } from './bootstrap';

let bootstrap: ApiBootstrap | undefined;
let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  try {
    await bootstrap?.close();
  } catch {
    // Keep shutdown diagnostics free of driver details and connection secrets.
    console.error('PulseBoard API failed to shut down cleanly.');
    process.exitCode = 1;
  }
}

process.once('SIGTERM', () => {
  void shutdown();
});
process.once('SIGINT', () => {
  void shutdown();
});

try {
  bootstrap = createApiBootstrap();
  await bootstrap.app.listen({ host: bootstrap.config.host, port: bootstrap.config.port });
} catch {
  // Keep startup diagnostics free of environment values and potential secrets.
  console.error('PulseBoard API failed to start.');
  process.exitCode = 1;
  await shutdown();
}
