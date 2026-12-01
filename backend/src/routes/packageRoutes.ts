import { Router } from 'express';
import * as packageController from '../controllers/packageController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/', packageController.list);
router.get('/:id', packageController.getById);
router.post('/', requireRole('ADMIN'), packageController.create);
router.patch('/:id', requireRole('ADMIN'), packageController.update);
router.put('/:id/engineers', requireRole('ADMIN'), packageController.assignEngineers);

export default router;
