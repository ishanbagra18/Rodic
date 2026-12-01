import { describe, expect, it } from 'vitest';
import {
  RFI_TRANSITIONS,
  RfiAction,
  RfiStatus,
  UserRole,
  validateTransition,
} from '../../src/domain/rfiStateMachine';

const ALL_STATUSES: RfiStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'SCHEDULED',
  'INSPECTED',
  'APPROVED',
  'REJECTED',
  'PARTLY_APPROVED',
];

const ALL_ACTIONS: RfiAction[] = [
  'edit',
  'submit',
  'schedule',
  'inspect',
  'approve',
  'reject',
  'partly_approve',
  'resubmit',
];

const ALL_ROLES: UserRole[] = ['CONTRACTOR', 'ENGINEER', 'PM', 'ADMIN'];

describe('rfiStateMachine', () => {
  it('allows every valid transition for its allowed roles', () => {
    for (const rule of RFI_TRANSITIONS) {
      for (const role of rule.allowedRoles) {
        const res = validateTransition(rule.from, rule.action, role);
        expect(res).toEqual({ ok: true, to: rule.to });
      }
    }
  });

  it('rejects every disallowed status/action combination with INVALID_TRANSITION', () => {
    for (const status of ALL_STATUSES) {
      for (const action of ALL_ACTIONS) {
        const isAllowed = RFI_TRANSITIONS.some((t) => t.from === status && t.action === action);
        if (isAllowed) continue;

        for (const role of ALL_ROLES) {
          const res = validateTransition(status, action, role);
          expect(res.ok).toBe(false);
          if (!res.ok) {
            expect(res.code).toBe('INVALID_TRANSITION');
          }
        }
      }
    }
  });

  it('rejects wrong roles for each valid status/action with FORBIDDEN_ROLE', () => {
    for (const rule of RFI_TRANSITIONS) {
      for (const role of ALL_ROLES) {
        if (rule.allowedRoles.includes(role)) continue;
        const res = validateTransition(rule.from, rule.action, role);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.code).toBe('FORBIDDEN_ROLE');
        }
      }
    }
  });

  it('produces clear hint when approving SUBMITTED RFI', () => {
    const res = validateTransition('SUBMITTED', 'approve', 'ENGINEER');
    expect(res).toEqual({
      ok: false,
      code: 'INVALID_TRANSITION',
      message: 'Cannot approve an RFI in status SUBMITTED; it must be INSPECTED first',
    });
  });
});
