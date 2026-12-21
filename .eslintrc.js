// Barrel (index.ts) folders and the aliases that resolve to them. Code inside one of these folders
// must import the specific file, never its own barrel: a self-import through index.ts creates a
// file-level circular import that Nest's forwardRef cannot fix. Add an entry when adding a barrel.
const SELF_BARREL_ALIASES = {
  'src/modules/monitoring': ['@monitoring', '@modules/monitoring'],
  'src/modules/app-logger': ['@logger', '@modules/app-logger', '@modules/app-logger/services'],
  'src/modules/auth': ['@modules/auth'],
  'src/modules/database': ['@modules/database'],
  'src/redis': ['@onepe/redis'],
  'src/http-request': ['@http-request', '@http-request/interfaces'],
  'src/shared/constants': ['@shared/constants'],
  'src/core/async-storage': ['@core/async-storage'],
  'src/config/app': ['@configuration/app'],
  'src/config/database': ['@configuration/database'],
  'src/config/firebase': ['@configuration/firebase'],
  'src/config/jwt': ['@configuration/jwt'],
  'src/config/logger': ['@configuration/logger'],
  'src/config/payments': ['@configuration/payments'],
  'src/config/redis-client': ['@configuration/redis-client'],
};

// Relative imports of a folder's own (or an ancestor's) barrel are self-imports everywhere.
const RELATIVE_BARREL_IMPORTS = ['.', './', './index', '..', '../', '../index', '../..', '../../', '../../index'];
const BARREL_MESSAGE = 'Import the specific file instead of a barrel (index.ts) from inside its own folder.';

const noSelfBarrel = (aliases = []) => [
  'error',
  { paths: [...RELATIVE_BARREL_IMPORTS, ...aliases].map((name) => ({ name, message: BARREL_MESSAGE })) },
];

module.exports = {
  parser: '@typescript-eslint/parser',
  parserOptions: {
    project: 'tsconfig.json',
    tsconfigRootDir: __dirname,
    sourceType: 'module',
  },
  plugins: ['@typescript-eslint/eslint-plugin'],
  extends: ['plugin:@typescript-eslint/recommended', 'plugin:prettier/recommended'],
  root: true,
  env: {
    node: true,
    jest: true,
  },
  ignorePatterns: ['.eslintrc.js'],
  rules: {
    '@typescript-eslint/interface-name-prefix': 'off',
    '@typescript-eslint/explicit-function-return-type': 'off',
    '@typescript-eslint/explicit-module-boundary-types': 'off',
    '@typescript-eslint/no-explicit-any': 'off',
    'no-restricted-imports': noSelfBarrel(),
  },
  // ESLint 8 overrides replace (not merge) a rule's options, so each entry repeats the relative paths.
  overrides: [
    ...Object.entries(SELF_BARREL_ALIASES).map(([dir, aliases]) => ({
      files: [`${dir}/**/*.ts`],
      rules: { 'no-restricted-imports': noSelfBarrel(aliases) },
    })),
    {
      // HTTP controllers live only in src/controllers and are registered in AppModule; modules hold services.
      files: ['src/modules/**/*.ts'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "Decorator[expression.callee.name='Controller']",
            message: 'Controllers belong in src/controllers (registered in AppModule), not in src/modules.',
          },
        ],
      },
    },
  ],
};
