export default [
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-undef': 'off', // Node globals; no eslint env package by design
      eqeqeq: 'error',
      'prefer-const': 'error',
    },
  },
];
