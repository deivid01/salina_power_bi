'use client';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import type { Role } from '@/domain/access';
import { displayUsername } from '@/domain/credentials';
import { roleName, userProfileInput } from '@/domain/users';
import { api, timestamp } from './api';
import { Button } from './ui/button';
import type { Account } from './user-dialog';
import { UserFields } from './user-fields';

export const lastLoginText = (value: string | null) => (value ? timestamp(value) : 'Nunca acessou');

export function UserProfileDialog({
  user,
  editing,
  isAdmin,
  onEdit,
  onClose,
  onDone,
}: {
  user: Account;
  editing: boolean;
  isAdmin: boolean;
  onEdit?: () => void;
  onClose: () => void;
  onDone: (message: string, id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof userProfileInput>, unknown, z.output<typeof userProfileInput>>({
    resolver: zodResolver(userProfileInput),
    defaultValues: {
      name: user.name,
      username: displayUsername(user.username),
      email: user.email ?? '',
      role: user.role as Role,
    },
  });
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // Ao passar dos dados para a edição, o botão que tinha o foco deixa de existir.
    if (editing) element?.querySelector('input')?.focus();
  }, [editing]);
  async function save(values: z.output<typeof userProfileInput>) {
    setError('');
    try {
      await api('/api/users/' + user.id, {
        method: 'PATCH',
        body: JSON.stringify(values),
        signal: AbortSignal.timeout(15000),
      });
      dialog.current?.close();
      onDone(`Dados de ${values.name} atualizados.`, user.id);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  const facts = [
    ['Nome', user.name],
    ['Nome de usuário', displayUsername(user.username)],
    ['E-mail', user.email ?? 'Não informado'],
    ['Perfil', roleName(user.role)],
    ['Acesso', `Completo, lojas ${user.storeIds.join(', ')}`],
    ['Situação', user.active ? 'Ativa' : 'Inativa'],
    ['Senha', user.mustChangePassword ? 'Padrão, com troca pendente' : 'Sem troca pendente'],
    ['Último acesso', lastLoginText(user.lastLogin)],
    ['Cadastro', timestamp(user.createdAt)],
  ];
  return (
    <dialog
      ref={dialog}
      className="password-dialog"
      aria-labelledby="user-profile-title"
      onCancel={(event) => {
        if (isSubmitting) event.preventDefault();
      }}
      onClose={onClose}
    >
      <h2 id="user-profile-title">{editing ? `Editar ${user.name}` : 'Dados do usuário'}</h2>
      {editing ? (
        <form noValidate onSubmit={(event) => void handleSubmit(save)(event)}>
          <UserFields register={register} errors={errors} isAdmin={isAdmin} />
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          <div className="form-actions">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => dialog.current?.close()}
            >
              Cancelar
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Salvar alterações
            </Button>
          </div>
        </form>
      ) : (
        <>
          <dl className="user-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="form-actions">
            {onEdit && (
              <Button variant="outline" onClick={onEdit}>
                Editar
              </Button>
            )}
            <Button onClick={() => dialog.current?.close()}>Fechar</Button>
          </div>
        </>
      )}
    </dialog>
  );
}
