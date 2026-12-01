import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as packageRepo from '../repositories/packageRepo';
import { assertPackageAccess } from '../services/accessService';
import * as adminService from '../services/adminService';

const createPackageSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  startM: z.number().int().min(0).default(0),
  endM: z.number().int().positive().default(20000),
  contractorCompanyId: z.number().int().positive(),
});

const updatePackageSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  startM: z.number().int().min(0).optional(),
  endM: z.number().int().positive().optional(),
  contractorCompanyId: z.number().int().positive().optional(),
});

const assignEngineersSchema = z.object({
  engineerIds: z.array(z.number().int().positive()),
});

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const packages = await packageRepo.listPackagesForUser(req.user!);
    res.json({ packages });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const pkg = await assertPackageAccess(req.user!, id);
    const engineers = await packageRepo.listPackageEngineers(id);
    res.json({ package: { ...pkg, engineers } });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createPackageSchema.parse(req.body);
    const pkg = await adminService.createPackage(req.user!.id, body);
    res.status(201).json({ package: pkg });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = updatePackageSchema.parse(req.body);
    const pkg = await adminService.updatePackage(req.user!.id, id, body);
    res.json({ package: pkg });
  } catch (err) {
    next(err);
  }
}

export async function assignEngineers(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = assignEngineersSchema.parse(req.body);
    const engineers = await adminService.assignPackageEngineers(
      req.user!.id,
      id,
      body.engineerIds,
    );
    res.json({ engineers });
  } catch (err) {
    next(err);
  }
}
