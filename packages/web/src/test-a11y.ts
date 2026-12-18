import { expect } from 'vitest';
import { toBeAccessible } from '@sa11y/vitest';

// Side-effect import for the test files that call `toBeAccessible()`. The matcher's type
// is declared in test-setup.ts; registering it here keeps the sa11y/axe import out of the
// other test files.
expect.extend({ toBeAccessible });
