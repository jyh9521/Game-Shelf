import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Covers are remote URLs from third-party providers; next/image optimization is not used.
      "@next/next/no-img-element": "off",
      "react-hooks/set-state-in-effect": "off",
      // Flags Math.random inside event handlers declared in the component body.
      "react-hooks/purity": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { args: "none", ignoreRestSiblings: true }],
    },
  },
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([".next/**", "node_modules/**", "engineering/**", "next-env.d.ts"]),
]);
