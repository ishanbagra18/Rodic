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

const updateCuringSchema = z.object({
  curingTimes: z
    .array(
      z.object({
        layerId: z.number().int().positive(),
        hours: z.number().int().min(0).max(720),
      }),
    )
    .min(1),
});

export async function listCuringTimes(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const curingTimes = await layerRepo.listCuringTimes();
    res.json({ curingTimes });
  } catch (err) {
    next(err);
  }
}

export async function updateCuringTimes(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body = updateCuringSchema.parse(req.body);
    const curingTimes = await adminService.updateCuringTimes(req.user!.id, body.curingTimes);
    res.json({ curingTimes });
  } catch (err) {
    next(err);
  }
}
