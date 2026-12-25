// Copyright (c) 2026 Asir Khan. All rights reserved.
// All Rights Reserved. See the LICENSE file.

import { afterEach, describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import { useUIStore } from '@festie/shared/stores/uiStore';
import { MAP_AID, amenityGlyph, amenityIconPath } from '@festie/shared/utils';
import AmenityIcon from './AmenityIcon';

const icon = (props: Parameters<typeof AmenityIcon>[0]) => render(<AmenityIcon {...props} />).container.querySelector('svg')!;

afterEach(() => act(() => useUIStore.setState({ theme: 'stage' })));

describe.each(['stage', 'daylight'] as const)('AmenityIcon in %s', (theme) => {
  it.each([undefined, '#ff3366'])('draws first aid as a white cross on its green, with the colour %s passed', (color) => {
    useUIStore.setState({ theme });
    const svg = icon({ type: 'medical', size: 22, color });
    expect(svg.querySelector('rect')).toHaveAttribute('fill', MAP_AID[theme]);
    const cross = svg.querySelector('path')!;
    expect(cross).toHaveAttribute('fill', 'white');
    expect(cross).toHaveAttribute('d', amenityIconPath('medical'));
    expect(svg.outerHTML).not.toContain('#ff3366');
  });

  it('draws every other type as a line in the passed colour, else in its own', () => {
    useUIStore.setState({ theme });
    const passed = icon({ type: 'water', size: 22, color: '#ff3366' });
    expect(passed).toHaveAttribute('stroke', '#ff3366');
    expect(passed.querySelector('rect')).toBeNull();
    expect(icon({ type: 'water', size: 22 })).toHaveAttribute('stroke', amenityGlyph('water', theme).color);
  });
});
