import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { parseChainage } from '../domain/chainage';
import { RfiStatus } from '../domain/rfiStateMachine';
import * as rfiRepo from '../repositories/rfiRepo';
import * as rfiService from '../services/rfiService';
import { AppError } from '../utils/errors';

function resolveChainage(
  metres: number | undefined,
  text: string | undefined,
  field: string,
): number {
  if (metres !== undefined) return metres;
  if (text !== undefined) {
    try {
      return parseChainage(text);
    } catch (e) {
      throw new AppError(400, 'INVALID_CHAINAGE', (e as Error).message);
    }
  }
  throw new AppError(400, 'VALIDATION_ERROR', `Missing ${field}`);
}

const createRfiSchema = z.object({
  packageId: z.number().int().positive(),
  layerId: z.number().int().positive(),
  startM: z.number().int().min(0).optional(),
  endM: z.number().int().min(0).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  description: z.string().min(3).max(1000),
});

const editRfiSchema = z.object({
  version: z.number().int().min(0),
  layerId: z.number().int().positive().optional(),
  startM: z.number().int().min(0).optional(),
  endM: z.number().int().min(0).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  description: z.string().min(3).max(1000).optional(),
});

const versionSchema = z.object({
  version: z.number().int().min(0),
});

const scheduleSchema = z.object({
  version: z.number().int().min(0),
  scheduledFor: z.string().datetime(),
});

const inspectSchema = z.object({
  version: z.number().int().min(0),
  inspectionNotes: z.string().min(2).max(2000),
});

const rejectSchema = z.object({
  version: z.number().int().min(0),
  rejectionReason: z.string().min(2).max(1000),
});

const partlyApproveSchema = z.object({
  version: z.number().int().min(0),
  approvedStartM: z.number().int().min(0).optional(),
  approvedEndM: z.number().int().min(0).optional(),
  approvedFrom: z.string().optional(),
  approvedTo: z.string().optional(),
  rejectionReason: z.string().min(2).max(1000),
});

export async function list(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const packageId = req.query.package ? Number(req.query.package) : undefined;
    const layerId = req.query.layer ? Number(req.query.layer) : undefined;
    const status = req.query.status ? (String(req.query.status) as RfiStatus) : undefined;
    const mine = req.query.mine === 'true';
    const latestOnly = req.query.latestOnly !== 'false';

    const rfis = await rfiRepo.listRfis(req.user!, {
      packageId,
      layerId,
      status,
      mine,
      latestOnly,
    });
    res.json({ rfis });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const detail = await rfiService.getRfiDetail(req.user!, id);
    res.json(detail);
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const body = createRfiSchema.parse(req.body);
    const startM = resolveChainage(body.startM, body.from, 'startM/from');
    const endM = resolveChainage(body.endM, body.to, 'endM/to');
    const rfi = await rfiService.createDraft(req.user!, {
      packageId: body.packageId,
      layerId: body.layerId,
      startM,
      endM,
      description: body.description,
    });
    res.status(201).json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function edit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = editRfiSchema.parse(req.body);
    const startM =
      body.startM !== undefined || body.from !== undefined
        ? resolveChainage(body.startM, body.from, 'startM/from')
        : undefined;
    const endM =
      body.endM !== undefined || body.to !== undefined
        ? resolveChainage(body.endM, body.to, 'endM/to')
        : undefined;
    const rfi = await rfiService.editDraft(req.user!, id, {
      version: body.version,
      layerId: body.layerId,
      startM,
      endM,
      description: body.description,
    });
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function submit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = versionSchema.parse(req.body);
    const rfi = await rfiService.submitRfi(req.user!, id, body.version);
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function schedule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = scheduleSchema.parse(req.body);
    const rfi = await rfiService.scheduleRfi(
      req.user!,
      id,
      body.version,
      new Date(body.scheduledFor),
    );
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function inspect(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = inspectSchema.parse(req.body);
    const rfi = await rfiService.inspectRfi(req.user!, id, body.version, body.inspectionNotes);
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function approve(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = versionSchema.parse(req.body);
    const rfi = await rfiService.approveRfi(req.user!, id, body.version);
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function reject(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = rejectSchema.parse(req.body);
    const rfi = await rfiService.rejectRfi(req.user!, id, body.version, body.rejectionReason);
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
}

export async function partlyApprove(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = partlyApproveSchema.parse(req.body);
    const approvedStartM = resolveChainage(
      body.approvedStartM,
      body.approvedFrom,
      'approvedStartM/approvedFrom',
    );
    const approvedEndM = resolveChainage(
      body.approvedEndM,
      body.approvedTo,
      'approvedEndM/approvedTo',
    );
    const result = await rfiService.partlyApproveRfi(req.user!, id, {
      version: body.version,
      approvedStartM,
      approvedEndM,
      rejectionReason: body.rejectionReason,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function resubmit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = Number(req.params.id);
    const body = versionSchema.parse(req.body);
    const rfi = await rfiService.resubmitRfi(req.user!, id, body.version);
    res.status(201).json({ rfi });
  } catch (err) {
    next(err);
  }
}
