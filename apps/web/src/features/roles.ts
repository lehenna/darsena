import { msg, type Role } from '@deploy/contracts';

export const ROLE_LABELS: Record<Role, string> = { super_admin: msg('Super admin'), admin: msg('Admin'), deployer: msg('Deployer'), viewer: msg('Read only') };
