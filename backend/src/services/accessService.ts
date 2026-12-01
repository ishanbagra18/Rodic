import * as packageRepo from '../repositories/packageRepo';
import { AuthUser } from '../types/express';
import { AppError } from '../utils/errors';

export async function assertPackageAccess(
  user: AuthUser,
  packageId: number,
): Promise<packageRepo.PackageRow> {
  const pkg = await packageRepo.findPackageById(packageId);
  if (!pkg) {
    throw new AppError(404, 'NOT_FOUND', `Package ${packageId} not found`);
  }

  if (user.role === 'CONTRACTOR') {
    if (user.companyId !== pkg.contractor_company_id) {
      throw new AppError(
        403,
        'FORBIDDEN_PACKAGE',
        'Contractors can only access their own company packages',
      );
    }
  } else if (user.role === 'ENGINEER') {
    const assigned = await packageRepo.isEngineerAssigned(packageId, user.id);
    if (!assigned) {
      throw new AppError(
        403,
        'FORBIDDEN_PACKAGE',
        'Engineer is not assigned to this package',
      );
    }
  }

  return pkg;
}
