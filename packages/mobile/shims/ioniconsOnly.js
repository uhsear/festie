// Metro aliases '@expo/vector-icons' to this module (see metro.config.js).
// The app only imports `Ionicons`, so this keeps the other 18 icon fonts and their
// glyph maps out of the bundle. TypeScript still sees the real package types.
export { default as Ionicons } from '@expo/vector-icons/Ionicons';
