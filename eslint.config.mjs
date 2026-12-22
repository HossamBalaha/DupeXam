import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// The unused-variable conventions: underscore-prefixed parameters are
// deliberately-unused slots (positional callbacks, reserved handler args).
const unusedVarsOptions = {
  argsIgnorePattern: "^_",
  caughtErrorsIgnorePattern: "^_",
  destructuredArrayIgnorePattern: "^_",
};

const eslintConfig = [
  // The generated/vendored public assets and the generated test corpus are not linted (minified bundles, synthetic files) — the generated worker bundles under public/workers/ are build artifacts of scripts/build-workers.mjs (minified, single-line, machine-written): the gate lints the .ts SOURCES, never their emitted output.
  { ignores: ["public/*.js", "public/workers/**", "node_modules/**", ".next/**", "dist/**", "dist-desktop/**", "out/**", "docs/**", "build-out/**", "release/**"] },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      // TypeScript rules — noisy advisories off, high-signal dead-code rules on.
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": ["error", unusedVarsOptions],
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/prefer-as-const": "off",
      // React rules.
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/globals": "off",
      "react-hooks/immutability": "off",
      "react-hooks/memoization": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "react/no-unescaped-entities": "off",
      "react/display-name": "off",
      "react/prop-types": "off",
      "react-compiler/react-compiler": "off",
      // Next.js rules (the logo image tags are deliberate inline icons).
      "@next/next/no-img-element": "off",
      "@next/next/no-html-link-for-pages": "off",
      // General JavaScript rules — the safety net.
      "prefer-const": "warn",
      "no-unused-vars": "off",
      "no-console": "off",
      "no-debugger": "warn",
      "no-empty": "off",
      "no-irregular-whitespace": "warn",
      "no-case-declarations": "off",
      "no-fallthrough": "warn",
      "no-mixed-spaces-and-tabs": "warn",
      "no-redeclare": "warn",
      "no-undef": "off",
      "no-unreachable": "warn",
      "no-useless-escape": "warn",
      "max-lines": ["error", { max: 2500 }],
    },
  },
];

export default eslintConfig;
