import { describe, it, expect, vi } from 'vitest';
import { draftHandles } from '../components/AccountPaymentHandlesSection';
import { read } from './read-source';

// Only the pure helper runs; the native modules the component file imports are stubbed out.
vi.mock('react-native', () => ({}));
vi.mock('@expo/vector-icons', () => ({}));
vi.mock('../components/AppPressable', () => ({}));
vi.mock('../components/Button', () => ({}));
vi.mock('../components/LiveText', () => ({}));
vi.mock('../components/TextField', () => ({}));
vi.mock('../hooks/useTokens', () => ({ makeStyles: () => () => ({}) }));
vi.mock('../hooks/useHaptics', () => ({}));

const saved = { venmo: 'old-venmo', cashapp: '', paypal: '' };
const refreshed = { ...saved, venmo: 'new-venmo' };

describe('payment handle drafts', () => {
  it('shows a refreshed handle in an unedited field, with nothing to save', () => {
    expect(draftHandles(saved, {})).toEqual({ values: saved, dirty: false });
    expect(draftHandles(refreshed, {})).toEqual({ values: refreshed, dirty: false });
  });

  it('keeps an edit across a refresh without reviving the old value of another field', () => {
    expect(draftHandles(refreshed, { paypal: 'mypaypal' })).toEqual({
      values: { venmo: 'new-venmo', cashapp: '', paypal: 'mypaypal' },
      dirty: true,
    });
  });

  it('treats a cleared field as an edit', () => {
    expect(draftHandles(saved, { venmo: '' })).toEqual({ values: { ...saved, venmo: '' }, dirty: true });
  });

  it('the form holds only drafts, and drops them after a save and on close', () => {
    const src = read('components/AccountPaymentHandlesSection.tsx');
    expect(src).not.toMatch(/useState\(current\./);
    expect(src).toContain('draftHandles(current, drafts)');
    expect(src).toMatch(/const reset = \(\) => \{\s+setDrafts\(\{\}\);/);
    expect(src).toMatch(/paypalHandle: values\.paypal,\s+\}\);\s+setDrafts\(\{\}\);/);
  });
});
