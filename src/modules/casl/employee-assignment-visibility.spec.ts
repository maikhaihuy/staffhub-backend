import { subject } from '@casl/ability';
import { CaslAbilityFactory } from './casl-ability.factory';
import { accessibleWhere } from './accessible-where';
import { EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION } from './seeded-conditions';
import { LoggerService } from '@common/logger/logger.service';

/**
 * The seeded Employee `read:assignments` condition must hide every
 * assignment of an unpublished day (own included) and show own assignments
 * of published days — both as a Prisma filter (lists) and as an
 * instance-level check (single rows / masking availability status).
 */
describe('Employee assignment visibility (seeded condition)', () => {
  const ability = new CaslAbilityFactory({
    warn: jest.fn(),
  } as unknown as LoggerService).createForUser({
    employeeId: 5,
    permissions: [
      {
        action: 'read',
        subject: 'assignments',
        condition: EMPLOYEE_PUBLISHED_ASSIGNMENTS_CONDITION,
      },
    ],
  });
  const assignment = (employeeId: number, publishedAt: Date | null) =>
    subject('assignments', {
      employeeId,
      subShift: { masterShift: { branchId: 1, publishedAt } },
    });

  it('hides own assignment of a draft day', () => {
    expect(ability.can('read', assignment(5, null))).toBe(false);
  });

  it('shows own assignment of a published day', () => {
    expect(ability.can('read', assignment(5, new Date()))).toBe(true);
  });

  it("never shows someone else's assignment", () => {
    expect(ability.can('read', assignment(6, new Date()))).toBe(false);
  });

  it('builds the matching Prisma filter for list queries', () => {
    expect(accessibleWhere(ability, 'read', 'assignments')).toEqual({
      OR: [
        {
          employeeId: 5,
          subShift: {
            is: { masterShift: { is: { publishedAt: { not: null } } } },
          },
        },
      ],
    });
  });
});
