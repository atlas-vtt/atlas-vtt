// Obsidian's community directory lints the plugin with the obsidianmd `recommended`
// preset and the type-aware parser, ignoring this repository's own eslint.config.mjs.
// A file the parser cannot place in a TypeScript project is a fatal parsing error
// there and fails the review, so `npm run lint:scan` (scripts/lint-scan.js) mirrors
// the directory scanner's ignore list and fails on any fatal message.
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  {
    ignores: [
      // Local-only folders (git-ignored dev vaults and side projects) a clean clone never contains.
      "node_modules/", "dist/", "plugins/*/dist/", "build/", "pkg/", "release/", "test-vault/",
      "networking-test-vault/", "workspace-vault/", "atlas-website/",
      "token-ui-examples/", "party/", "logs/", "benchmarks/",
      // Files and folders Obsidian's community directory scanner ignores (obsidian-workflows src/lint.ts).
      ".obsidian/", "**/.obsidian/**", ".pnpm-store/",
      "esbuild.config.mjs", "version-bump.mjs",
      "**/*.test.*", "**/*.tests.*", "**/*.spec.*", "**/*.specs.*",
      "**/test/**", "**/tests/**", "**/__tests__/**", "**/mocks/**", "**/__mocks__/**", "**/testUtils**",
      "automation/**", "e2e-tests/**",
      "**/*.cjs", "**/*.mjs", "**/*.cts", "**/*.mts",
      "**/vite*", "**/scripts/**", "**/docs/**",
      "**/i18n/**", "**/i18next/**", "**/locale/**", "**/locales/**", "**/translations/**", "**/l10n/**",
    ],
  },
  ...obsidianmd.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,jsx}"],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js", "eslint.config.mjs", "eslint.config.mts"] },
      },
    },
  },
];
