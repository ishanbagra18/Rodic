import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as progressService from '../services/progressService';

const uploadPlanSchema = z.object({
  csv: z.string().min(1),
});

export async function progress(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const asOn = req.query.asOn ? String(req.query.asOn) : undefined;
    const data = await progressService.getPackageProgress(req.user!, id, asOn);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function strip(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const asOn = req.query.asOn ? String(req.query.asOn) : undefined;
    const data = await progressService.getPackageStrip(req.user!, id, asOn);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function rfisInRange(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = Number(req.params.id);
    const layerId = req.query.layer ? Number(req.query.layer) : undefined;
    const from = req.query.from ? String(req.query.from) : undefined;
    const to = req.query.to ? String(req.query.to) : undefined;
    const rfis = await progressService.getPackageRfisInRange(req.user!, id, {
      layerId,
      from,
      to,
    });
    res.json({ rfis });
  } catch (err) {
    next(err);
  }
}

export async function stuck(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const data = await progressService.getPackageStuck(req.user!, id);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

export async function uploadPlans(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = uploadPlanSchema.parse(req.body);
    const result = await progressService.uploadPlansCsv(req.user!, id, body.csv);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function planVsActual(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = Number(req.params.id);
    const asOn = req.query.asOn ? String(req.query.asOn) : undefined;
    const data = await progressService.getPlanVsActual(req.user!, id, asOn);
    res.json(data);
  } catch (err) {
    next(err);
  }
}

