import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { env } from '../config/env';
import { query } from '../db/pool';
import { requireAuth } from '../middleware/auth';
import * as rfiRepo from '../repositories/rfiRepo';
import { assertPackageAccess } from '../services/accessService';
import { AppError } from '../utils/errors';

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'Allowed file types: JPEG, PNG, WebP, PDF'));
      return;
    }
    cb(null, true);
  },
});

function ensureUploadDir(): string {
  const dir = path.resolve(env.UPLOAD_DIR);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

const router = Router();
router.use(requireAuth);

router.get('/rfis/:id/attachments', async (req, res, next) => {
  try {
    const rfiId = Number(req.params.id);
    const rfi = await rfiRepo.findRfiById(rfiId);
    if (!rfi) throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    await assertPackageAccess(req.user!, rfi.package_id);

    const rows = await query<{
      id: number;
      rfi_id: number;
      uploaded_by: number;
      uploader_name: string;
      stage: string;
      original_name: string;
      mime_type: string;
      size_bytes: number;
      thumb_key: string | null;
      created_at: string;
    }>(
      `SELECT a.id, a.rfi_id, a.uploaded_by, u.name AS uploader_name, a.stage,
              a.original_name, a.mime_type, a.size_bytes, a.thumb_key, a.created_at
       FROM attachments a
       JOIN users u ON u.id = a.uploaded_by
       WHERE a.rfi_id = $1
       ORDER BY a.created_at DESC`,
      [rfiId],
    );
    res.json({ attachments: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/rfis/:id/attachments', upload.single('file'), async (req, res, next) => {
  try {
    const rfiId = Number(req.params.id);
    const rfi = await rfiRepo.findRfiById(rfiId);
    if (!rfi) throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    await assertPackageAccess(req.user!, rfi.package_id);

    if (!req.file) {
      throw new AppError(400, 'MISSING_FILE', 'No file uploaded');
    }

    const stage = req.body?.stage === 'INSPECTION' ? 'INSPECTION' : 'SUBMISSION';
    const dir = ensureUploadDir();
    const baseKey = `${rfiId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    let storageKey = '';
    let thumbKey: string | null = null;
    let finalMime = req.file.mimetype;
    let finalSize = req.file.size;

    if (req.file.mimetype.startsWith('image/')) {
      storageKey = `${baseKey}.webp`;
      thumbKey = `${baseKey}_thumb.webp`;
      const mainBuf = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 1920, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const thumbBuf = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 400, height: 300, fit: 'cover' })
        .webp({ quality: 75 })
        .toBuffer();
      fs.writeFileSync(path.join(dir, storageKey), mainBuf);
      fs.writeFileSync(path.join(dir, thumbKey), thumbBuf);
      finalMime = 'image/webp';
      finalSize = mainBuf.length;
    } else {
      storageKey = `${baseKey}.pdf`;
      fs.writeFileSync(path.join(dir, storageKey), req.file.buffer);
    }

    const inserted = await query(
      `INSERT INTO attachments (rfi_id, uploaded_by, stage, original_name, mime_type, size_bytes, storage_key, thumb_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [rfiId, req.user!.id, stage, req.file.originalname, finalMime, finalSize, storageKey, thumbKey],
    );

    res.status(201).json({ attachment: inserted.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/attachments/:attId/file', async (req, res, next) => {
  try {
    const attId = Number(req.params.attId);
    const attRes = await query<{
      id: number;
      rfi_id: number;
      package_id: number;
      original_name: string;
      mime_type: string;
      storage_key: string;
      thumb_key: string | null;
    }>(
      `SELECT a.*, r.package_id
       FROM attachments a
       JOIN rfis r ON r.id = a.rfi_id
       WHERE a.id = $1`,
      [attId],
    );
    const att = attRes.rows[0];
    if (!att) throw new AppError(404, 'NOT_FOUND', 'Attachment not found');
    await assertPackageAccess(req.user!, att.package_id);

    const useThumb = req.query.thumb === '1' && att.thumb_key;
    const key = useThumb ? att.thumb_key! : att.storage_key;
    const filePath = path.join(path.resolve(env.UPLOAD_DIR), key);
    if (!fs.existsSync(filePath)) {
      throw new AppError(404, 'NOT_FOUND', 'Attachment file missing on disk');
    }

    res.setHeader('Content-Type', att.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${att.original_name}"`);
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    next(err);
  }
});

export default router;

