// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Flat config: an ordered array; later entries override earlier ones for matching files.
 * `strictTypeChecked` rules use the TypeScript compiler's type information (via the
 * project service), so they can catch things syntax alone can't — floating promises,
 * unsafe `any` flowing through, unnecessary conditions.
 */
export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', 'reports/**', '**/.terraform/**'] },

  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js', '*/*/jest.config.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // `const { secret: _secret, ...rest } = obj` is the idiomatic way to omit a field.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // `onChange={(e) => setName(e.target.value)}` is idiomatic React; still flag void used
      // as a value anywhere else.
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
    },
  },

  // Plain JS (config files, build and smoke-test scripts): no type information available,
  // so turn off type-aware rules.
  // (Spread is shallow: languageOptions must be merged, or disableTypeChecked's
  // parserOptions are silently replaced.)
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: globals.node,
    },
  },
  // CommonJS files (the Jest transform) use require/module.exports.
  {
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },

  // Frontend: browser globals + React hooks rules.
  {
    files: ['apps/frontend/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    ...reactHooks.configs.flat['recommended-latest'],
  },

  // Must be last: switches off stylistic rules that would fight Prettier.
  prettier,
);
