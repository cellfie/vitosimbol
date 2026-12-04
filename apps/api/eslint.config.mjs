import tseslint from "typescript-eslint";
import { baseConfig } from "@cabana/config/eslint/base.mjs";

export default tseslint.config(
  ...baseConfig,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts", "scripts/**/*.ts", "prisma/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.eslint.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
);
