import { z } from 'zod';
import { FunctionCodeSchema } from '../identity/identity.schema';

// The part of lms-mockup/src/api/admin.js the backend does not have. It stays on the mock API: the
// role editor (D2: roles are fixed by the backend, the screen is a prototype). The users, role
// grants, orgs and teams the backend does have live in `identity/` and `organization/`.

/**
 * A role of the mock-only role screen: a named set of function codes. The backend has no role
 * CRUD, so this lives only in the mock API; the roles the grant forms read are `RoleOption`.
 */
export const RoleSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  system: z.boolean(),
  menus: z.array(FunctionCodeSchema),
  /** The mock server refuses to edit or delete the role. */
  locked: z.boolean(),
  /** Users holding the role; a role in use cannot be deleted. */
  userCount: z.number().int().nonnegative(),
});
export type Role = z.infer<typeof RoleSchema>;

/** Create (no `id`) or update the role named by `id`: its name, description and the screens it grants. */
export const SaveRoleCommandSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string(),
  menus: z.array(FunctionCodeSchema),
});
export type SaveRoleCommand = z.infer<typeof SaveRoleCommandSchema>;

export const DeleteRoleResultSchema = z.literal(true);
