import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));

describe('Android permissions', () => {
  it('blocks ACTIVITY_RECOGNITION so Play does not require a Health declaration', () => {
    const { expo } = read('app.json');
    expect(expo.android.blockedPermissions).toContain('android.permission.ACTIVITY_RECOGNITION');
  });

  it('does not depend on expo-sensors, which adds that permission', () => {
    const pkg = read('package.json');
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('expo-sensors');
  });
});
