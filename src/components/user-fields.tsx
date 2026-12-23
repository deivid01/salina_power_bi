'use client';
import { useId } from 'react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import type { z } from 'zod';
import { roles } from '@/domain/access';
import { roleNames, type userProfileInput } from '@/domain/users';
import { UsernameInput } from './ui/username-input';

// A mensagem descreve o campo sem fazer parte do nome dele.
export function UserField({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
  }) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="user-field">
      <label>
        {label}
        {children({
          'aria-invalid': Boolean(error),
          'aria-describedby': [error && id, hint].filter(Boolean).join(' ') || undefined,
        })}
      </label>
      {error && (
        <small className="field-error" id={id}>
          {error}
        </small>
      )}
    </div>
  );
}

type Profile = z.input<typeof userProfileInput>;
// Os campos do perfil são os mesmos no cadastro e na edição.
export function UserFields<T extends Profile>({
  register: registerField,
  errors: fieldErrors,
  isAdmin,
}: {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  isAdmin: boolean;
}) {
  const register = registerField as unknown as UseFormRegister<Profile>;
  const errors = fieldErrors as FieldErrors<Profile>;
  return (
    <>
      <UserField label="Nome" error={errors.name?.message}>
        {(props) => (
          <input {...register('name')} {...props} autoComplete="off" maxLength={100} required />
        )}
      </UserField>
      <UserField label="Nome de usuário" error={errors.username?.message}>
        {(props) => (
          <UsernameInput
            {...register('username')}
            {...props}
            autoComplete="off"
            maxLength={254}
            required
          />
        )}
      </UserField>
      <UserField label="E-mail (opcional)" error={errors.email?.message}>
        {(props) => (
          <input
            type="email"
            {...register('email')}
            {...props}
            autoComplete="off"
            maxLength={254}
          />
        )}
      </UserField>
      <UserField label="Perfil" error={errors.role?.message}>
        {(props) => (
          <select {...register('role')} {...props} required>
            <option value="">Selecione</option>
            {roles
              .filter((role) => isAdmin || role !== 'administrador_ti')
              .map((role) => (
                <option key={role} value={role}>
                  {roleNames[role]}
                </option>
              ))}
          </select>
        )}
      </UserField>
    </>
  );
}
