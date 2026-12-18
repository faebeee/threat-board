// Lint rules for the React frontend. `pnpm lint`; AGENTS.md lists the rules behind them, docs/frontend.md explains them.
import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import { readdirSync } from "node:fs";
import tseslint from "typescript-eslint";

/** Every feature slice under src/features. Each one gets its own import rules below. */
const FEATURES = readdirSync(new URL("./src/features", import.meta.url), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

// Import rules. A later config block replaces `no-restricted-imports` as a whole, so every block lists all of its rules.
const TAURI = { group: ["@tauri-apps/*"], message: "Talk to the backend through @/shared/api, so components stay testable." };
const UP_TWO = { regex: "^\\.\\./\\.\\./", message: "Use the @/ alias instead of climbing out of a folder." };
const UP_ONE = { regex: "^\\.\\./", message: "Use the @/ alias: a relative import must not leave its slice." };
const DEEP_FEATURE = { regex: "^@/features/[^/]+/", message: "Import another feature through its public index: @/features/<name>." };
const DEEP_SHARED = { regex: "^@/shared/(api|ui)/", message: "Import @/shared/api and @/shared/ui through their index." };
const APP = { regex: "^@/app(/|$)", message: "Only main.tsx may import the app shell." };
const FEATURES_FROM_SHARED = { regex: "^@/features(/|$)", message: "Shared code must not depend on a feature. Move what both need into @/shared." };
const restrict = (...patterns) => ["error", { patterns }];

export default tseslint.config(
  { ignores: ["dist", "coverage", "src-tauri", "preview-tmp"] },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      reactHooks.configs.flat["recommended-latest"],
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "react-refresh": reactRefresh },
    rules: {
      // Compound components are `Object.assign(Root, { Part })`, which Fast Refresh handles like the root component.
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true, extraHOCs: ["assign"] }],
      // Event handlers may start a promise; useAction() reports its failure.
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-restricted-imports": restrict(TAURI, UP_TWO, DEEP_FEATURE, DEEP_SHARED, APP),
    },
  },
  // Feature slices: relative imports stay inside the slice, other features only through their index.
  ...FEATURES.map((name) => ({
    files: [`src/features/${name}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": restrict(TAURI, UP_TWO, DEEP_SHARED, APP, {
        regex: `^@/features/(?!${name}/)[^/]+/`,
        message: "Import another feature through its public index: @/features/<name>.",
      }),
    },
  })),
  {
    // A file at the root of a slice (its index.ts) has nothing above it to reach.
    files: ["src/features/*/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict(TAURI, UP_ONE, APP) },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict(TAURI, UP_TWO, FEATURES_FROM_SHARED, APP) },
  },
  {
    // The API boundary is the one place that may use Tauri directly.
    files: ["src/shared/api/**"],
    rules: { "no-restricted-imports": restrict(UP_TWO, FEATURES_FROM_SHARED, APP) },
  },
  {
    files: ["src/main.tsx"],
    rules: { "no-restricted-imports": restrict(TAURI, UP_TWO, DEEP_FEATURE, DEEP_SHARED) },
  },
  {
    // Test infrastructure mocks Tauri and may build fixtures for any slice.
    files: ["src/test/**"],
    rules: { "no-restricted-imports": restrict(UP_TWO, DEEP_FEATURE, DEEP_SHARED, APP) },
  },
  {
    files: ["src/**/*.test.{ts,tsx}", "src/test/**"],
    rules: {
      "@typescript-eslint/unbound-method": "off",
      "react-refresh/only-export-components": "off",
    },
  },
  {
    files: ["*.{js,ts}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: globals.node },
  },
);
