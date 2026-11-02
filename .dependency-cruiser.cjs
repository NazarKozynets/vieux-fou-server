module.exports = {
  forbidden: [
    {
      name: 'http-does-not-own-persistence',
      severity: 'error',
      from: { path: '^src/modules/[^/]+/presentation/' },
      to: { path: '^src/(infrastructure/database/|modules/[^/]+/infrastructure/)' },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'core-only-depends-on-core',
      severity: 'error',
      from: { path: '^src/(modules/[^/]+|shared)/(domain|application)/', pathNot: '\\.test\\.ts$' },
      to: { pathNot: '^src/(modules/[^/]+|shared)/(domain|application)/' },
    },
    {
      name: 'domain-does-not-import-application',
      severity: 'error',
      from: { path: '^src/(modules/[^/]+|shared)/domain/', pathNot: '\\.test\\.ts$' },
      to: { path: '/application/' },
    },
    {
      name: 'no-sibling-or-parent-source',
      severity: 'error',
      from: {},
      to: { path: '(^|/)(client|packages|apps)/|^[.][.]/' },
    },
    { name: 'no-unresolved', severity: 'error', from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    doNotFollow: { path: 'node_modules' },
  },
};
