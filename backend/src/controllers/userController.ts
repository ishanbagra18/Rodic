import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as userRepo from '../repositories/userRepo';
import * as adminService from '../services/adminService';

const createUserSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(['CONTRACTOR', 'ENGINEER', 'PM', 'ADMIN']),
  companyId: z.number().int().positive().nullable().default(null),
});

const updateUserSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  role: z.enum(['CONTRACTOR', 'ENGINEER', 'PM', 'ADMIN']).optional(),
  companyId: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
});

export async function list(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const users = await userRepo.listUsers();
    const companies = await userRepo.listCompanies();
    res.json({ users, companies });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createUserSchema.parse(req.body);
    const user = await adminService.createUser(req.user!.id, body);
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = updateUserSchema.parse(req.body);
    const user = await adminService.updateUser(req.user!.id, id, body);
    res.json({ user });
  } catch (err) {
    next(err);
  }
}
