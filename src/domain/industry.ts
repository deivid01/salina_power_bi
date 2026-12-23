import { z } from 'zod';
export const officialUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    [
      'www.abras.com.br',
      'abras.com.br',
      'superhiper.abras.com.br',
      'apas.com.br',
      'www.apas.com.br',
    ].includes(url.hostname)
  );
}, 'Informe uma publicação HTTPS oficial da ABRAS ou APAS.');
export const referenceInput = z
  .object({
    organization: z.enum(['ABRAS', 'APAS']),
    metricKey: z.string().regex(/^[a-z_]{2,50}$/),
    name: z.string().trim().min(2).max(100),
    value: z
      .string()
      .regex(/^-?\d{1,10}(\.\d{1,6})?$/)
      .nullable(),
    unit: z.enum(['percentage', 'currency', 'quantity', 'ratio']),
    period: z.string().trim().min(4).max(80),
    publishedDate: z.iso.date().nullable(),
    sourceUrl: officialUrl,
    methodology: z.string().trim().min(20).max(2000),
    category: z
      .enum(['rentabilidade', 'perdas', 'eficiencia', 'vendas', 'precos', 'outros'])
      .default('outros'),
    aliases: z.string().trim().max(500).default(''),
    publicationTitle: z.string().trim().max(200).default(''),
    referenceYear: z.number().int().min(1990).max(2100).nullable().default(null),
    documentType: z.enum(['pesquisa', 'noticia', 'metodologia']).default('pesquisa'),
    classification: z
      .enum(['historical_average', 'sector_observation', 'methodology', 'recommendation'])
      .default('sector_observation'),
    revisionOf: z.string().optional(),
  })
  .strict()
  .refine(
    (v) =>
      new URL(v.sourceUrl).hostname.includes(
        v.organization === 'ABRAS' ? 'abras.com.br' : 'apas.com.br',
      ),
    'Organização e fonte não correspondem.',
  );
export type IndustryReference = {
  id: string;
  organization: string;
  metricKey: string;
  name: string;
  value: string | null;
  unit: string;
  period: string;
  publishedDate: string | null;
  sourceUrl: string;
  methodology: string;
  verification: string;
  revisionOf: string | null;
  category: string;
  aliases: string;
  publicationTitle: string;
  referenceYear: number | null;
  documentType: string;
  classification: string;
};
export const classifications: Record<string, string> = {
  historical_average: 'Média histórica observada',
  sector_observation: 'Observação setorial',
  methodology: 'Metodologia',
  recommendation: 'Recomendação expressa da publicação',
};
export const categories: Record<string, string> = {
  rentabilidade: 'Rentabilidade',
  perdas: 'Perdas',
  eficiencia: 'Eficiência',
  vendas: 'Vendas',
  precos: 'Preços',
  outros: 'Outros',
};
import { normalizeName } from './indicators';
export function industryConcept(value: string) {
  const label = normalizeName(value);
  if (/lucro liquido|margem liquida|rentabilidade liquida/.test(label)) return 'net_profit';
  if (/hortifruti|hortifrut|flvo?\b/.test(label)) return 'flvo_loss';
  if (/margem bruta/.test(label)) return 'gross_margin';
  if (/perda|quebra/.test(label)) return 'loss';
  if (/eficiencia/.test(label)) return 'efficiency';
  if (/crescimento|venda|faturamento/.test(label)) return 'ivs';
  if (/preco|inflacao/.test(label)) return 'ips';
  return null;
}
export function comparableReference(
  indicator: { id: string; name: string },
  reference: Pick<IndustryReference, 'metricKey' | 'unit' | 'value'>,
  unit: string,
) {
  const key = industryConcept(indicator.name);
  return (
    reference.value !== null &&
    reference.unit === unit &&
    reference.metricKey !== 'flvo_loss' &&
    (indicator.id === reference.metricKey || key === reference.metricKey)
  );
}
