'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { normalizeName } from '@/domain/indicators';
import { passwordMinLength } from '@/domain/credentials';
import { roleName, userCreateInput } from '@/domain/users';
import { api } from './api';
import { DataTable } from './data-table';
import type { Me } from './types';
import { Button } from './ui/button';
import { Notice } from './ui/feedback';
import { revealForm } from './ui/reveal';
import { UserDialog, type Account } from './user-dialog';
import { UserField, UserFields } from './user-fields';
import { UserProfileDialog, lastLoginText } from './user-profile-dialog';

type Dialog = { kind: 'details' | 'edit' | 'deactivate' | 'password'; id: string };
const empty = { name: '', username: '', email: '', role: '' as 'diretoria', password: '' };

export function UserPanel({ me, onOwnChange }: { me: Me; onOwnChange: () => void }) {
  const [rows, setRows] = useState<Account[]>([]),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [query, setQuery] = useState(''),
    [situation, setSituation] = useState(''),
    [visible, setVisible] = useState(false),
    [dialog, setDialog] = useState<Dialog | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof userCreateInput>, unknown, z.output<typeof userCreateInput>>({
    resolver: zodResolver(userCreateInput),
    defaultValues: empty,
  });
  useEffect(() => {
    api<Account[]>('/api/users')
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);
  const ownId = me.user.id;
  const isAdmin = me.permissions.includes('users:reset_password');
  const canActivate = me.permissions.includes('users:activate');
  const shown = useMemo(() => {
    const term = normalizeName(query);
    return rows.filter(
      (row) =>
        (!situation ||
          (situation === 'pending'
            ? row.mustChangePassword
            : row.active === (situation === 'on'))) &&
        [row.name, row.username, row.email ?? ''].some((text) =>
          normalizeName(text).includes(term),
        ),
    );
  }, [rows, query, situation]);
  const done = async (message: string, id?: string) => {
    setError('');
    setNotice(message);
    if (id === ownId) onOwnChange();
    try {
      setRows(await api('/api/users'));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // As células só se mantêm montadas, e devolvem o foco ao fechar o diálogo, com colunas estáveis.
  const columns = useMemo<ColumnDef<Account>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Nome',
        cell: ({ row: { original: user } }) => (
          <span className="user-name">
            {user.name}
            {user.id === ownId && <small>Sua conta</small>}
          </span>
        ),
      },
      { accessorKey: 'username', header: 'Usuário' },
      {
        accessorKey: 'role',
        header: 'Perfil',
        cell: ({ getValue }) => roleName(getValue<string>()),
      },
      {
        accessorKey: 'lastLogin',
        header: 'Último acesso',
        cell: ({ getValue }) => lastLoginText(getValue<string | null>()),
      },
      {
        accessorKey: 'active',
        header: 'Situação',
        cell: ({ row: { original: user } }) => (
          <span className="user-status">
            <span className={`chip ${user.active ? 'positive' : 'neutral'}`}>
              {user.active ? 'Ativo' : 'Inativo'}
            </span>
            {user.mustChangePassword && <span className="chip pending">Senha padrão</span>}
          </span>
        ),
      },
      {
        id: 'activeAction',
        header: 'Ação',
        cell: ({ row: { original: user } }) => (
          <div className="row-actions">
            <Button variant="ghost" onClick={() => setDialog({ kind: 'details', id: user.id })}>
              Ver
            </Button>
            {(isAdmin || user.role !== 'administrador_ti') && (
              <Button variant="ghost" onClick={() => setDialog({ kind: 'edit', id: user.id })}>
                Editar
              </Button>
            )}
            {user.id !== ownId && isAdmin && (
              <Button variant="ghost" onClick={() => setDialog({ kind: 'password', id: user.id })}>
                Redefinir senha
              </Button>
            )}
            {user.id !== ownId &&
              canActivate &&
              (user.active ? (
                <Button
                  variant="danger"
                  onClick={() => setDialog({ kind: 'deactivate', id: user.id })}
                >
                  Desativar
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  onClick={async () => {
                    try {
                      setError('');
                      setNotice('');
                      await api('/api/users/' + user.id, {
                        method: 'PATCH',
                        body: JSON.stringify({ active: true }),
                      });
                      setRows(await api('/api/users'));
                      setNotice(`Conta de ${user.name} ativada.`);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  Ativar
                </Button>
              ))}
          </div>
        ),
      },
    ],
    [ownId, isAdmin, canActivate],
  );
  const selected = dialog && rows.find((row) => row.id === dialog.id);
  return (
    <>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {notice && <Notice onClose={() => setNotice('')}>{notice}</Notice>}
      {selected && (dialog.kind === 'details' || dialog.kind === 'edit') && (
        <UserProfileDialog
          key={dialog.id}
          user={selected}
          editing={dialog.kind === 'edit'}
          isAdmin={isAdmin}
          onEdit={
            isAdmin || selected.role !== 'administrador_ti'
              ? () => setDialog({ kind: 'edit', id: selected.id })
              : undefined
          }
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      {selected && (dialog.kind === 'deactivate' || dialog.kind === 'password') && (
        <UserDialog
          kind={dialog.kind}
          user={selected}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Usuários cadastrados</h2>
            <p>
              Toda conta ativa vê e altera todas as informações. Cada acesso e cada alteração ficam
              registrados.
            </p>
          </div>
          <Button variant="outline" onClick={() => revealForm(formRef.current)}>
            <UserPlus size={17} />
            Novo usuário
          </Button>
        </div>
        <div className="list-search user-filters">
          <label className="search-label">
            Pesquisar usuário
            <input
              type="search"
              value={query}
              placeholder="Nome, usuário ou e-mail"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            Situação
            <select value={situation} onChange={(e) => setSituation(e.target.value)}>
              <option value="">Todas</option>
              <option value="on">Ativas</option>
              <option value="off">Inativas</option>
              <option value="pending">Com senha padrão</option>
            </select>
          </label>
        </div>
        <DataTable rows={shown} columns={columns} />
      </section>
      <section className="panel">
        <div className="panel-heading">
          <h2>Cadastrar usuário</h2>
        </div>
        <form
          ref={formRef}
          className="form-grid"
          noValidate
          onSubmit={handleSubmit(async (values) => {
            try {
              setError('');
              setNotice('');
              await api('/api/users', { method: 'POST', body: JSON.stringify(values) });
              // Sem argumento, o navegador também esquece que os campos foram preenchidos.
              reset();
              setVisible(false);
              await done(
                `Conta de ${values.name} cadastrada. No primeiro acesso, a pessoa troca a senha padrão por uma pessoal.`,
              );
            } catch (e) {
              setError((e as Error).message);
            }
          })}
        >
          <UserFields register={register} errors={errors} isAdmin={isAdmin} />
          <UserField
            label="Senha padrão"
            error={errors.password?.message}
            hint="user-password-hint"
          >
            {(props) => (
              <input
                type={visible ? 'text' : 'password'}
                {...register('password')}
                {...props}
                autoComplete="new-password"
                maxLength={200}
                required
              />
            )}
          </UserField>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={visible}
              onChange={(event) => setVisible(event.target.checked)}
            />
            Mostrar senha
          </label>
          <p className="source-note span-all" id="user-password-hint">
            A senha padrão precisa de pelo menos {passwordMinLength} caracteres e vale só até o
            primeiro acesso, quando a pessoa cria a própria. O perfil identifica a função e não
            limita o acesso: a conta consulta e altera dados das lojas 1, 3, 4 e 5, inclusive
            despesas sensíveis e usuários. Somente o administrador redefine senhas, ativa ou
            desativa contas e cadastra outro administrador.
          </p>
          <div className="form-actions">
            <Button type="submit" loading={isSubmitting}>
              Cadastrar usuário
            </Button>
          </div>
        </form>
      </section>
    </>
  );
}
