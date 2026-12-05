import { subject } from '@casl/ability';
import { CaslAbilityFactory } from './casl-ability.factory';
import { accessibleWhere } from './accessible-where';
import { EMPLOYEE_OWN_ASSIGNMENTS_CONDITION } from './seeded-conditions';
import { LoggerService } from '@common/logger/logger.service';

/**
 * The seeded Employee `read:assignments` condition shows the caller's own
 * assignments, draft (Nháp) days included (D8), and never a colleague's —
 * both as a Prisma filter (lists) and as an instance-level check.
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
        condition: EMPLOYEE_OWN_ASSIGNMENTS_CONDITION,
      },
    ],
  });
  const assignment = (employeeId: number, publishedAt: Date | null) =>
    subject('assignments', {
      employeeId,
      subShift: { masterShift: { branchId: 1, publishedAt } },
    });

  it('shows own assignment of a draft day', () => {
    expect(ability.can('read', assignment(5, null))).toBe(true);
  });

  it('shows own assignment of a published day', () => {
    expect(ability.can('read', assignment(5, new Date()))).toBe(true);
  });

  it("never shows someone else's assignment, draft or published", () => {
    expect(ability.can('read', assignment(6, null))).toBe(false);
    expect(ability.can('read', assignment(6, new Date()))).toBe(false);
  });

  it('builds the matching Prisma filter for list queries', () => {
    expect(accessibleWhere(ability, 'read', 'assignments')).toEqual({
      OR: [{ employeeId: 5 }],
    });
  });
});
