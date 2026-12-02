/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment:
        'A dependency the cruiser cannot resolve is invisible to every rule below. This gate ' +
        'passed vacuously for months: dependency-cruiser 16 refused to load TypeScript 6, dropped ' +
        '.ts from its resolver extensions, and left all ~200 first-party relative imports ' +
        'unresolved, so no rule matched anything. Keep this rule first — it is what makes the ' +
        'gate fail loudly instead of silently going blind the next time the toolchain moves.',
      from: {},
      to: {
        couldNotResolve: true,
        // Ambient type packages (tsconfig "types") and font binaries are not modules to follow.
        pathNot: ['^(vite/client|vitest/globals)$', '\\.(otf|ttf)$'],
      },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment:
        'Circular dependencies lead to hard-to-debug issues and tight coupling. viaOnly.' +
        'dependencyTypesNot limits this to cycles made entirely of runtime edges — the ones ' +
        'that can actually deadlock a module at require time. Cycles that contain an ' +
        '`import type` edge are erased by the transpiler and are reported by ' +
        'no-circular-type-only below instead of failing the build.',
      from: { pathNot: '^packages/' },
      to: {
        circular: true,
        viaOnly: {
          dependencyTypesNot: ['type-only'],
        },
      },
    },
    {
      name: 'no-circular-type-only',
      severity: 'warn',
      comment:
        'A cycle that survives only because at least one edge is `import type`. Not a runtime ' +
        'hazard (TypeScript erases those imports), but still a design smell worth seeing on ' +
        'every run. Known instance: lib/helpers.ts -> lib/types/app-context.ts -> lib/schemas.ts ' +
        '-> lib/helpers.ts, where the first two edges are type-only.',
      from: { pathNot: '^packages/' },
      to: {
        circular: true,
      },
    },
    {
      name: 'no-routes-importing-routes',
      severity: 'error',
      comment:
        'Route modules should not import from other route modules. Extract shared logic to lib/. ' +
        'Exempted in `from` are the five aggregator routes that exist purely to compose child ' +
        'routers (admin.ts mounts admin-users/audit/bulk, crews.ts mounts the crew-* routers, ' +
        'crew-features.ts mounts crew-meeting-points/crew-polls, health.ts mounts health-core/' +
        'admin-status/admin-metrics, festivals.ts registers festival-reads and festival-lifecycle on its own router, because ' +
        'the mounts and the access-matrix test walk one router stack). Every one of those imports is a ' +
        'router factory or registrar that the parent invokes a few lines later; moving router factories ' +
        'into lib/ would put HTTP handlers in the data layer and make this worse. Verified as ' +
        'exhaustive: when this gate was first made to run it also exposed ONE genuine shared- ' +
        'logic leak, generateUniqueInviteCode imported from crew-invites.ts, and that was moved ' +
        'to lib/invite-code.ts rather than exempted. Re-check that claim before widening this ' +
        'list. The exemption is on `from` only, so the five aggregators remain forbidden as ' +
        'TARGETS, and the rule still catches every other route-to-route import, including a ' +
        'child route reaching back into an aggregator or sideways into a sibling.',
      from: {
        path: '^routes/',
        pathNot: '^routes/(admin|crews|crew-features|festivals|health)\\.ts$',
      },
      to: {
        path: '^routes/',
      },
    },
    {
      name: 'shared-not-to-apps',
      severity: 'error',
      comment: '@festie/shared is consumed by web and mobile and must not import either of them.',
      from: { path: '^packages/shared/' },
      to: { path: '^packages/(web|mobile)/' },
    },
    {
      name: 'web-mobile-isolated',
      severity: 'error',
      comment: 'Web and mobile share code only through @festie/shared, never by importing each other.',
      from: { path: '^packages/web/' },
      to: { path: '^packages/mobile/' },
    },
    {
      name: 'mobile-not-to-web',
      severity: 'error',
      comment: 'Web and mobile share code only through @festie/shared, never by importing each other.',
      from: { path: '^packages/mobile/' },
      to: { path: '^packages/web/' },
    },
    {
      name: 'mobile-declared-deps-only',
      severity: 'error',
      comment:
        'mobile-import-guard: mobile may import only deps declared in its own package.json or ' +
        '@festie/shared. A shared transitive dep (e.g. socket.io-client) fails CI mobile typecheck ' +
        'with TS2307.',
      from: { path: '^packages/mobile/', pathNot: '/node_modules/' },
      to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] },
    },
    {
      name: 'no-stores-importing-routes',
      severity: 'error',
      comment: 'Data access layer (lib/db/stores/) must not depend on route handlers.',
      from: {
        path: '^lib/db/stores/',
      },
      to: {
        path: '^routes/',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    // The backend is TypeScript run via tsx (no build step). Without tsConfig +
    // tsPreCompilationDeps, dependency-cruiser only follows runtime-resolvable
    // deps and cruises a fraction of modules — making the circular/boundary
    // guards near-useless. Point it at the real tsconfig and follow TS imports.
    // These options only take effect when dependency-cruiser can actually load
    // the installed TypeScript (see supportedTranspilers in its meta.cjs, and
    // `depcruise --info`). If it cannot, they no-op silently — which is exactly
    // what not-to-unresolvable above is there to catch.
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
    reporterOptions: {
      dot: {
        collapsePattern: 'node_modules/(@[^/]+/[^/]+|[^/]+)',
      },
    },
  },
};
