import { Router } from 'express';
import * as packageController from '../controllers/packageController';
import * as progressController from '../controllers/progressController';
import { requireAuth, requireRole } from '../middleware/auth';
import { generateWeeklyPdfBuffer } from '../services/pdfReportService';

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
router.get('/:id/reports/weekly', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const weekEnding = req.query.weekEnding ? String(req.query.weekEnding) : undefined;
    const { buffer, filename } = await generateWeeklyPdfBuffer(req.user!, id, weekEnding);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

export default router;
