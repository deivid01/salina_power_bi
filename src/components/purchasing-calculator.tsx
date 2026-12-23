'use client';
import { useEffect, useRef, useState } from 'react';
import { api, brl, timestamp } from './api';
import { decimalInput } from '@/domain/numbers';
import { calculatePurchase } from '@/domain/purchasing';
import { Button } from './ui/button';
import { LoadingInline } from './ui/feedback';
import type { Me } from './types';
type Product = { COD_PRODUTO: string; DES_PRODUTO: string; DES_UNIDADE_VENDA: string };
type Details = Product & {
  REPLACEMENT_COST: string | null;
  SELLING_PRICE: string | null;
  readAt: string;
  costSource: string;
  periodSales: {
    quantity: string | null;
    complete: boolean;
    missingCount: number;
    supported: boolean;
  };
};
export function PurchasingCalculator({
  me,
  store,
  start,
  end,
}: {
  me: Me;
  store: string;
  start: string;
  end: string;
}) {
  const [storeId, setStoreId] = useState(store || String(me.stores[0]?.id)),
    [query, setQuery] = useState(''),
    [product, setProduct] = useState<Product | null>(null),
    [matches, setMatches] = useState<Product[]>([]),
    [details, setDetails] = useState<Details | null>(null),
    [unitCost, setUnitCost] = useState(''),
    [sellingPrice, setSellingPrice] = useState(''),
    [sold, setSold] = useState(''),
    [replenish, setReplenish] = useState<string | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [unitConfirmed, setUnitConfirmed] = useState(false),
    [basis, setBasis] = useState('Custo unitário informado manualmente');
  const request = useRef(0);
  useEffect(() => {
    if (query.trim().length < 3 || product) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      api<Product[]>(`/api/products?q=${encodeURIComponent(query)}&store=${storeId}`, {
        signal: abort.signal,
      })
        .then((rows) => {
          if (!abort.signal.aborted) setMatches(rows);
        })
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        });
    }, 400);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, storeId, product]);
  async function selectProduct(row: Product, nextStore = storeId) {
    const id = ++request.current;
    setProduct(row);
    setQuery(row.DES_PRODUTO);
    setMatches([]);
    setDetails(null);
    setUnitConfirmed(false);
    setUnitCost('');
    setSellingPrice('');
    setSold('');
    setReplenish(null);
    setBasis('Custo unitário informado manualmente');
    setError('');
    setBusy(true);
    try {
      const data = await api<Details>(
        `/api/products?product=${encodeURIComponent(row.COD_PRODUTO)}&store=${nextStore}&start=${start}&end=${end}`,
      );
      if (id !== request.current) return;
      setDetails(data);
      if (data.SELLING_PRICE != null) setSellingPrice(data.SELLING_PRICE.replace('.', ','));
      if (data.periodSales.quantity != null) setSold(data.periodSales.quantity.replace('.', ','));
    } catch (e) {
      if (id === request.current) setError((e as Error).message);
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  function reset() {
    request.current++;
    setQuery('');
    setProduct(null);
    setDetails(null);
    setUnitConfirmed(false);
    setMatches([]);
    setUnitCost('');
    setSellingPrice('');
    setSold('');
    setReplenish(null);
    setError('');
    setBusy(false);
    setBasis('Custo unitário informado manualmente');
  }
  let result: ReturnType<typeof calculatePurchase> | null = null;
  let invalid = '';
  if ([unitCost, sellingPrice, sold, replenish ?? sold].every((v) => v !== '')) {
    try {
      result = calculatePurchase({
        unitCost: decimalInput(unitCost),
        sellingPrice: decimalInput(sellingPrice),
        soldQuantity: decimalInput(sold),
        replenishmentQuantity: decimalInput(replenish ?? sold),
      });
    } catch {
      invalid = 'Informe valores não negativos, com até seis casas decimais.';
    }
  }
  return (
    <section className="panel purchasing-calculator">
      <div className="panel-heading">
        <div>
          <h2>Lucro bruto e reposição por produto</h2>
          <p>Busque um produto cadastrado ou digite os valores para simular.</p>
        </div>
        <Button variant="ghost" onClick={reset}>
          Limpar cálculo
        </Button>
      </div>
      <div className="calculator-fields">
        <div
          className="calculator-product"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setMatches([]);
          }}
        >
          <label>
            Produto
            <input
              value={query}
              placeholder="Código, código de barras, descrição ou nome manual"
              onChange={(e) => {
                reset();
                setQuery(e.target.value);
              }}
            />
          </label>
          {matches.length > 0 && (
            <ul className="product-results" aria-label="Produtos encontrados">
              {matches.map((row) => (
                <li key={row.COD_PRODUTO}>
                  <button type="button" onClick={() => void selectProduct(row)}>
                    {row.COD_PRODUTO} · {row.DES_PRODUTO}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label>
          Loja
          <select
            value={storeId}
            onChange={(e) => {
              const next = e.target.value;
              setStoreId(next);
              if (product) void selectProduct(product, next);
              else {
                setDetails(null);
                setMatches([]);
              }
            }}
          >
            {me.stores.map((s) => (
              <option value={s.id} key={s.id}>
                Loja {s.id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Custo unitário (R$)
          <input
            inputMode="decimal"
            value={unitCost}
            onChange={(e) => {
              setUnitCost(e.target.value);
              setBasis('Custo unitário informado manualmente');
            }}
          />
        </label>
        <label>
          Preço de venda (R$)
          <input
            inputMode="decimal"
            value={sellingPrice}
            onChange={(e) => setSellingPrice(e.target.value)}
          />
        </label>
        <label>
          Quantidade vendida
          <input inputMode="decimal" value={sold} onChange={(e) => setSold(e.target.value)} />
        </label>
        <label>
          Quantidade para repor
          <input
            inputMode="decimal"
            value={replenish ?? sold}
            onChange={(e) => setReplenish(e.target.value)}
          />
        </label>
      </div>
      {busy && <LoadingInline>Consultando produto da loja selecionada…</LoadingInline>}
      {error && (
        <p className="error-message" role="alert">
          {error} Você pode informar os valores manualmente.
        </p>
      )}
      {details && (
        <div className="product-source">
          <p>
            Loja {storeId} · unidade de venda: {details.DES_UNIDADE_VENDA} · consulta em{' '}
            {timestamp(details.readAt)}
          </p>
          <p>{details.costSource}</p>
          {details.REPLACEMENT_COST !== null && (
            <div>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={unitConfirmed}
                  onChange={(e) => setUnitConfirmed(e.target.checked)}
                />
                Conferi que o custo de reposição corresponde a uma unidade de venda (
                {details.DES_UNIDADE_VENDA}).
              </label>
              <Button
                variant="outline"
                disabled={!unitConfirmed}
                onClick={() => {
                  setUnitCost(details.REPLACEMENT_COST!.replace('.', ','));
                  setBasis('Estimativa de reposição unitária do ERP, adotada nesta simulação');
                }}
              >
                Usar reposição estimada: {brl(details.REPLACEMENT_COST)}
              </Button>
            </div>
          )}
          {!details.periodSales.complete && (
            <p>
              Vendas de {start} a {end}: cobertura incompleta ({details.periodSales.missingCount}{' '}
              leituras pendentes). Quantidade não preenchida pelo ERP.
            </p>
          )}
          {!details.periodSales.supported && (
            <p>
              Consulta de quantidade por produto limitada a 31 dias. Informe a quantidade
              manualmente ou reduza o período.
            </p>
          )}
        </div>
      )}
      <p className="source-note">{basis}. Reposição do ERP não é cotação atual de fornecedor.</p>
      {invalid && (
        <p role="alert" className="error-message">
          {invalid}
        </p>
      )}
      {!result && !invalid && (
        <p className="calculator-hint">
          Preencha custo, preço e quantidade vendida para ver o resultado.
        </p>
      )}
      <div className={`calculator-results${result ? '' : ' is-empty'}`} aria-live="polite">
        {(
          [
            ['Receita de vendas', result?.revenue],
            ['Custo estimado dos itens vendidos', result?.cogs],
            ['Lucro bruto estimado', result?.grossProfit],
            [
              'Margem bruta estimada',
              result?.margin === null
                ? 'Sem receita para calcular'
                : result
                  ? result.margin!.replace('.', ',') + '%'
                  : undefined,
            ],
            ['Custo de reposição', result?.replenishmentCost],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value == null ? '—' : label.startsWith('Margem') ? value : brl(value)}</strong>
          </div>
        ))}
      </div>
      <small className="muted">
        Estimativa sem despesas operacionais, tributos, perdas e ajustes financeiros. Não representa
        lucro líquido nem caixa disponível. Nenhum pedido é criado no ERP.
      </small>
    </section>
  );
}
