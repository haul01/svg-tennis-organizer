// @ts-check
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

// Formatting is Prettier's job (.prettierrc). None of the presets below ship
// formatting rules (typescript-eslint v8 dropped them, eslint:recommended has
// none), so no eslint-config-prettier layer is needed. Do not add stylistic
// whitespace/quote rules here - they would fight Prettier.
module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
      // Project conventions (CLAUDE.md): OnPush everywhere, signals for UI
      // state. Signal inputs also keep computed() reactive to route params
      // bound via withComponentInputBinding().
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
      '@angular-eslint/prefer-signals': 'error',
      // Keep stray debug output out of production bundles; warn/error stay
      // allowed for genuine diagnostics (e.g. the chunk-reload safety net).
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {},
  },
]);
