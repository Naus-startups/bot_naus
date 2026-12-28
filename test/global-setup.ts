import { execSync } from 'node:child_process';
import { TEMPLATE_DB, admin, dbUrl } from './db.ts';

/** Cria uma base modelo com as migrações; cada ficheiro de testes usa uma cópia. */
export default async function setup() {
  await admin(`DROP DATABASE IF EXISTS ${TEMPLATE_DB} WITH (FORCE)`, `CREATE DATABASE ${TEMPLATE_DB}`);
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: dbUrl(TEMPLATE_DB) }, stdio: 'pipe' });
}
