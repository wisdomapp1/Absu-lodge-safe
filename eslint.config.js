export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'supabase/functions/**/*',
      '**/*.ts',
      '**/*.tsx',
    ],
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    rules: {},
  },
];
