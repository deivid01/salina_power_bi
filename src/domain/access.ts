export const roles = [
  'administrador_ti',
  'diretoria',
  'gerente_loja',
  'comprador',
  'financeiro',
  'visualizador',
] as const;
export type Role = (typeof roles)[number];
export const networkStores = [1, 3, 4, 5] as const;
export type Actor = {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: string;
  storeIds: number[];
  sensitive: boolean;
};
const permissions = new Set([
  'sales:read',
  'finance:read',
  'expenses:read',
  'expenses:write',
  'targets:read',
  'targets:write',
  'budget:read',
  'budget:write',
  'integration:read',
  'integration:write',
  'users:read',
  'users:write',
  'audit:read',
  'settings:write',
]);
// Quem redefine a senha de outra pessoa consegue entrar no lugar dela.
const adminPermissions = new Set(['users:reset_password']);
// A conta ativa é verificada em auth.actor. Fora da lista acima, o perfil é apenas metadado.
export function can(actor: Actor, permission: string) {
  if (adminPermissions.has(permission))
    return Boolean(actor.id) && actor.role === 'administrador_ti';
  return Boolean(actor.id) && permissions.has(permission);
}
export function allowedStores(_actor: Actor, requested?: number[]) {
  const ids = requested ?? [...networkStores];
  if (ids.some((id) => !networkStores.includes(id as 1))) throw new Error('INVALID_NETWORK_STORE');
  return ids;
}
