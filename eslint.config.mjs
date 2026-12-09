import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['artifacts/**', '.tools/**', '**/.terraform/**'] },
  js.configs.recommended,
  { files: ['public/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['*.mjs', 'scripts/**/*.mjs', 'test/**/*.mjs'], languageOptions: { globals: globals.node } },
];
