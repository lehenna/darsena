import type { Role } from '@deploy/contracts';

export const ROLE_LABELS: Record<Role, string> = { super_admin: 'Super admin', admin: 'Admin', deployer: 'Deployer', viewer: 'Solo lectura' };
