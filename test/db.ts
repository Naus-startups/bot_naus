import pg from 'pg';

// Só o contentor local do docker-compose.yml; nunca usa o DATABASE_URL do ambiente.
const SERVER = 'postgresql://naus:naus_local@127.0.0.1:55432';
export const TEMPLATE_DB = 'naus_test_template';
export const dbUrl = (name: string) => `${SERVER}/${name}`;

export async function admin(...statements: string[]) {
  const client = new pg.Client({ connectionString: dbUrl('postgres') });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
  } finally {
    await client.end();
  }
}
