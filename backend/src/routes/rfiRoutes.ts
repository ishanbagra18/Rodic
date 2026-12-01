import { Router } from 'express';
import * as rfiController from '../controllers/rfiController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get('/', rfiController.list);
router.get('/export/excel', rfiController.exportExcel);
router.get('/:id', rfiController.getById);
router.post('/', requireRole('CONTRACTOR'), rfiController.create);
router.patch('/:id', requireRole('CONTRACTOR'), rfiController.edit);
router.post('/:id/submit', requireRole('CONTRACTOR'), rfiController.submit);
router.post('/:id/schedule', requireRole('ENGINEER'), rfiController.schedule);
router.post('/:id/inspect', requireRole('ENGINEER'), rfiController.inspect);
router.post('/:id/approve', requireRole('ENGINEER'), rfiController.approve);
router.post('/:id/reject', requireRole('ENGINEER'), rfiController.reject);
router.post('/:id/partly-approve', requireRole('ENGINEER'), rfiController.partlyApprove);
router.post('/:id/resubmit', requireRole('CONTRACTOR'), rfiController.resubmit);

export default router;

