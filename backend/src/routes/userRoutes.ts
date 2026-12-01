import { Router } from 'express';
import * as userController from '../controllers/userController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/', requireRole('ADMIN', 'PM'), userController.list);
router.post('/', requireRole('ADMIN'), userController.create);
router.patch('/:id', requireRole('ADMIN'), userController.update);

export default router;
