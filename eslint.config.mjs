import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  {
    ignores: ["src/generated/**", ".next/**", "node_modules/**", "playwright-report/**"],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/generated/prisma/client",
              importNames: ["PrismaClient"],
              message: "Direct PrismaClient usage is forbidden. Use withDbContext() from @/lib/db/context.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/db/context.ts", "tests/**/*.ts", "prisma/**/*.ts"],
    rules: {
      "no-restricted-imports": "off",
    },
  },
];

export default eslintConfig;
