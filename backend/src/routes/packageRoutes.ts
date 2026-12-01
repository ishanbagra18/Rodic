import { Router } from 'express';
import * as packageController from '../controllers/packageController';
import * as progressController from '../controllers/progressController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/', packageController.list);
router.get('/:id', packageController.getById);
router.post('/', requireRole('ADMIN'), packageController.create);
router.patch('/:id', requireRole('ADMIN'), packageController.update);
router.put('/:id/engineers', requireRole('ADMIN'), packageController.assignEngineers);

router.get('/:id/progress', progressController.progress);
router.get('/:id/strip', progressController.strip);
router.get('/:id/rfis', progressController.rfisInRange);
router.get('/:id/stuck', progressController.stuck);
router.post('/:id/plans', requireRole('PM', 'ADMIN'), progressController.uploadPlans);
router.get('/:id/plan-vs-actual', progressController.planVsActual);

export default router;
