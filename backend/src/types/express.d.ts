import { UserRole } from '../domain/rfiStateMachine';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  companyId: number | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
