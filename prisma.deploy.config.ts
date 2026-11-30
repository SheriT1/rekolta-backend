import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/deployment-migrations",
  },
  datasource: {
    url: process.env["DEPLOYMENT_DATABASE_URL"],
  },
});