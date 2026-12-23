import Decimal from 'decimal.js';
import { ratio } from './financial';
import type { BalanceSheet } from './finance';
import { monthWindow } from './sales-targets';

export type Account = {
  code: string;
  name: string;
  level: number;
  opening: string;
  debit: string;
  credit: string;
  closing: string;
};
export type Ledger = Map<string, Account>;
export const ledger = (accounts: Account[]): Ledger =>
  new Map(accounts.map((account) => [account.code, account]));

const zero = new Decimal(0);
// Contas devedoras têm saldo positivo no ERP; credoras, negativo.
const closing = (accounts: Ledger, code: string) =>
  new Decimal(accounts.get(code)?.closing ?? 0).plus(0);
const movement = (accounts: Ledger, code: string) => {
  const account = accounts.get(code);
  return account ? new Decimal(account.debit).minus(account.credit) : zero;
};

export type MonthStatus = 'closed' | 'provisional' | 'open';
/* O ERP não registra conferência de fechamento. "Encerrado" exige os lançamentos de encerramento do
   exercício; "aberto" é o mês corrente ou sem receita lançada; os demais são provisórios. */
export function monthStatus(accounts: Ledger, month: string, today: string): MonthStatus {
  const revenue = accounts.get('3');
  if (
    revenue &&
    new Decimal(revenue.closing).isZero() &&
    new Decimal(revenue.opening).abs().gt(0) &&
    !movement(accounts, '3').isZero()
  )
    return 'closed';
  if (monthWindow(month).end >= today || movement(accounts, '3.1.1').isZero()) return 'open';
  return 'provisional';
}
// O encerramento zera as contas de resultado e impede ler receita, custo e despesa do mês.
export const resultAvailable = (status: MonthStatus) => status === 'provisional';

export function balanceSheet(accounts: Ledger): BalanceSheet {
  const asset = (code: string) => closing(accounts, code).toFixed(6);
  const liability = (code: string) => closing(accounts, code).neg().plus(0).toFixed(6);
  return {
    currentAssets: asset('1.1'),
    inventories: asset('1.1.5'),
    cash: asset('1.1.1'),
    longTermReceivables: asset('1.2.1'),
    currentLiabilities: liability('2.1'),
    nonCurrentLiabilities: liability('2.2'),
  };
}
export const accountsOf = (accounts: Ledger, parent: string, liability = false) =>
  [...accounts.values()]
    .filter(
      (account) =>
        account.code.startsWith(parent + '.') &&
        account.level === (accounts.get(parent)?.level ?? 0) + 1,
    )
    .sort((a, b) => (a.code < b.code ? -1 : 1))
    .map((account) => ({
      code: account.code,
      name: account.name.trim(),
      value: (liability ? new Decimal(account.closing).neg() : new Decimal(account.closing))
        .plus(0)
        .toFixed(6),
    }))
    .filter((account) => !new Decimal(account.value).isZero());

export const statementLines = [
  { key: 'grossRevenue', name: 'Receita bruta', total: false },
  { key: 'deductions', name: 'Deduções da receita', total: false },
  { key: 'netRevenue', name: 'Receita líquida', total: true },
  { key: 'cogs', name: 'CMV contábil', total: false },
  { key: 'grossProfit', name: 'Lucro bruto', total: true },
  { key: 'payroll', name: 'Despesas com pessoal', total: false },
  { key: 'selling', name: 'Despesas com vendas', total: false },
  { key: 'general', name: 'Despesas gerais e administrativas', total: false },
  { key: 'taxExpenses', name: 'Despesas tributárias', total: false },
  { key: 'operatingExpenses', name: 'Total de despesas operacionais', total: true },
  { key: 'otherIncome', name: 'Outras receitas e resultados', total: false },
  { key: 'operatingResult', name: 'Resultado operacional', total: true },
  { key: 'financialResult', name: 'Resultado financeiro', total: false },
  { key: 'incomeTax', name: 'IRPJ e CSLL', total: false },
  { key: 'netIncome', name: 'Resultado líquido', total: true },
] as const;
export type StatementKey = (typeof statementLines)[number]['key'];
export type Statement = Record<StatementKey, string>;

export function incomeStatement(months: Ledger[]): Statement {
  const debit = (code: string) =>
    months.reduce((sum, accounts) => sum.plus(movement(accounts, code)), zero);
  const credit = (code: string) => debit(code).neg();
  const grossRevenue = credit('3.1.1');
  const deductions = debit('3.1.2');
  const netRevenue = grossRevenue.minus(deductions);
  const cogs = debit('4');
  const grossProfit = netRevenue.minus(cogs);
  const financialExpenses = debit('5.1.4');
  const operatingExpenses = debit('5.1').minus(financialExpenses);
  const payroll = debit('5.1.1');
  const selling = debit('5.1.2');
  const taxExpenses = debit('5.1.3');
  const financialResult = credit('3.1.3').minus(financialExpenses);
  const incomeTax = debit('5.8');
  const netIncome = credit('3').plus(credit('4')).plus(credit('5'));
  // Tudo que não pertence às demais linhas, para que a soma feche com as contas 3, 4 e 5.
  const otherIncome = netIncome
    .minus(grossProfit)
    .plus(operatingExpenses)
    .minus(financialResult)
    .plus(incomeTax);
  const values: Record<StatementKey, Decimal> = {
    grossRevenue,
    deductions,
    netRevenue,
    cogs,
    grossProfit,
    payroll,
    selling,
    general: operatingExpenses.minus(payroll).minus(selling).minus(taxExpenses),
    taxExpenses,
    operatingExpenses,
    otherIncome,
    operatingResult: grossProfit.minus(operatingExpenses).plus(otherIncome),
    financialResult,
    incomeTax,
    netIncome,
  };
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value.plus(0).toFixed(6)]),
  ) as Statement;
}
export const overNetRevenue = (statement: Statement) =>
  statementLines.map((line) => ({
    ...line,
    value: statement[line.key],
    share: ratio(statement[line.key], statement.netRevenue),
  }));
