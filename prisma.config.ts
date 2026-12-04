import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url:
      process.env.DATABASE_URL ||
      process.env.DATABASE_URL_APP ||
      process.env.DATABASE_URL_WORKER ||
      "postgresql://placeholder:placeholder@localhost:5432/nezam",
  },
});
