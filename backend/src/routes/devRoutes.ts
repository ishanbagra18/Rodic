import { Router } from 'express';
import { z } from 'zod';
import {
  formatIST,
  getClockOffsetMs,
  now,
  resetClock,
  setClockOffsetMs,
  setSimulatedNow,
} from '../config/clock';
import { env } from '../config/env';
import { resetAndSeed } from '../db/seed';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppError } from '../utils/errors';

const router = Router();
router.use(requireAuth);

const clockBodySchema = z.object({
  targetIso: z.string().datetime().optional(),
  offsetHours: z.number().finite().optional(),
  reset: z.boolean().optional(),
});

function clockPayload() {
  const current = now();
  const offsetMs = getClockOffsetMs();
  return {
    enabled: env.DEV_CLOCK,
    now: current.toISOString(),
    nowFormatted: formatIST(current),
    offsetMs,
    isShifted: offsetMs !== 0,
  };
}

router.get('/clock', (_req, res) => {
  res.json(clockPayload());
});

router.post('/clock', requireRole('ADMIN'), (req, res, next) => {
  try {
    if (!env.DEV_CLOCK) {
      throw new AppError(403, 'DEV_CLOCK_DISABLED', 'Dev clock is disabled in this environment');
    }
    const body = clockBodySchema.parse(req.body ?? {});
    if (body.reset) {
      resetClock();
    } else if (body.targetIso) {
      setSimulatedNow(new Date(body.targetIso));
    } else if (body.offsetHours !== undefined) {
      setClockOffsetMs(getClockOffsetMs() + body.offsetHours * 3600_000);
    } else {
      throw new AppError(400, 'INVALID_REQUEST', 'Provide reset, targetIso, or offsetHours');
    }
    res.json(clockPayload());
  } catch (err) {
    next(err);
  }
});

router.post('/reset-demo', requireRole('ADMIN'), async (_req, res, next) => {
  try {
    if (env.NODE_ENV === 'production' && !env.DEV_CLOCK) {
      throw new AppError(403, 'FORBIDDEN', 'Demo reset is disabled in production');
    }
    resetClock();
    await resetAndSeed();
    res.json({ status: 'ok', message: 'Demo database reset to initial panel state' });
  } catch (err) {
    next(err);
  }
});

export default router;

