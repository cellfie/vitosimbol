import tseslint from "typescript-eslint";
import { baseConfig } from "@cabana/config/eslint/base.mjs";

export default tseslint.config(
  ...baseConfig,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
);
