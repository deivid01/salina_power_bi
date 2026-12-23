import { mkdir, writeFile } from 'node:fs/promises';
import oracle from 'oracledb';
try {
  process.loadEnvFile();
} catch {}
if (process.env.ORACLE_MODE === 'thick') {
  if (process.platform === 'win32')
    process.env.PATH = `${process.env.ORACLE_CLIENT_LIB_DIR};${process.env.PATH}`;
  oracle.initOracleClient(
    process.env.ORACLE_CLIENT_LIB_DIR ? { libDir: process.env.ORACLE_CLIENT_LIB_DIR } : undefined,
  );
}
const report = { timestamp: new Date().toISOString(), attempts: [], evidence: {} };
await mkdir('data/private', { recursive: true });
let connection;
try {
  connection = await oracle.getConnection({
    user: process.env.ORACLE_USER,
    password: process.env.ORACLE_PASSWORD,
    connectString: `${process.env.ORACLE_HOST}:${process.env.ORACLE_PORT}/${process.env.ORACLE_SERVICE_NAME}?connect_timeout=8&transport_connect_timeout=5&retry_count=0`,
  });
  connection.callTimeout = 12000;
  for (const [name, sql] of Object.entries({
    ping: 'SELECT 1 AS OK FROM DUAL',
    version: "SELECT PRODUCT, VERSION FROM PRODUCT_COMPONENT_VERSION WHERE PRODUCT LIKE 'Oracle%'",
    identity: "SELECT USER AS USERNAME, SYS_CONTEXT('USERENV','DB_NAME') AS DB_NAME FROM DUAL",
    schemas:
      "SELECT * FROM (SELECT OWNER, COUNT(*) AS OBJECTS FROM ALL_OBJECTS WHERE OWNER NOT IN ('SYS','SYSTEM') GROUP BY OWNER ORDER BY COUNT(*) DESC) WHERE ROWNUM <= 25",
    privileges: 'SELECT PRIVILEGE FROM SESSION_PRIVS WHERE ROWNUM <= 80',
    reference:
      "SELECT OWNER, OBJECT_NAME, OBJECT_TYPE FROM ALL_OBJECTS WHERE OBJECT_NAME = 'MXF_VW_ICMS_ENTRADA' AND ROWNUM <= 10",
    candidates:
      "SELECT * FROM (SELECT OWNER, OBJECT_NAME, OBJECT_TYPE FROM ALL_OBJECTS WHERE OBJECT_TYPE IN ('VIEW','TABLE') AND OWNER NOT IN ('SYS','SYSTEM','XDB','MDSYS','CTXSYS','ORDSYS') AND (OBJECT_NAME LIKE '%VENDA%' OR OBJECT_NAME LIKE '%CUSTO%' OR OBJECT_NAME LIKE '%ESTOQ%' OR OBJECT_NAME LIKE '%LOJA%' OR OBJECT_NAME LIKE '%FILIAL%' OR OBJECT_NAME LIKE '%PRODUTO%' OR OBJECT_NAME LIKE '%COMPRA%' OR OBJECT_NAME LIKE '%PERDA%' OR OBJECT_NAME LIKE '%QUEBRA%') ORDER BY OWNER, OBJECT_NAME) WHERE ROWNUM <= 350",
  })) {
    try {
      report.evidence[name] = (
        await connection.execute(sql, {}, { outFormat: oracle.OUT_FORMAT_OBJECT, maxRows: 350 })
      ).rows;
    } catch (error) {
      report.evidence[name] = { error: error.code || error.errorNum || 'UNKNOWN' };
    }
  }
  report.attempts.push({ mode: oracle.thin ? 'Thin' : 'Thick', result: 'connected' });
  console.log(JSON.stringify(report));
} catch (error) {
  report.attempts.push({
    mode: oracle.thin ? 'Thin' : 'Thick',
    code: error.code || error.errorNum || 'UNKNOWN',
    message: String(error.message).replaceAll(
      process.env.ORACLE_PASSWORD || '\u0000',
      '[REDACTED]',
    ),
  });
  console.log(JSON.stringify(report));
} finally {
  if (connection) await connection.close();
  await writeFile('data/private/initial-oracle.json', JSON.stringify(report, null, 2));
}
