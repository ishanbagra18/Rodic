import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as layerRepo from '../repositories/layerRepo';
import * as adminService from '../services/adminService';

const updateLayersSchema = z.object({
  layers: z
    .array(
      z.object({
        id: z.number().int().positive(),
        name: z.string().min(1).max(60).optional(),
        seq: z.number().int().positive(),
      }),
    )
    .min(1),
});

export async function list(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const layers = await layerRepo.listLayers();
    res.json({ layers });
  } catch (err) {
    next(err);
  }
}

export async function updateOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = updateLayersSchema.parse(req.body);
    const layers = await adminService.updateLayers(req.user!.id, body.layers);
    res.json({ layers });
  } catch (err) {
    next(err);
  }
}
