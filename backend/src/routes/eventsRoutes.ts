import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { eventBus, RfiChangeEvent } from '../utils/eventBus';

const router = Router();

router.get('/', (req, res) => {
  const tokenParam = req.query.token ? String(req.query.token) : '';
  const authHeader = req.headers.authorization;
  const token = tokenParam || (authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '');

  if (!token) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing token' } });
    return;
  }

  try {
    jwt.verify(token, env.JWT_SECRET);
  } catch {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid token' } });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  const onChange = (payload: RfiChangeEvent) => {
    res.write(`event: rfi_changed\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  eventBus.on('rfi_changed', onChange);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    eventBus.off('rfi_changed', onChange);
  });
});

export default router;

