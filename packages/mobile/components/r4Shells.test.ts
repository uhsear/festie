import { describe, expect, it } from 'vitest';
import { read } from '../__tests__/read-source';

describe('r4 shells and empty state', () => {
  it('DialogShell lifts the card above the keyboard by default and caps its height', () => {
    const src = read('components/DialogShell.tsx');
    expect(src).toContain('keyboardAvoiding = true');
    expect(src).toContain('<KeyboardAvoidingRoot');
    expect(src).toContain("maxHeight: '90%'");
  });

  it('SheetShell shares the keyboard root and caps at 90% by default', () => {
    const src = read('components/SheetShell.tsx');
    expect(src).toContain('<KeyboardAvoidingRoot');
    expect(src).toContain("maxHeight = '90%'");
  });

  it('InviteQRSheet scrolls its body', () => {
    expect(read('components/InviteQRSheet.tsx')).toContain('<ScrollView');
  });

  it('EmptyState announces load errors and offline', () => {
    const src = read('components/EmptyState.tsx');
    expect(src).toContain('announceForAccessibility(title)');
    expect(src).toContain("accessibilityLiveRegion={announces ? 'assertive' : undefined}");
  });
});
