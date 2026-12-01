import { Router } from 'express';
import * as layerController from '../controllers/layerController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/', layerController.list);
router.put('/order', requireRole('ADMIN'), layerController.updateOrder);
router.get('/curing-times', layerController.listCuringTimes);
router.put('/curing-times', requireRole('ADMIN'), layerController.updateCuringTimes);

export default router;
