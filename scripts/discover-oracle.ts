import { mkdir, writeFile } from 'node:fs/promises';
import oracledb from 'oracledb';
try {
  process.loadEnvFile();
} catch {
  /* Variáveis podem ser fornecidas pelo ambiente. */
}
if (process.env.ORACLE_MODE === 'thick') {
  if (process.platform === 'win32')
    process.env.PATH = `${process.env.ORACLE_CLIENT_LIB_DIR};${process.env.PATH}`;
  oracledb.initOracleClient(
    process.env.ORACLE_CLIENT_LIB_DIR ? { libDir: process.env.ORACLE_CLIENT_LIB_DIR } : undefined,
  );
}
const pool = await oracledb.createPool({
  user: process.env.ORACLE_USER,
  password: process.env.ORACLE_PASSWORD,
  connectString: `${process.env.ORACLE_HOST}:${process.env.ORACLE_PORT}/${process.env.ORACLE_SERVICE_NAME}?connect_timeout=8&transport_connect_timeout=5&retry_count=0`,
  poolMin: 0,
  poolMax: 1,
  queueTimeout: 10000,
});
const connection = await pool.getConnection();
connection.callTimeout = 15000;
const report: Record<string, unknown> = {
  timestamp: new Date().toISOString(),
  mode: oracledb.thin ? 'Thin' : 'Thick',
};
const queries = {
  objects:
    "SELECT OWNER, OBJECT_NAME, OBJECT_TYPE FROM ALL_OBJECTS WHERE OWNER IN (USER,'INTERSOLID') AND OBJECT_TYPE IN ('TABLE','VIEW','SYNONYM') AND ROWNUM <= 2500 ORDER BY OWNER, OBJECT_NAME",
  synonyms:
    'SELECT OWNER, SYNONYM_NAME, TABLE_OWNER, TABLE_NAME, DB_LINK FROM ALL_SYNONYMS WHERE OWNER = USER AND ROWNUM <= 1500 ORDER BY SYNONYM_NAME',
  columns:
    "SELECT OWNER,TABLE_NAME,COLUMN_NAME,DATA_TYPE,DATA_LENGTH,DATA_PRECISION,DATA_SCALE,NULLABLE,COLUMN_ID FROM ALL_TAB_COLUMNS WHERE OWNER IN (USER,'INTERSOLID') AND ROWNUM <= 35000 ORDER BY OWNER,TABLE_NAME,COLUMN_ID",
  comments:
    "SELECT OWNER,TABLE_NAME,COLUMN_NAME,COMMENTS FROM ALL_COL_COMMENTS WHERE OWNER IN (USER,'INTERSOLID') AND COMMENTS IS NOT NULL AND ROWNUM <= 5000",
  constraints:
    "SELECT C.OWNER,C.TABLE_NAME,C.CONSTRAINT_NAME,C.CONSTRAINT_TYPE,C.R_OWNER,C.R_CONSTRAINT_NAME,CC.COLUMN_NAME,CC.POSITION FROM ALL_CONSTRAINTS C JOIN ALL_CONS_COLUMNS CC ON CC.OWNER=C.OWNER AND CC.CONSTRAINT_NAME=C.CONSTRAINT_NAME WHERE C.OWNER IN (USER,'INTERSOLID') AND C.CONSTRAINT_TYPE IN ('P','R','U') AND ROWNUM <= 12000",
  grants:
    "SELECT OWNER,TABLE_NAME,PRIVILEGE,GRANTEE FROM ALL_TAB_PRIVS WHERE GRANTEE IN (USER,'PUBLIC') AND OWNER IN ('INTERSOLID',USER) AND ROWNUM <= 3000",
  viewNames:
    "SELECT OWNER,VIEW_NAME,TEXT_LENGTH FROM ALL_VIEWS WHERE OWNER IN (USER,'INTERSOLID') AND ROWNUM <= 1000",
  indexes:
    "SELECT I.OWNER,I.TABLE_NAME,I.INDEX_NAME,I.UNIQUENESS,C.COLUMN_NAME,C.COLUMN_POSITION FROM ALL_INDEXES I JOIN ALL_IND_COLUMNS C ON C.INDEX_OWNER=I.OWNER AND C.INDEX_NAME=I.INDEX_NAME WHERE I.TABLE_OWNER IN (USER,'INTERSOLID') AND ROWNUM <= 15000",
};
try {
  for (const [key, sql] of Object.entries(queries)) {
    try {
      const result = await connection.execute(
        sql,
        {},
        { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 35000, fetchArraySize: 250 },
      );
      report[key] = result.rows;
      console.log(key, result.rows?.length);
    } catch (error) {
      report[key] = { error: (error as { code?: string }).code || 'UNKNOWN' };
      console.log(key, 'indisponível');
    }
  }
  await mkdir('data/private', { recursive: true });
  await writeFile('data/private/oracle-catalog.json', JSON.stringify(report, null, 2));
} finally {
  await connection.close();
  await pool.close(0);
}
