export type UserRole = 'CONTRACTOR' | 'ENGINEER' | 'PM' | 'ADMIN';

export type RfiStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'SCHEDULED'
  | 'INSPECTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTLY_APPROVED';

export type RfiAction =
  | 'edit'
  | 'submit'
  | 'schedule'
  | 'inspect'
  | 'approve'
  | 'reject'
  | 'partly_approve'
  | 'resubmit';

export interface StateTransition {
  from: RfiStatus;
  action: RfiAction;
  to: RfiStatus;
  allowedRoles: readonly UserRole[];
}

export const RFI_TRANSITIONS: readonly StateTransition[] = [
  { from: 'DRAFT', action: 'edit', to: 'DRAFT', allowedRoles: ['CONTRACTOR'] },
  { from: 'DRAFT', action: 'submit', to: 'SUBMITTED', allowedRoles: ['CONTRACTOR'] },
  { from: 'SUBMITTED', action: 'schedule', to: 'SCHEDULED', allowedRoles: ['ENGINEER'] },
  { from: 'SCHEDULED', action: 'inspect', to: 'INSPECTED', allowedRoles: ['ENGINEER'] },
  { from: 'INSPECTED', action: 'approve', to: 'APPROVED', allowedRoles: ['ENGINEER'] },
  { from: 'INSPECTED', action: 'reject', to: 'REJECTED', allowedRoles: ['ENGINEER'] },
  { from: 'INSPECTED', action: 'partly_approve', to: 'PARTLY_APPROVED', allowedRoles: ['ENGINEER'] },
  { from: 'REJECTED', action: 'resubmit', to: 'DRAFT', allowedRoles: ['CONTRACTOR'] },
] as const;

export type TransitionCheckResult =
  | { ok: true; to: RfiStatus }
  | { ok: false; code: 'INVALID_TRANSITION' | 'FORBIDDEN_ROLE'; message: string };

export function validateTransition(
  from: RfiStatus,
  action: RfiAction,
  role: UserRole,
): TransitionCheckResult {
  const rule = RFI_TRANSITIONS.find((t) => t.from === from && t.action === action);

  if (!rule) {
    const expectedFrom = RFI_TRANSITIONS.find((t) => t.action === action)?.from;
    const hint = expectedFrom ? `; it must be ${expectedFrom} first` : '';
    return {
      ok: false,
      code: 'INVALID_TRANSITION',
      message: `Cannot ${action} an RFI in status ${from}${hint}`,
    };
  }

  if (!rule.allowedRoles.includes(role)) {
    return {
      ok: false,
      code: 'FORBIDDEN_ROLE',
      message: `Role ${role} is not allowed to ${action} an RFI`,
    };
  }

  return { ok: true, to: rule.to };
}
