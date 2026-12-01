import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as authService from '../services/authService';
import * as userRepo from '../repositories/userRepo';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = loginSchema.parse(req.body);
    const result = await authService.login(body.email, body.password);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function me(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await userRepo.findById(req.user!.id);
    res.json({ user });
  } catch (err) {
    next(err);
  }
}
