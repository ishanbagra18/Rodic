import bcrypt from 'bcrypt';
import { withTransaction } from '../db/pool';
import { UserRole } from '../domain/rfiStateMachine';
import { writeAudit } from '../repositories/auditRepo';
import * as layerRepo from '../repositories/layerRepo';
import * as packageRepo from '../repositories/packageRepo';
import * as userRepo from '../repositories/userRepo';
import { AppError } from '../utils/errors';

export async function createUser(
  actorId: number,
  input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    companyId: number | null;
  },
) {
  const passwordHash = await bcrypt.hash(input.password, 10);
  return withTransaction(async (client) => {
    const user = await userRepo.createUser(client, {
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
      companyId: input.companyId,
    });
    await writeAudit(client, {
      actorId,
      entity: 'user',
      entityId: user.id,
      action: 'CREATE',
      oldValue: null,
      newValue: user,
    });
    return user;
  });
}

export async function updateUser(
  actorId: number,
  userId: number,
  input: {
    name?: string;
    role?: UserRole;
    companyId?: number | null;
    active?: boolean;
  },
) {
  return withTransaction(async (client) => {
    const existing = await userRepo.findById(userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'User not found');
    }
    const updated = await userRepo.updateUser(client, userId, input);
    await writeAudit(client, {
      actorId,
      entity: 'user',
      entityId: userId,
      action: 'UPDATE',
      oldValue: existing,
      newValue: updated,
    });
    return updated;
  });
}

export async function createPackage(
  actorId: number,
  input: {
    code: string;
    name: string;
    startM: number;
    endM: number;
    contractorCompanyId: number;
  },
) {
  if (input.startM >= input.endM) {
    throw new AppError(400, 'VALIDATION_ERROR', 'startM must be less than endM');
  }
  return withTransaction(async (client) => {
    const pkg = await packageRepo.createPackage(client, input);
    await writeAudit(client, {
      actorId,
      entity: 'package',
      entityId: pkg.id,
      action: 'CREATE',
      oldValue: null,
      newValue: pkg,
    });
    return pkg;
  });
}

export async function updatePackage(
  actorId: number,
  packageId: number,
  input: {
    name?: string;
    startM?: number;
    endM?: number;
    contractorCompanyId?: number;
  },
) {
  return withTransaction(async (client) => {
    const existing = await packageRepo.findPackageById(packageId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Package not found');
    }
    const nextStart = input.startM ?? existing.start_m;
    const nextEnd = input.endM ?? existing.end_m;
    if (nextStart >= nextEnd) {
      throw new AppError(400, 'VALIDATION_ERROR', 'startM must be less than endM');
    }
    const updated = await packageRepo.updatePackage(client, packageId, input);
    await writeAudit(client, {
      actorId,
      entity: 'package',
      entityId: packageId,
      action: 'UPDATE',
      oldValue: existing,
      newValue: updated,
    });
    return updated;
  });
}

export async function assignPackageEngineers(
  actorId: number,
  packageId: number,
  engineerIds: number[],
) {
  return withTransaction(async (client) => {
    const existing = await packageRepo.findPackageById(packageId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Package not found');
    }
    const oldEngineers = await packageRepo.listPackageEngineers(packageId);
    await packageRepo.setPackageEngineers(client, packageId, engineerIds);
    const newEngineers = await packageRepo.listPackageEngineers(packageId);
    await writeAudit(client, {
      actorId,
      entity: 'package',
      entityId: packageId,
      action: 'ASSIGN_ENGINEERS',
      oldValue: oldEngineers.map((e) => e.id),
      newValue: engineerIds,
    });
    return newEngineers;
  });
}

export async function updateLayers(
  actorId: number,
  updates: { id: number; name?: string; seq: number }[],
) {
  return withTransaction(async (client) => {
    const oldLayers = await layerRepo.listLayers(client);
    const seqs = new Set(updates.map((u) => u.seq));
    if (seqs.size !== updates.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Layer sequence numbers must be unique');
    }
    const updated = await layerRepo.updateLayerOrderAndNames(client, updates);
    await writeAudit(client, {
      actorId,
      entity: 'layer',
      entityId: 'all',
      action: 'REORDER_OR_RENAME',
      oldValue: oldLayers,
      newValue: updated,
    });
    return updated;
  });
}

export async function updateCuringTimes(
  actorId: number,
  items: { layerId: number; hours: number }[],
) {
  return withTransaction(async (client) => {
    const oldTimes = await layerRepo.listCuringTimes(client);
    const updated = await layerRepo.upsertCuringTimes(client, items);
    await writeAudit(client, {
      actorId,
      entity: 'curing_times',
      entityId: 'all',
      action: 'UPDATE',
      oldValue: oldTimes,
      newValue: updated,
    });
    return updated;
  });
}
