'use client';
import { useState } from 'react';
import { api, timestamp } from './api';
import { Button } from './ui/button';
import type { Me } from './types';
type Row = {
  COD_LOJA: number;
  COD_PRODUTO: string;
  DES_PRODUTO: string;
  DES_UNIDADE_VENDA: string;
  QTD_EST_ATUAL: number | null;
  DTA_ULT_MOV_VENDA: string | null;
  DTA_ALTERACAO: string | null;
};
export function StockPanel({ me, initialStore }: { me: Me; initialStore: string }) {
  const [product, setProduct] = useState(''),
    [store, setStore] = useState(initialStore || String(me.stores[0]?.id || '')),
    [result, setResult] = useState<{
      rows: Row[];
      readAt: string;
      source: string;
      definition: string;
    } | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Consultar estoque no ERP</h2>
            <p>Pesquisa exata pelo código interno do produto, preservando os zeros à esquerda.</p>
          </div>
        </div>
        <form
          className="inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setResult(null);
            setLoading(true);
            try {
              setResult(
                await api(`/api/stock?product=${encodeURIComponent(product)}&store=${store}`),
              );
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setLoading(false);
            }
          }}
        >
          <label>
            Código do produto
            <input
              required
              pattern="[0-9]{1,20}"
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              inputMode="numeric"
            />
          </label>
          <label>
            Loja
            <select value={store} onChange={(e) => setStore(e.target.value)}>
              {me.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  Loja {s.id}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={loading} type="submit">
            {loading ? 'Consultando…' : 'Consultar estoque'}
          </Button>
        </form>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        {result && (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Descrição</th>
                    <th>Loja</th>
                    <th className="num">Quantidade</th>
                    <th>Unidade</th>
                    <th>Última movimentação de venda</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.length ? (
                    result.rows.map((row) => (
                      <tr key={row.COD_PRODUTO}>
                        <td>{row.COD_PRODUTO}</td>
                        <td>{row.DES_PRODUTO}</td>
                        <td>{row.COD_LOJA}</td>
                        <td className="num">
                          {row.QTD_EST_ATUAL == null
                            ? 'Indisponível'
                            : row.QTD_EST_ATUAL.toLocaleString('pt-BR')}
                        </td>
                        <td>{row.DES_UNIDADE_VENDA}</td>
                        <td>{timestamp(row.DTA_ULT_MOV_VENDA)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6}>Produto não encontrado nesta loja.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="source-note">
              {result.definition}
              <br />
              Origem: {result.source}. Consultado em {timestamp(result.readAt)}.
            </p>
          </>
        )}
      </section>
      <section className="panel">
        <h2>Perdas e inventário</h2>
        <p className="muted">
          A classificação dos ajustes, devoluções e divergências de inventário está em validação. Os
          percentuais de perdas permanecem indisponíveis para evitar sobreposição entre categorias.
        </p>
      </section>
    </>
  );
}
