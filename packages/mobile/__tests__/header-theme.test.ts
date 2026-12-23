import { describe, expect, it } from 'vitest';
import { read } from './read-source';

describe('native header buttons', () => {
  // Without this option expo-router falls back to its own navigation theme, which the app never sets, so iOS
  // drew light glass circles behind back and share on the dark header.
  it('follow the app theme: light in Daylight, dark in Stage', () => {
    const layout = read('app/_layout.tsx');
    const rootOptions = layout.slice(layout.indexOf('screenOptions={'), layout.indexOf('<Stack.Screen name="(tabs)"'));
    expect(rootOptions).toContain("headerUserInterfaceStyle: theme === 'daylight' ? 'light' : 'dark',");
  });

  it('offer a way to the Lineup only when a link opened the screen first', () => {
    expect(read('app/_layout.tsx')).toContain('...(!navigation.canGoBack() && { headerLeft: () => <HeaderHome /> }),');
    expect(read('components/HeaderHome.tsx')).toContain("router.replace('/')");
  });
});
