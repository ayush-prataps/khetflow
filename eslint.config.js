import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Phones open the app over plain http, where browsers switch these features off.
// See docs/ARCHITECTURE.md, "The operator's phone".
const switchedOffOnPhones = [
  ['navigator', 'serviceWorker'],
  ['navigator', 'clipboard'],
  ['navigator', 'share'],
  ['navigator', 'geolocation'],
  ['navigator', 'mediaDevices'],
  ['navigator', 'locks'],
  ['navigator', 'storage'],
  ['navigator', 'wakeLock'],
  ['crypto', 'randomUUID'],
  ['crypto', 'subtle'],
  ['window', 'caches'],
].map(([object, property]) => ({
  object,
  property,
  message: 'Switched off on phones over plain http. See docs/ARCHITECTURE.md.',
}));

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'uploads', 'server/db-types.ts'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['client/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-properties': ['error', ...switchedOffOnPhones],
    },
  },
);
