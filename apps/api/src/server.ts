import { buildApp } from './app';
import { purgeExpiredSessions } from './auth/session';
import { config } from './config';
import { logger } from './lib/logger';

async function main() {
  const app = await buildApp();
  try {
    await app.listen({ port: config.PORT, host: config.HOST });
  } catch (error) {
    logger.fatal({ err: error }, 'failed to start server');
    process.exit(1);
  }

  const cleanupTimer = setInterval(
    () => {
      void purgeExpiredSessions().catch((error) =>
        logger.error({ err: error }, 'failed to purge expired sessions'),
      );
    },
    24 * 60 * 60 * 1000,
  );
  cleanupTimer.unref();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void main();
