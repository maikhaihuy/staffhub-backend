import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { subject as asSubject } from '@casl/ability';
import type { AppAbility } from './casl-ability.factory';
import { accessibleWhere } from './accessible-where';

/**
 * Write-side enforcement of conditional (e.g. `$managedBranches`) grants.
 *
 * `PermissionsGuard` only checks the action/subject *type*, so a Manager's
 * branch-scoped grant passes the guard for any row. Services must therefore
 * check the concrete row themselves:
 *
 * - Creating (or moving a row to a new parent/branch): build the candidate
 *   row with the same relation shape the condition uses — e.g.
 *   `{ branchId }`, `{ masterShift: { branchId } }`,
 *   `{ subShift: { masterShift: { branchId } } }` — and call
 *   `assertCanWrite`. Not allowed → 403.
 * - Updating/deleting an existing row: look it up with `inScope(...)` in the
 *   `where` and pass the result to `foundOr404`. Out of scope → 404 (an
 *   out-of-scope row is reported as missing, project convention).
 */
export function assertCanWrite(
  ability: AppAbility,
  action: string,
  subjectType: string,
  candidate: Record<string, unknown>,
  message = 'Bạn chỉ được thay đổi dữ liệu của chi nhánh mình quản lý',
): void {
  if (!ability.can(action, asSubject(subjectType, { ...candidate }))) {
    throw new ForbiddenException(message);
  }
}

/** `where` for "this id, if the caller may perform `action` on it". */
export function inScope<T = Record<string, unknown>>(
  id: number,
  ability: AppAbility,
  action: string,
  subjectType: string,
): { id: number; AND: T[] } {
  return { id, AND: [accessibleWhere<T>(ability, action, subjectType)] };
}

/** Throw the module's usual not-found error when a scoped lookup found nothing. */
export function foundOr404<T>(row: T | null | undefined, message: string): T {
  if (!row) throw new NotFoundException(message);
  return row;
}
