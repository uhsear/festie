import { vi } from 'vitest';

// react-native-svg cannot load under node, and any component that draws a Festie icon imports it.
// A test file that mocks it itself takes precedence.
vi.mock('react-native-svg', () => ({ default: 'Svg', Path: 'Path' }));
