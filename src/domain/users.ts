import { z } from 'zod';
import { roles, type Role } from './access';
import { passwordMinLength, usernameInput } from './credentials';

export const roleNames: Record<Role, string> = {
  administrador_ti: 'Administrador (TI)',
  diretoria: 'Diretoria',
  gerente_loja: 'Gerente de loja',
  comprador: 'Comprador',
  financeiro: 'Financeiro',
  visualizador: 'Visualizador',
};
export const roleName = (role: string) => roleNames[role as Role] ?? role;

const profile = {
  name: z.string().trim().min(2, 'Informe o nome com pelo menos 2 letras.').max(100),
  username: usernameInput,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .refine((value) => !value || z.email().safeParse(value).success, 'Informe um e-mail válido.')
    .transform((value) => value || null)
    .nullable(),
  role: z.enum(roles, 'Selecione o perfil.'),
};
export const userProfileInput = z.object(profile).strict();
export const userCreateInput = userProfileInput.extend({
  password: z
    .string()
    .min(passwordMinLength, `Use pelo menos ${passwordMinLength} caracteres na senha padrão.`)
    .max(200),
});
export const userUpdateInput = z
  .object({ ...profile, active: z.boolean() })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Informe o que deve ser alterado.');
