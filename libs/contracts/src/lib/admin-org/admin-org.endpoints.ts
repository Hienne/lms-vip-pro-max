import { z } from 'zod';
import { defineEndpoint } from '../http/endpoint';
import {
  DeleteRoleResultSchema,
  RoleSchema,
  SaveRoleCommandSchema,
} from './admin-org.schema';

const roleParams = z.object({ roleId: z.string() });

/**
 * Admin endpoints the backend lacks (`served: 'mock'`). Keys follow the function names of
 * `lms-mockup/src/api/admin.js`; the backend's users, grants, orgs and teams are
 * `identityEndpoints` and `organizationEndpoints`.
 */
export const adminOrgEndpoints = {
  /** Every mock role with the screens it grants and how many users hold it. */
  roles: defineEndpoint({
    method: 'get',
    path: '/api/admin/roles',
    response: z.array(RoleSchema),
    served: 'mock',
  }),
  /** Create a role, or update the one named by `id`. */
  saveRole: defineEndpoint({
    method: 'post',
    path: '/api/admin/roles',
    body: SaveRoleCommandSchema,
    response: RoleSchema,
    served: 'mock',
  }),
  /** Delete a custom role that no user holds. */
  deleteRole: defineEndpoint({
    method: 'delete',
    path: '/api/admin/roles/{roleId}',
    params: roleParams,
    response: DeleteRoleResultSchema,
    served: 'mock',
  }),
} as const;
