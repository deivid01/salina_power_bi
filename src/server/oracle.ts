import oracle from 'oracledb';
import { salesExitTypes } from '@/domain/financial';
import { invisibleLossCode, visibleLossCodes } from '@/domain/losses';
import { monthlyQueries, oracleNumber } from './oracle-monthly';
export const SOURCE_VERSION = 'pdv-v1-unreconciled';
export const COMMERCIAL_SOURCE_VERSION = 'solidus-abc-pdv-balcao-nf-v2';
const sold = `FLG_CUPOM_CANCELADO='N' AND TIPO_SAIDA IN (${salesExitTypes.join(',')})`;
export const queries = {
  ...monthlyQueries,
  ping: 'SELECT 1 AS OK FROM DUAL',
  stores:
    'SELECT COD_LOJA,DES_FANTASIA,FLG_DESATIVADA FROM INTERSOLID.TAB_LOJA WHERE COD_LOJA IN (1,3,4,5) AND ROWNUM <= 10',
  sections: 'SELECT COD_SECAO,DES_SECAO FROM INTERSOLID.TAB_SECAO WHERE ROWNUM <= 200',
  stock:
    'SELECT L.COD_LOJA,L.COD_PRODUTO,P.DES_PRODUTO,P.DES_UNIDADE_VENDA,L.QTD_EST_ATUAL,L.DTA_ULT_MOV_VENDA,L.DTA_ALTERACAO FROM INTERSOLID.TAB_PRODUTO_LOJA L JOIN INTERSOLID.TAB_PRODUTO P ON P.COD_PRODUTO=L.COD_PRODUTO WHERE L.COD_PRODUTO=:product AND L.COD_LOJA=:storeId AND ROWNUM<=2',
  planning:
    "SELECT L.COD_PRODUTO,P.DES_PRODUTO,P.DES_UNIDADE_VENDA,TO_CHAR(L.QTD_EST_ATUAL,'FM999999999999990D999999','NLS_NUMERIC_CHARACTERS=''.,''') AS STOCK,TO_CHAR(L.VAL_CUSTO_REP,'FM999999999999990D999999','NLS_NUMERIC_CHARACTERS=''.,''') AS REPLACEMENT_COST,TO_CHAR(L.VAL_VENDA,'FM999999999999990D999999','NLS_NUMERIC_CHARACTERS=''.,''') AS SELLING_PRICE FROM INTERSOLID.TAB_PRODUTO_LOJA L JOIN INTERSOLID.TAB_PRODUTO P ON P.COD_PRODUTO=L.COD_PRODUTO WHERE L.COD_PRODUTO=:product AND L.COD_LOJA=:storeId AND ROWNUM<=2",
  productCodeSearch:
    'SELECT P.COD_PRODUTO,P.DES_PRODUTO,P.DES_UNIDADE_VENDA FROM INTERSOLID.TAB_PRODUTO P JOIN INTERSOLID.TAB_PRODUTO_LOJA L ON L.COD_PRODUTO=P.COD_PRODUTO WHERE L.COD_LOJA=:storeId AND (P.COD_PRODUTO=:term OR P.COD_BARRA_PRINCIPAL=:term) AND ROWNUM<=20',
  productNameSearch:
    "SELECT P.COD_PRODUTO,P.DES_PRODUTO,P.DES_UNIDADE_VENDA FROM INTERSOLID.TAB_PRODUTO P JOIN INTERSOLID.TAB_PRODUTO_LOJA L ON L.COD_PRODUTO=P.COD_PRODUTO WHERE L.COD_LOJA=:storeId AND P.DES_PRODUTO LIKE :term ESCAPE '\\' AND ROWNUM<=20",
  productSales: `SELECT CASE WHEN COUNT(QTD_TOTAL_PRODUTO)=COUNT(*) THEN TO_CHAR(NVL(SUM(QTD_TOTAL_PRODUTO),0),'FM999999999999990D999999','NLS_NUMERIC_CHARACTERS=''.,''') ELSE NULL END AS QUANTITY FROM INTERSOLID.TAB_PRODUTO_PDV WHERE COD_LOJA=:storeId AND COD_PRODUTO=:product AND DTA_SAIDA>=TO_DATE(:fromDate,'YYYY-MM-DD') AND DTA_SAIDA<TO_DATE(:toDate,'YYYY-MM-DD')+1 AND ${sold}`,
  velocity: `SELECT COUNT(*) AS ITEM_ROWS,TO_CHAR(SUM(QTD_TOTAL_PRODUTO),'FM999999999999990D999999','NLS_NUMERIC_CHARACTERS=''.,''') AS QUANTITY FROM INTERSOLID.TAB_PRODUTO_PDV WHERE COD_LOJA=:storeId AND COD_PRODUTO=:product AND DTA_SAIDA>=TO_DATE(:fromDate,'YYYY-MM-DD') AND DTA_SAIDA<TO_DATE(:toDate,'YYYY-MM-DD') AND ${sold}`,
  daily: `SELECT NVL(P.COD_SECAO,-1) AS SECTION_ID,COUNT(CASE WHEN V.TIPO_SAIDA=0 THEN 1 END) AS ITEM_ROWS,
    CASE WHEN COUNT(CASE WHEN V.TIPO_SAIDA=0 AND V.VAL_TOTAL_PRODUTO IS NULL THEN 1 END)=0
      THEN ${oracleNumber('SUM(CASE WHEN V.TIPO_SAIDA=0 THEN CAST(V.VAL_TOTAL_PRODUTO AS NUMBER) ELSE 0 END)')} END AS SALES,
    CASE WHEN COUNT(V.VAL_TOTAL_PRODUTO)=COUNT(*) THEN ${oracleNumber('SUM(ROUND(CAST(V.VAL_TOTAL_PRODUTO AS NUMBER),2))')} END AS COMMERCIAL_SALES,
    CASE WHEN COUNT(V.VAL_CUSTO_REP)=COUNT(*) AND COUNT(V.QTD_TOTAL_PRODUTO)=COUNT(*)
      THEN ${oracleNumber('SUM(CAST(V.VAL_CUSTO_REP AS NUMBER)*CAST(V.QTD_TOTAL_PRODUTO AS NUMBER))')} END AS REPLACEMENT_COST
    FROM INTERSOLID.TAB_PRODUTO_PDV V LEFT JOIN INTERSOLID.TAB_PRODUTO P ON P.COD_PRODUTO=V.COD_PRODUTO
    WHERE V.COD_LOJA=:storeId AND V.DTA_SAIDA>=TO_DATE(:dateValue,'YYYY-MM-DD')
    AND V.DTA_SAIDA<TO_DATE(:dateValue,'YYYY-MM-DD')+1 AND V.FLG_CUPOM_CANCELADO='N' AND V.TIPO_SAIDA IN (${salesExitTypes.join(',')})
    GROUP BY P.COD_SECAO`,
  adjustments: `SELECT TO_CHAR(A.COD_AJUSTE_ESTOQUE) AS SOURCE_ID, TO_CHAR(A.COD_PRODUTO) AS PRODUCT_ID,
    P.DES_PRODUTO AS PRODUCT_NAME, P.COD_SECAO AS SECTION_ID, P.COD_GRUPO AS GROUP_ID,
    P.COD_SUB_GRUPO AS SUBGROUP_ID, COALESCE(A.DES_UNIDADE,P.DES_UNIDADE_VENDA) AS UNIT,
    A.COD_AJUSTE AS CODE, ${oracleNumber('A.QTD_AJUSTE')} AS QUANTITY,
    ${oracleNumber('CAST(A.QTD_AJUSTE AS NUMBER)*CAST(A.VAL_CUSTO_SCRED AS NUMBER)')} AS WITHOUT_TAX,
    ${oracleNumber('CAST(A.QTD_AJUSTE AS NUMBER)*CAST(A.VAL_CUSTO_MED AS NUMBER)')} AS AVERAGE_COST,
    ${oracleNumber('CAST(A.QTD_AJUSTE AS NUMBER)*CAST(A.VAL_CUSTO_REP AS NUMBER)')} AS REPLACEMENT_COST,
    ${oracleNumber('CAST(A.QTD_AJUSTE AS NUMBER)*CAST(L.VAL_VENDA AS NUMBER)')} AS RETAIL
    FROM INTERSOLID.TAB_AJUSTE_ESTOQUE A LEFT JOIN INTERSOLID.TAB_PRODUTO P ON P.COD_PRODUTO=A.COD_PRODUTO
    LEFT JOIN INTERSOLID.TAB_PRODUTO_LOJA L ON L.COD_LOJA=A.COD_LOJA AND L.COD_PRODUTO=A.COD_PRODUTO
    WHERE A.COD_LOJA=:storeId AND A.DTA_AJUSTE>=TO_DATE(:dateValue,'YYYY-MM-DD')
    AND A.DTA_AJUSTE<TO_DATE(:dateValue,'YYYY-MM-DD')+1 AND A.FLG_CANCELADO='N'
    AND A.COD_AJUSTE IN (${[...visibleLossCodes, invisibleLossCode].join(',')})`,
} as const;
let poolPromise: Promise<oracle.Pool> | undefined;
function pool() {
  if (!poolPromise)
    poolPromise = (async () => {
      if (!process.env.ORACLE_PASSWORD)
        throw Object.assign(new Error('Senha Oracle ausente'), { code: 'ORACLE_NOT_CONFIGURED' });
      if (process.env.ORACLE_MODE === 'thick' && oracle.thin) {
        if (process.platform === 'win32')
          process.env.PATH = `${process.env.ORACLE_CLIENT_LIB_DIR};${process.env.PATH}`;
        oracle.initOracleClient(
          process.env.ORACLE_CLIENT_LIB_DIR
            ? { libDir: process.env.ORACLE_CLIENT_LIB_DIR }
            : undefined,
        );
      }
      return oracle.createPool({
        user: process.env.ORACLE_USER,
        password: process.env.ORACLE_PASSWORD,
        connectString: `${process.env.ORACLE_HOST}:${process.env.ORACLE_PORT || 1521}/${process.env.ORACLE_SERVICE_NAME}?connect_timeout=8&transport_connect_timeout=5&retry_count=0`,
        poolMin: 0,
        poolMax: 2,
        poolIncrement: 1,
        queueMax: 4,
        queueTimeout: 10000,
        poolTimeout: 60,
      });
    })().catch((e) => {
      poolPromise = undefined;
      throw e;
    });
  return poolPromise;
}
export async function readOracle<T>(id: keyof typeof queries, binds: oracle.BindParameters = {}) {
  const p = await pool(),
    c = await p.getConnection();
  try {
    const monthly = id in monthlyQueries;
    c.callTimeout = monthly ? 60000 : 15000;
    const limit = monthly ? 60000 : id === 'adjustments' ? 10000 : 200;
    const result = await c.execute<T>(queries[id], binds, {
      outFormat: oracle.OUT_FORMAT_OBJECT,
      maxRows: limit + 1,
      fetchArraySize: monthly ? 1000 : 200,
      autoCommit: false,
    });
    if ((result.rows?.length || 0) > limit)
      throw Object.assign(new Error('Limite de registros excedido'), { code: 'SOURCE_ROW_LIMIT' });
    return result.rows ?? [];
  } finally {
    await c.close();
  }
}
export async function closeOracle() {
  if (poolPromise) {
    const p = await poolPromise;
    poolPromise = undefined;
    await p.close(10);
  }
}
