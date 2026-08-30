import { SetMetadata } from '@nestjs/common';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Array<'admin' | 'sales_rep'>) => SetMetadata(ROLES_KEY, roles);
