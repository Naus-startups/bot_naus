import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile();
} catch {
  // Sem .env: as variáveis vêm do ambiente.
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // `prisma generate` não precisa de base de dados, por isso não falha sem DATABASE_URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
