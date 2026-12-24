import { z } from 'zod';
export const loginErrors = {
  INVALID_LOGIN: 'Usuário ou senha incorretos. Confira os dados e tente novamente.',
  INACTIVE_ACCOUNT: 'Esta conta está desativada. Entre em contato com a TI.',
  RATE_LIMIT: 'Muitas tentativas seguidas. Aguarde 15 minutos e tente novamente.',
  UNAVAILABLE: 'Sem conexão com o sistema. Confira a internet e tente novamente.',
} as const;

export function isLoginError(value: unknown): value is keyof typeof loginErrors {
  return typeof value === 'string' && Object.hasOwn(loginErrors, value);
}

export const displayUsername = (value: string) => value.toUpperCase();
export const usernameInput = z
  .string()
  .trim()
  .min(2, 'Informe o nome de usuário.')
  .max(254)
  .transform((v) => displayUsername(v).toLowerCase());
export const loginInput = z
  .object({ username: usernameInput, password: z.string().min(1).max(200) })
  .strict();
// Decisão da empresa: só o tamanho é exigido, sem maiúscula, número ou símbolo.
export const passwordMinLength = 6;
const newPasswordFields = {
  newPassword: z
    .string()
    .min(passwordMinLength, `Use pelo menos ${passwordMinLength} caracteres na nova senha.`)
    .max(200),
  confirmPassword: z.string().min(1).max(200),
};
const confirmed = (value: { newPassword: string; confirmPassword: string }) =>
  value.newPassword === value.confirmPassword;
const mismatch = {
  message: 'A confirmação não corresponde à nova senha.',
  path: ['confirmPassword'],
};
export const passwordResetInput = z.object(newPasswordFields).strict().refine(confirmed, mismatch);
export const passwordChangeInput = z
  .object({ currentPassword: z.string().min(1).max(200), ...newPasswordFields })
  .strict()
  .refine(confirmed, mismatch)
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: 'Escolha uma senha diferente da atual.',
    path: ['newPassword'],
  });
