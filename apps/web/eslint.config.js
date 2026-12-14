import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// Module boundaries: ui is dependency-free; modules talk to each other only
// through core; nothing outside lib/supabase creates Supabase clients.
const boundary = (from, patterns, message) => ({
  files: [from],
  rules: { "no-restricted-imports": ["error", { patterns: [{ group: patterns, message }] }] },
});

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-syntax": ["error", {
        selector: "CallExpression[callee.name='createClient']",
        message: "Use the shared client from @/lib/supabase.",
      }],
    },
  },
  { files: ["src/lib/supabase.ts"], rules: { "no-restricted-syntax": "off" } },
  boundary("src/ui/**", ["@/core/*", "@/modules/*", "@/app/*"], "ui components must stay dependency-free."),
  boundary("src/modules/org/**", ["@/modules/platform/*"], "Tenant pages must not import platform code."),
  boundary("src/modules/platform/**", ["@/modules/org/*"], "Platform pages must not import tenant code."),
);
