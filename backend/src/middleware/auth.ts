import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { query } from '../db/pool';
import { UserRole } from '../domain/rfiStateMachine';
import { AppError } from '../utils/errors';

interface TokenPayload {
  userId: number;
  role: UserRole;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing or invalid authorization token');
    }

    const token = header.slice('Bearer '.length).trim();
    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as TokenPayload;
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired token');
    }

    const result = await query<{
      id: number;
      name: string;
      email: string;
      role: UserRole;
      company_id: number | null;
      active: boolean;
    }>('SELECT id, name, email, role, company_id, active FROM users WHERE id = $1', [
      decoded.userId,
    ]);

    const user = result.rows[0];
    if (!user || !user.active) {
      throw new AppError(401, 'UNAUTHORIZED', 'User account is inactive or does not exist');
    }

    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      companyId: user.company_id,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN_ROLE',
          `Role ${req.user.role} is not permitted to access this resource`,
        ),
      );
      return;
    }
    next();
  };
}
