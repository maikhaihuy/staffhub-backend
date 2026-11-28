import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CaslAbilityFactory } from './casl-ability.factory';
import { LoggerService } from '@common/logger/logger.service';
import { accessibleWhere } from './accessible-where';
import { assertCanWrite, foundOr404, inScope } from './scoped-write';

const factory = new CaslAbilityFactory({
  warn: jest.fn(),
} as unknown as LoggerService);
const managed = { branchId: { in: '$managedBranches' } };
// Same condition shapes as prisma/seed.ts's Manager grants.
const manager = factory.createForUser({
  permissions: [
    { action: 'create', subject: 'master-shift-templates', condition: managed },
    {
      action: 'create',
      subject: 'sub-shifts',
      condition: { masterShift: { is: managed } },
    },
    {
      action: 'create',
      subject: 'assignments',
      condition: { subShift: { is: { masterShift: { is: managed } } } },
    },
    {
      action: 'create',
      subject: 'tasks',
      condition: {
        OR: [
          { masterShift: { is: managed } },
          { subShift: { is: { masterShift: { is: managed } } } },
        ],
      },
    },
    {
      action: 'create',
      subject: 'employees',
      condition: { employeeBranches: { some: managed } },
    },
  ],
  managedBranches: [1],
});
const admin = factory.createForUser({
  permissions: [{ action: 'manage', subject: 'all' }],
});

describe('scoped-write', () => {
  const cases: [string, (b: number) => Record<string, unknown>][] = [
    ['master-shift-templates', (b) => ({ branchId: b })],
    ['sub-shifts', (b) => ({ masterShift: { branchId: b } })],
    ['assignments', (b) => ({ subShift: { masterShift: { branchId: b } } })],
    ['tasks', (b) => ({ masterShift: { branchId: b } })],
    ['tasks', (b) => ({ subShift: { masterShift: { branchId: b } } })],
    ['employees', (b) => ({ employeeBranches: [{ branchId: b }] })],
  ];

  it.each(cases)(
    'allows a managed-branch %s candidate and forbids another branch',
    (subjectType, candidate) => {
      expect(() =>
        assertCanWrite(manager, 'create', subjectType, candidate(1)),
      ).not.toThrow();
      expect(() =>
        assertCanWrite(manager, 'create', subjectType, candidate(2)),
      ).toThrow(ForbiddenException);
    },
  );

  it('lets admin write anywhere', () => {
    expect(() =>
      assertCanWrite(admin, 'create', 'sub-shifts', {
        masterShift: { branchId: 2 },
      }),
    ).not.toThrow();
  });

  it('builds a scoped where and 404s on a missing row', () => {
    expect(inScope(5, manager, 'create', 'master-shift-templates')).toEqual({
      id: 5,
      AND: [accessibleWhere(manager, 'create', 'master-shift-templates')],
    });
    expect(() => foundOr404(null, 'Template not found')).toThrow(
      NotFoundException,
    );
    expect(foundOr404({ id: 5 }, 'x')).toEqual({ id: 5 });
  });
});
