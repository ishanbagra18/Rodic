import { logger } from '../config/logger';
import { pool } from './pool';
import { resetAndSeed } from './seed';

resetAndSeed()
  .then(() => {
    logger.info('Demo database reset & re-seed completed');
    return pool.end();
  })
  .catch((err) => {
    logger.error({ err }, 'Demo database reset failed');
    process.exit(1);
  });

