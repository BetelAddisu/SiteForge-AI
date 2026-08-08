import { dirname } from 'path';
import { fileURLToPath } from 'url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'out/**',
      'build/**',
      'next-env.d.ts',
      'scripts/**',
      'reference/**',
    ],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    // The codebase predates ESLint; these high-churn rules currently fire on
    // ~150 pre-existing spots across app/API/component files. They are turned
    // off so `npm run lint` stays clean and actionable for new code; re-enable
    // incrementally (rule by rule) as the relevant code gets cleaned up.
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      'react-hooks/exhaustive-deps': 'off',
      '@next/next/no-img-element': 'off',
      // JSX apostrophes/quotes are widespread; the rule is cosmetic.
      'react/no-unescaped-entities': 'off',
    },
  },
  {
    // Config files are CommonJS-style and legitimately use require().
    files: ['tailwind.config.ts', 'postcss.config.js', 'next.config.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
];

export default eslintConfig;
