'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  ShoppingCart,
  ReceiptText,
  ChartNoAxesCombined,
  PackageSearch,
  Target,
  Users,
  Database,
  ShieldCheck,
  Menu,
  LogOut,
  ChevronRight,
  X,
  Info,
  RefreshCw,
  Boxes,
  Landmark,
  LockKeyhole,
  CalendarDays,
  ChartNoAxesColumn,
  ChartPie,
} from 'lucide-react';
import { api, brl, timestamp } from './api';
import type { Me } from './types';
import { SalesView } from './sales-view';
import { LossView } from './loss-view';
import { CycleView } from './cycle-view';
import { TurnoverView } from './turnover-view';
import { LiquidityView } from './liquidity-view';
import { HorizontalView } from './horizontal-view';
import { VerticalView } from './vertical-view';
import { SalesTargets } from './sales-target-panel';
import { PurchasingCalculator } from './purchasing-calculator';
import { StoreFilter } from './store-filter';
import { validStoreFilter, singleStore } from '@/domain/filters';
import { month as monthInput } from '@/domain/validation';
import { IndustryPanel } from './industry-panel';
import { DataTable } from './data-table';
import { TargetPanel, ExpensePanel } from './forms';
import { UserPanel } from './user-panel';
import { IntegrationPanel } from './integration-panel';
import { StockPanel } from './stock-panel';
import { PasswordChange } from './password-change';
import { Button } from './ui/button';
import { EmptyState, Loading } from './ui/feedback';
import { ThemeToggle, useDark } from './ui/theme';
import { writeReportFilters } from './report-filters';
import { monthLabel } from './analytics-format';
import { Col, Num } from './ui/table';
const analytics = ['ciclo', 'giro', 'liquidez', 'horizontal', 'vertical'];
const nav = [
  {
    id: 'dashboard',
    title: 'Vendas, margens e rentabilidades',
    about: 'Quanto foi vendido, quanto custou repor e quanto sobrou, por dia, loja e seção.',
    icon: LayoutDashboard,
    permission: 'sales:read',
    group: 'Vendas e operação',
  },
  {
    id: 'metas',
    title: 'Metas da operação',
    about: 'Defina a meta de cada loja no mês e acompanhe o que já foi alcançado.',
    icon: Target,
    permission: 'targets:read',
    group: 'Vendas e operação',
  },
  {
    id: 'estoque',
    title: 'Gerenciamento de quebras',
    about: 'Produtos perdidos ou ajustados no estoque e quanto isso representa das vendas.',
    icon: PackageSearch,
    permission: 'sales:read',
    group: 'Vendas e operação',
  },
  {
    id: 'compras',
    title: 'Orçamento de compras',
    about: 'Simule o lucro de um produto e o valor necessário para repor o estoque.',
    icon: ShoppingCart,
    permission: 'budget:read',
    group: 'Vendas e operação',
  },
  {
    id: 'despesas',
    title: 'Despesas operacionais',
    about: 'Registre as despesas das lojas, divida valores e programe as que se repetem.',
    icon: ReceiptText,
    permission: 'expenses:read',
    group: 'Financeiro',
  },
  {
    id: 'dre',
    title: 'DRE gerencial',
    about:
      'Receitas, custos e despesas do mês. O resultado depende de componentes ainda em validação.',
    icon: ChartNoAxesCombined,
    permission: 'finance:read',
    group: 'Financeiro',
  },
  {
    id: 'ciclo',
    title: 'Ciclo operacional e financeiro',
    about: 'Quantos dias o dinheiro leva para voltar ao caixa depois de uma compra.',
    icon: RefreshCw,
    permission: 'finance:read',
    group: 'Financeiro',
  },
  {
    id: 'giro',
    title: 'Giro de estoque',
    about: 'Quantas vezes o estoque foi renovado e quais produtos estão parados.',
    icon: Boxes,
    permission: 'sales:read',
    group: 'Financeiro',
  },
  {
    id: 'liquidez',
    title: 'Liquidez',
    about: 'Se o que a empresa tem a receber e em caixa cobre o que ela precisa pagar.',
    icon: Landmark,
    permission: 'finance:read',
    group: 'Financeiro',
  },
  {
    id: 'horizontal',
    title: 'Análise horizontal',
    about: 'O que aumentou e o que diminuiu entre dois períodos.',
    icon: ChartNoAxesColumn,
    permission: 'finance:read',
    group: 'Análises',
  },
  {
    id: 'vertical',
    title: 'Análise vertical',
    about: 'Quanto cada seção, grupo e produto pesa no total das vendas.',
    icon: ChartPie,
    permission: 'finance:read',
    group: 'Análises',
  },
  {
    id: 'referencias',
    title: 'Referências do setor',
    about: 'Números publicados por ABRAS e APAS para comparar com os da empresa.',
    icon: Info,
    permission: 'targets:read',
    group: 'Análises',
  },
  {
    id: 'integracao',
    title: 'Integração',
    about: 'Situação da atualização automática dos dados que vêm do ERP.',
    icon: Database,
    permission: 'integration:read',
    group: 'Sistema',
  },
  {
    id: 'administracao',
    title: 'Administração',
    about: 'Contas de acesso ao Salina BI e histórico de operações.',
    icon: Users,
    permission: 'users:read',
    group: 'Sistema',
  },
  {
    id: 'auditoria',
    title: 'Auditoria',
    about: 'Quem fez cada alteração, quando e o que mudou.',
    icon: ShieldCheck,
    permission: 'audit:read',
    group: 'Sistema',
  },
];
const navGroups = [...new Set(nav.map((item) => item.group))];
const shortcuts = [
  { id: 'dashboard', label: 'Vendas' },
  { id: 'metas', label: 'Metas' },
  { id: 'estoque', label: 'Quebras' },
  { id: 'despesas', label: 'Despesas' },
];
function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
export function Workspace({ module }: { module: string }) {
  const search = useSearchParams(),
    router = useRouter();
  const [me, setMe] = useState<Me | null>(null),
    [error, setError] = useState(''),
    [mobile, setMobile] = useState(false),
    [narrow, setNarrow] = useState(false);
  const dark = useDark();
  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const initial = today(),
    start = search.get('start') || initial.slice(0, 7) + '-01',
    end = search.get('end') || initial,
    store = validStoreFilter(
      search.get('store'),
      me?.stores.map((s) => s.id),
    ),
    section = search.get('section') || '';
  useEffect(() => {
    if (search.has('store') && search.get('store') !== store) {
      const params = new URLSearchParams(search.toString());
      if (store) params.set('store', store);
      else params.delete('store');
      router.replace(`/${module}?${params}`, { scroll: false });
    }
  }, [search, store, router, module]);
  const loadMe = useCallback(() => {
    api<Me>('/api/me')
      .then(setMe)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(loadMe, [loadMe]);
  useEffect(() => {
    if (me) sidebar.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [me, module]);
  useEffect(() => {
    // Fecha a explicação aberta com Esc ou com um clique fora dela.
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      for (const help of document.querySelectorAll<HTMLDetailsElement>('.metric-help[open]'))
        if (event instanceof KeyboardEvent || !help.contains(event.target as Node))
          help.open = false;
    };
    // Em tela estreita a explicação fica no rodapé: o indicador sobe se ela for cobri-lo.
    const uncover = ({ target }: Event) => {
      if (!(target instanceof HTMLDetailsElement) || !target.matches('.metric-help[open]')) return;
      const text = target.querySelector('p');
      const tile = target.closest('dl > div') ?? target.parentElement;
      if (!text || !tile || getComputedStyle(text).position !== 'fixed') return;
      if (tile.getBoundingClientRect().bottom > text.getBoundingClientRect().top)
        tile.scrollIntoView({ block: 'center' });
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    document.addEventListener('toggle', uncover, true);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('toggle', uncover, true);
    };
  }, []);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 900px)');
    const resize = () => {
      setNarrow(media.matches);
      if (!media.matches) setMobile(false);
    };
    resize();
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (!mobile || !narrow) return;
    const links = sidebar.current?.querySelectorAll<HTMLElement>('a, button');
    const first = links?.[0],
      last = links?.[links.length - 1];
    first?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobile(false);
      if (event.key === 'Tab' && first && last) {
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', keydown);
    // O menu abre pelo topo no tablet e pela barra inferior no celular.
    const trigger = [
      menuButton.current,
      document.querySelector<HTMLElement>('.quick-nav > button'),
    ].find((button) => button?.checkVisibility());
    return () => {
      document.removeEventListener('keydown', keydown);
      trigger?.focus();
    };
  }, [mobile, narrow]);
  function filter(key: string, value: string, saved = false) {
    if (
      !saved &&
      document.querySelector('form[data-dirty="true"]') &&
      !window.confirm('Descartar as alterações não salvas antes de mudar os filtros?')
    )
      return false;
    const params = new URLSearchParams(search.toString());
    if (module !== 'metas') {
      params.set('start', start);
      params.set('end', end);
    } else if (key === 'month') {
      params.delete('start');
      params.delete('end');
    }
    if (value) params.set(key, value);
    else params.delete(key);
    if (key === 'store') params.delete('compare');
    if (module === 'metas') writeReportFilters(params);
    else router.push(`/${module}?${params}`, { scroll: false });
    return true;
  }
  function preset(value: string) {
    if (
      document.querySelector('form[data-dirty="true"]') &&
      !window.confirm('Descartar as alterações não salvas antes de mudar o período?')
    )
      return;
    const day = today(),
      d = Date.parse(day);
    let from = day,
      to = day;
    if (value === 'month') from = day.slice(0, 7) + '-01';
    if (value === 'yesterday') from = to = new Date(d - 86400000).toISOString().slice(0, 10);
    if (value === 'week') from = new Date(d - 6 * 86400000).toISOString().slice(0, 10);
    if (value === 'previous') {
      const first = Date.parse(day.slice(0, 7) + '-01');
      to = new Date(first - 86400000).toISOString().slice(0, 10);
      from = to.slice(0, 7) + '-01';
    }
    const p = new URLSearchParams(search.toString());
    p.set('start', from);
    p.set('end', to);
    router.push(`/${module}?${p}`, { scroll: false });
  }
  const current = nav.find((n) => n.id === module)!;
  const permitted = me?.permissions.includes(current.permission);
  const report = module === 'dashboard' || module === 'estoque' || analytics.includes(module);
  const knownSection = me?.sections.some((s) => String(s.id) === section) ? section : '';
  const operationalTargets = search.get('cadastro') === 'operacionais';
  const currentMonth = initial.slice(0, 7);
  const targetMonth = monthInput.safeParse(search.get('month') ?? search.get('start')?.slice(0, 7));
  const targetPeriod =
    targetMonth.success && targetMonth.data >= '1901-01' ? targetMonth.data : currentMonth;
  const targetStore = singleStore(store) || String(me?.stores[0]?.id ?? '');
  const shared = new URLSearchParams();
  for (const key of ['start', 'end', 'store', 'section']) {
    const value = search.get(key);
    if (value) shared.set(key, value);
  }
  const moduleHref = (id: string) =>
    id === 'metas'
      ? singleStore(store)
        ? `/metas?store=${store}`
        : '/metas'
      : id === 'dashboard' || !shared.size
        ? `/${id}`
        : `/${id}?${shared}`;
  const targetPage = (operational: boolean) => {
    const params = new URLSearchParams(search.toString());
    if (operational) params.set('cadastro', 'operacionais');
    else params.delete('cadastro');
    return params.size ? `/metas?${params}` : '/metas';
  };
  return (
    <div
      className="app-shell"
      onClickCapture={(event) => {
        if (
          (event.target as Element).closest('a') &&
          document.querySelector('form[data-dirty="true"]') &&
          !window.confirm('Descartar as alterações não salvas antes de navegar?')
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <a className="skip-link" href="#conteudo">
        Ir para o conteúdo
      </a>
      <aside
        ref={sidebar}
        id="main-navigation"
        inert={narrow && !mobile}
        className={`sidebar ${mobile ? 'is-open' : ''}`}
      >
        <div className="sidebar-head">
          <Link className="logo-block" href="/dashboard" onClick={() => setMobile(false)}>
            <Image
              src="/logo-salina.png"
              alt="Salina Supermercados"
              width={180}
              height={56}
              priority
            />
          </Link>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Fechar menu"
            onClick={() => setMobile(false)}
          >
            <X size={20} />
          </button>
        </div>
        <nav aria-label="Navegação principal">
          {navGroups.map((group) => {
            const items = nav.filter(
              (item) =>
                item.group === group &&
                item.id !== 'auditoria' &&
                me?.permissions.includes(item.permission),
            );
            return (
              items.length > 0 && (
                <div className="nav-group" key={group} role="group" aria-label={group}>
                  <span aria-hidden>{group}</span>
                  {items.map((item) => (
                    <Link
                      key={item.id}
                      href={moduleHref(item.id)}
                      className={module === item.id ? 'active' : ''}
                      aria-current={module === item.id ? 'page' : undefined}
                      onClick={() => setMobile(false)}
                    >
                      <item.icon size={18} />
                      <span>{item.title}</span>
                    </Link>
                  ))}
                </div>
              )
            );
          })}
        </nav>
      </aside>
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="Fechar navegação"
          tabIndex={-1}
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main-shell" inert={narrow && mobile}>
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              ref={menuButton}
              aria-label="Abrir navegação"
              aria-controls="main-navigation"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
            >
              <Menu size={20} />
            </button>
            <span>{current.group}</span>
            <ChevronRight size={15} aria-hidden />
            <strong>{current.title}</strong>
          </div>
          <div className="topbar-actions">
            <ThemeToggle />
            {me && <PasswordChange name={me.user.name} />}
            <button
              className="icon-button"
              aria-label="Sair da conta"
              title="Sair da conta"
              onClick={async () => {
                try {
                  await api('/api/auth/logout', { method: 'POST' });
                  router.push('/login');
                  router.refresh();
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <LogOut size={20} />
            </button>
          </div>
        </header>
        <main className="workspace" id="conteudo" tabIndex={-1}>
          <div className="page-heading">
            <h1>{current.title}</h1>
            <p>{current.about}</p>
          </div>
          {error && (
            <p className="error-message" role="alert">
              {error}
            </p>
          )}
          {!me ? (
            error ? (
              <Button variant="outline" onClick={() => window.location.reload()}>
                Tentar novamente
              </Button>
            ) : (
              <Loading>Carregando seu ambiente…</Loading>
            )
          ) : !permitted ? (
            <section className="panel">
              <EmptyState icon={LockKeyhole} title="Sua conta não tem acesso a esta tela">
                <p>Escolha outra opção no menu ou peça a liberação à equipe de TI.</p>
              </EmptyState>
            </section>
          ) : (
            <>
              {!report &&
                !['administracao', 'auditoria', 'referencias', 'integracao', 'metas'].includes(
                  module,
                ) && (
                  <section className="filters" aria-label="Filtros globais">
                    <label>
                      Período
                      <select value="custom" onChange={(e) => preset(e.target.value)}>
                        <option value="custom" disabled>
                          Personalizado
                        </option>
                        <option value="today">Hoje</option>
                        <option value="yesterday">Ontem</option>
                        <option value="week">Últimos 7 dias</option>
                        <option value="month">Mês atual</option>
                        <option value="previous">Mês anterior</option>
                      </select>
                    </label>
                    <label>
                      De
                      <input
                        aria-label="Data inicial"
                        type="date"
                        value={start}
                        onChange={(e) => filter('start', e.target.value)}
                      />
                    </label>
                    <label>
                      Até
                      <input
                        aria-label="Data final"
                        type="date"
                        value={end}
                        onChange={(e) => filter('end', e.target.value)}
                      />
                    </label>
                    <StoreFilter
                      stores={me.stores}
                      value={store}
                      onChange={(value) => filter('store', value)}
                    />
                    {module === 'dre' && (
                      <label>
                        Seção
                        <select value={section} onChange={(e) => filter('section', e.target.value)}>
                          <option value="">Todas as seções</option>
                          {me.sections.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </section>
                )}
              <div
                className="module-content"
                key={report ? module : `${module}:${start}:${end}:${store}:${section}`}
              >
                {module === 'dashboard' && (
                  <>
                    <SalesView me={me} store={store} section={section} dark={dark} />
                    <FinancialDefinitions />
                  </>
                )}
                <div className="form-panels" key={`${module}:${start.slice(0, 7)}:${store}`}>
                  {module === 'metas' && (
                    <>
                      <nav className="report-toggle target-tabs" aria-label="Cadastros de metas">
                        <Link
                          href={targetPage(false)}
                          aria-current={operationalTargets ? undefined : 'page'}
                        >
                          Metas de vendas
                        </Link>
                        <Link
                          href={targetPage(true)}
                          aria-current={operationalTargets ? 'page' : undefined}
                        >
                          Metas operacionais
                        </Link>
                      </nav>
                      <TargetFilters
                        key={`filters:${targetStore}:${targetPeriod}`}
                        me={me}
                        store={targetStore}
                        month={targetPeriod}
                        currentMonth={currentMonth}
                        onChange={filter}
                      />
                      {operationalTargets ? (
                        <TargetPanel
                          key={`${targetStore}:${targetPeriod}`}
                          me={me}
                          month={targetPeriod}
                          store={targetStore}
                          onSavedMonth={(value) => filter('month', value, true)}
                        />
                      ) : (
                        <SalesTargets
                          key={`${targetStore}:${targetPeriod}`}
                          me={me}
                          month={targetPeriod}
                          store={targetStore}
                          dark={dark}
                          onSavedMonth={(value) => filter('month', value, true)}
                        />
                      )}
                    </>
                  )}
                  {module === 'despesas' && (
                    <ExpensePanel me={me} month={start.slice(0, 7)} store={store} />
                  )}
                  {module === 'compras' && (
                    <PurchasingCalculator
                      me={me}
                      start={start}
                      end={end}
                      store={singleStore(store)}
                    />
                  )}
                </div>
                {module === 'administracao' && (
                  <>
                    {me.permissions.includes('audit:read') && (
                      <div className="report-actions">
                        <Link className="button button-outline" href="/auditoria">
                          <ShieldCheck size={17} />
                          Auditoria
                        </Link>
                      </div>
                    )}
                    <UserPanel me={me} onOwnChange={loadMe} />
                  </>
                )}
                {module === 'integracao' && (
                  <IntegrationPanel
                    me={me}
                    start={start}
                    end={end}
                    store={store}
                    section={section}
                  />
                )}{' '}
                {module === 'referencias' && <IndustryPanel me={me} month={start.slice(0, 7)} />}
                {module === 'auditoria' && <AuditPanel />}{' '}
                {module === 'estoque' && (
                  <>
                    <LossView me={me} store={store} section={section} dark={dark} />
                    <details className="panel">
                      <summary>Consultar estoque atual por produto</summary>
                      <StockPanel me={me} initialStore={singleStore(store)} />
                    </details>
                  </>
                )}{' '}
                {module === 'dre' && <DrePanel month={start.slice(0, 7)} store={store} />}
                {module === 'ciclo' && <CycleView me={me} store={store} dark={dark} />}
                {module === 'giro' && (
                  <TurnoverView me={me} store={store} section={knownSection} dark={dark} />
                )}
                {module === 'liquidez' && <LiquidityView dark={dark} />}
                {module === 'horizontal' && (
                  <HorizontalView me={me} store={store} section={knownSection} dark={dark} />
                )}
                {module === 'vertical' && (
                  <VerticalView me={me} store={store} section={knownSection} dark={dark} />
                )}
              </div>
            </>
          )}
        </main>
        <footer className="workspace-footer">
          <span>Salina BI</span>
          <span>Valores em reais · Horário de Brasília</span>
        </footer>
        {me && (
          <nav className="quick-nav" aria-label="Atalhos">
            {shortcuts.map(({ id, label }) => {
              const item = nav.find((entry) => entry.id === id)!;
              return (
                me.permissions.includes(item.permission) && (
                  <Link
                    key={id}
                    href={moduleHref(id)}
                    aria-current={module === id ? 'page' : undefined}
                  >
                    <item.icon size={21} />
                    {label}
                  </Link>
                )
              );
            })}
            <button
              type="button"
              aria-label="Menu: abrir navegação"
              aria-controls="main-navigation"
              aria-expanded={mobile}
              onClick={() => setMobile(true)}
            >
              <Menu size={21} />
              Menu
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
function TargetFilters({
  me,
  store,
  month,
  currentMonth,
  onChange,
}: {
  me: Me;
  store: string;
  month: string;
  currentMonth: string;
  onChange: (key: string, value: string) => boolean;
}) {
  const [searching, setSearching] = useState(false);
  return (
    <section className="panel report-toolbar" aria-label="Filtros de metas">
      <div className="report-fields">
        <label>
          Loja
          <select value={store} onChange={(event) => onChange('store', event.target.value)}>
            {me.stores.map((item) => (
              <option key={item.id} value={item.id}>
                Loja {item.id}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          aria-expanded={searching}
          onClick={() => setSearching(!searching)}
        >
          <CalendarDays size={17} />
          Pesquisar metas
        </Button>
        <div className="target-month">
          <span className="chip">{monthLabel(month)}</span>
          {month !== currentMonth && (
            <Button variant="ghost" onClick={() => onChange('month', '')}>
              Voltar ao mês atual
            </Button>
          )}
        </div>
      </div>
      {searching && (
        <form
          className="report-fields"
          onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get('searchMonth'));
            if (onChange('month', value)) setSearching(false);
          }}
        >
          <label>
            Mês da pesquisa
            <input type="month" name="searchMonth" min="1901-01" defaultValue={month} required />
          </label>
          <Button type="submit">Buscar</Button>
        </form>
      )}
    </section>
  );
}
function FinancialDefinitions() {
  return (
    <details className="panel">
      <summary>Apuração e critérios financeiros</summary>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Condição</th>
              <th>Alternativa disponível</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Receita líquida</td>
              <td>
                Disponível na contabilidade da rede, em meses inteiros e com saldo provisório.
              </td>
              <td>
                <Link className="text-button" href="/vertical">
                  Resultado sobre a receita líquida na Análise vertical
                </Link>
              </td>
            </tr>
            <tr>
              <td>CMV e margem contábil</td>
              <td>
                O CMV contábil existe para a rede, sem conferência de fechamento registrada no ERP.
                Custo médio e reposição não são equivalentes.
              </td>
              <td>
                Este painel usa o custo de reposição. O{' '}
                <Link className="text-button" href="/giro">
                  Giro de estoque
                </Link>{' '}
                usa o custo médio.
              </td>
            </tr>
            <tr>
              <td>Perdas operacionais</td>
              <td>
                Ajustes diretos conciliados com o controle da Loja 5 para os códigos 16 e 994.
              </td>
              <td>Consultar valores e percentuais no Gerenciamento de quebras.</td>
            </tr>
            <tr>
              <td>Ticket médio</td>
              <td>Quantidade de cupons válidos não homologada. Linhas de itens não são cupons.</td>
              <td>Vendas por loja e seção, sem denominador inventado.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  );
}
function DrePanel({ month, store }: { month: string; store: string }) {
  const [expense, setExpense] = useState<string | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    api<{ amount: string | null }>(`/api/expenses?month=${month}${store ? '&store=' + store : ''}`)
      .then((r) => setExpense(r.amount))
      .catch((e) => setError(e.message));
  }, [month, store]);
  return (
    <>
      <div className="callout">
        <p>
          Apuração incompleta. A DRE gerencial não é uma demonstração contábil oficial. O resultado
          líquido só aparece quando todos os componentes estiverem disponíveis.
        </p>
      </div>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      <div className="metric-row">
        <article className="metric">
          <span>Despesas registradas · {monthLabel(month)}</span>
          <strong className={expense === null ? 'is-empty' : undefined}>
            {expense === null ? 'Sem lançamentos cadastrados' : brl(expense)}
          </strong>
          <small>Soma das despesas lançadas no Salina BI para o mês</small>
        </article>
        <article className="metric metric-links">
          <span>Continuar em</span>
          <Link className="text-button" href={`/despesas?store=${store}&start=${month}-01`}>
            Despesas operacionais
          </Link>
          <Link className="text-button" href={`/compras?store=${store}&start=${month}-01`}>
            Calcular lucro bruto e reposição
          </Link>
        </article>
      </div>
      <details className="panel">
        <summary>Componentes pendentes do resultado</summary>
        <div className="panel-heading">
          <div>
            <h2>Composição do resultado</h2>
            <p>Mês de {monthLabel(month)}</p>
          </div>
          <span className="chip pending">Em conciliação</span>
        </div>
        <div className="table-scroll">
          <table className="report-table">
            <thead>
              <tr>
                <Col text>Linha</Col>
                <Col unit="currency">Valor</Col>
                <Col text>Origem e condição</Col>
              </tr>
            </thead>
            <tbody>
              {[
                ['Receita bruta', null, 'Composição no ERP em validação'],
                ['Deduções e devoluções', null, 'Classificação dos movimentos em validação'],
                ['Receita líquida', null, 'Depende das receitas e deduções'],
                ['CMV', null, 'Critério de custo não homologado'],
                ['Lucro bruto', null, 'Receita líquida − CMV'],
                [
                  'Despesas operacionais registradas',
                  expense,
                  'Lançamentos do Salina BI autorizados ao seu perfil',
                ],
                ['Resultado operacional', null, 'Cobertura financeira incompleta'],
                [
                  'Resultado financeiro',
                  null,
                  'Juros, receitas e despesas financeiras em validação',
                ],
                ['Tributos e ajustes', null, 'Composição e duplicidades em validação'],
                ['Resultado líquido gerencial', null, 'Apuração incompleta'],
              ].map(([name, value, origin]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <Num>{brl(value)}</Num>
                  <td className="text-cell muted">{origin}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
const auditActions: Record<string, string> = {
  access: 'Consulta',
  activate: 'Ativação',
  create: 'Inclusão',
  deactivate: 'Desativação',
  delete: 'Exclusão',
  enqueue: 'Pedido de atualização',
  export: 'Exportação',
  generate: 'Geração de despesas',
  login: 'Entrada no sistema',
  logout: 'Saída do sistema',
  password_change: 'Troca de senha',
  password_reset: 'Redefinição de senha',
  register_publication: 'Registro de publicação',
  retry: 'Nova tentativa',
  revise: 'Revisão de modelo',
  simulate: 'Simulação',
  'status:active': 'Reativação',
  'status:ended': 'Encerramento',
  'status:paused': 'Pausa',
  synchronize: 'Atualização de dados',
  update: 'Alteração',
};
const auditEntities: Record<string, string> = {
  Analytics: 'Análise',
  CashScenario: 'Cenário de caixa',
  Expense: 'Despesa',
  Indicator: 'Indicador',
  IndustryReference: 'Referência do setor',
  InventoryAdjustment: 'Quebra',
  Operation: 'Tela ou relatório',
  PurchasePlan: 'Orçamento de compras',
  RecurringExpense: 'Despesa recorrente',
  SalesTargetRevision: 'Meta de vendas',
  Session: 'Sessão',
  Setting: 'Configuração',
  SyncJob: 'Pedido de atualização',
  SyncRun: 'Atualização de dados',
  Target: 'Meta operacional',
  User: 'Conta de acesso',
};
function AuditPanel() {
  const [rows, setRows] = useState<
      {
        id: string;
        actorId: string;
        actorName: string;
        before: unknown;
        after: unknown;
        action: string;
        entity: string;
        entityId: string;
        createdAt: string;
      }[]
    >([]),
    [error, setError] = useState('');
  useEffect(() => {
    api<typeof rows>('/api/audit')
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Operações recentes</h2>
          <p>As 100 operações mais recentes, com autor e histórico dos dados alterados.</p>
        </div>
      </div>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      <DataTable
        rows={rows}
        columns={[
          {
            accessorKey: 'createdAt',
            header: 'Data e hora',
            cell: ({ getValue }) => timestamp(getValue() as string),
          },
          {
            accessorKey: 'action',
            header: 'Operação',
            cell: ({ getValue }) => auditActions[String(getValue())] ?? String(getValue()),
          },
          {
            accessorKey: 'entity',
            header: 'Cadastro',
            cell: ({ getValue }) => auditEntities[String(getValue())] ?? String(getValue()),
          },
          { accessorKey: 'actorName', header: 'Autor' },
          { accessorKey: 'entityId', header: 'Registro' },
          {
            id: 'changes',
            header: 'Histórico',
            cell: ({ row }) =>
              row.original.before || row.original.after ? (
                <details className="audit-details">
                  <summary>Ver alterações</summary>
                  <pre>
                    {JSON.stringify(
                      { antes: row.original.before, depois: row.original.after },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              ) : (
                '—'
              ),
          },
        ]}
      />
    </section>
  );
}
