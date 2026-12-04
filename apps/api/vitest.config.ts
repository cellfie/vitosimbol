import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.spec.ts"],
    // POS y caja comparten el único turno OPEN; evitar carreras entre archivos.
    fileParallelism: false,
  },
});
