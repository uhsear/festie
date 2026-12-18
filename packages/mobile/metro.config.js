// Learn more https://docs.expo.dev/guides/monorepos/
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

// Find the project and workspace directories
const projectRoot = __dirname;
// This can be replaced with `find-yarn-workspace-root`
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// 1. Watch all files within the monorepo (extend Expo's defaults, don't replace them)
config.watchFolders = [...(config.watchFolders ?? []), monorepoRoot];

// 1b. Never bundle test/spec files into the app. They're colocated under app/
// (e.g. app/admin/festivalEditState.test.ts) and expo-router's require.context
// would otherwise treat them as routes — calling vitest's `describe()` at
// runtime crashes the web bundle (and needlessly bloats the native/OTA bundle).
const existingBlockList = config.resolver.blockList
  ? Array.isArray(config.resolver.blockList)
    ? config.resolver.blockList
    : [config.resolver.blockList]
  : [];
config.resolver.blockList = [...existingBlockList, /.*\.(test|spec)\.[jt]sx?$/];

// 2. Let Metro know where to resolve packages and in what order
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'packages', 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

// 3. Bundle trims. __tests__/metro-bundle-trim.test.ts fails if app code starts
// using something removed here.
//  - '@expo/vector-icons' resolves to shims/ioniconsOnly.js. The app only imports
//    Ionicons, so the other icon fonts stay out of the bundle (all platforms).
//  - react-native-svg needs css-tree and css-select only for SvgCss, LocalSvg and
//    inlineStyles. The app uses SvgXml and plain <Svg> shapes. QRCode renders
//    LocalSvg when given a logoSVG prop, so QR codes must not take one.
//  - The Sentry browser replay and feedback packages, and the server-only
//    modules of @sentry/core, are never called by @sentry/react-native. These
//    rules mirror the resolver helpers in @sentry/react-native/metro, which test
//    the origin path with '/' and so skip the stub on Windows, where the
//    feedbackSync wrapper would then call an empty buildFeedbackIntegration.
//    Crash reporting (init, captureException, wrap) is untouched.
// All but the icons alias apply to native bundles only.
const ICONS_SHIM = path.resolve(projectRoot, 'shims', 'ioniconsOnly.js');
const SVG_CSS_ONLY_DEPS = new Set(['css-tree', 'css-select']);
const SENTRY_WEB_ONLY = /@sentry(?:-internal)?\/(?:replay|feedback)/;
const SENTRY_BROWSER_FEEDBACK_WRAPPER = /\/feedback(?:Sync|Async)/;
const SENTRY_CORE_SERVER_ONLY =
  /\/(mcp-server|integrations\/(http|express|postgresjs|requestdata|consola|spanStreaming)|tracing\/(vercel-ai|openai|anthropic-ai|google-genai|langchain|langgraph)|utils\/ai)(\/|\.js|$)/;

const isNative = (platform) => platform === 'android' || platform === 'ios';

// True when a native bundle can replace `moduleName`, imported from `originPath`, with an empty module.
const isUnusedNativeDependency = (moduleName, originPath) => {
  const origin = originPath.replace(/\\/g, '/');
  return (
    (SVG_CSS_ONLY_DEPS.has(moduleName) && origin.includes('/react-native-svg/')) ||
    SENTRY_WEB_ONLY.test(moduleName) ||
    (origin.includes('/@sentry/browser/') && SENTRY_BROWSER_FEEDBACK_WRAPPER.test(moduleName)) ||
    (origin.includes('/@sentry/core/') && SENTRY_CORE_SERVER_ONLY.test(moduleName))
  );
};

// 4. NodeNext ESM .js-extension fallback.
// @festie/shared is authored in TypeScript but uses NodeNext-style explicit
// `.js` extensions in its relative imports (e.g. `from './colors.js'` where the
// real file is `colors.ts`). Vite (web) and tsx (backend) resolve this natively;
// Metro does not. Try the literal request first (real `.js` files still win),
// then fall back to the extensionless form so Metro's sourceExts resolve the
// matching `.ts`/`.tsx`.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@expo/vector-icons') {
    return { type: 'sourceFile', filePath: ICONS_SHIM };
  }
  if (isNative(platform) && isUnusedNativeDependency(moduleName, context.originModulePath ?? '')) {
    return { type: 'empty' };
  }
  const resolve = defaultResolveRequest ?? context.resolveRequest;
  if (
    (moduleName.startsWith('./') || moduleName.startsWith('../')) &&
    moduleName.endsWith('.js')
  ) {
    try {
      return resolve(context, moduleName, platform);
    } catch {
      return resolve(context, moduleName.slice(0, -3), platform);
    }
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
