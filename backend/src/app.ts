import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { openApiSpec } from './config/openapi';
import { pool } from './db/pool';
import { errorHandler } from './middleware/errorHandler';
import attachmentRoutes from './routes/attachmentRoutes';
import auditRoutes from './routes/auditRoutes';
import authRoutes from './routes/authRoutes';
import devRoutes from './routes/devRoutes';
import eventsRoutes from './routes/eventsRoutes';
import layerRoutes from './routes/layerRoutes';
import notificationRoutes from './routes/notificationRoutes';
import packageRoutes from './routes/packageRoutes';
import rfiRoutes from './routes/rfiRoutes';
import userRoutes from './routes/userRoutes';

export function createApp(): express.Express {
  const app = express();

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: env.NODE_ENV !== 'test',
    }),
  );

  const healthHandler: express.RequestHandler = async (_req, res, next) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', timestamp: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  };

  app.get('/health', healthHandler);
  app.get('/api/v1/health', healthHandler);

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/packages', packageRoutes);
  app.use('/api/v1/layers', layerRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/rfis', rfiRoutes);
  app.use('/api/v1/dev', devRoutes);
  app.use('/api/v1', attachmentRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/events', eventsRoutes);
  app.use('/api/v1/audit', auditRoutes);
  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use(
    '/api/docs',
    (_req: express.Request, res: express.Response, next: express.NextFunction) => {
      res.removeHeader('Content-Security-Policy');
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec),
  );

  app.use(errorHandler);

  return app;
}
