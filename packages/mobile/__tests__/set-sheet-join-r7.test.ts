import { describe, expect, it } from 'vitest';
import { SET_SHEET_COPY } from '@festie/shared/constants';
import { read } from './read-source';

describe('set sheet join and opening label (R3-27, R4-35)', () => {
  const src = read('app/set/[setId].tsx');
  const flat = src.replace(/\s+/g, ' ');

  it('labels the deep-link spinner without naming the unknown set', () => {
    expect(SET_SHEET_COPY.opening).toBe('Opening set…');
    expect(src).toContain('<LoadingState label={SET_SHEET_COPY.opening} compact />');
  });

  it('puts a one-tap join button beside the join line, hidden when archived', () => {
    // The whole box, and the guest sign-in box after it, sits behind the read-only gate.
    expect(flat).toContain(
      ') : readOnly ? null : user ? ( <View style={styles.joinBox}> <Text style={styles.joinCopy}>{over ? GUEST_PROMPT_COPY.joinForNotesOver : GUEST_PROMPT_COPY.joinForNotes}</Text> <Button label={SET_SHEET_COPY.join.cta}',
    );
    expect(src).toContain('label={SET_SHEET_COPY.join.cta}');
    expect(src).toContain('loading={joining}');
    expect(src).toContain('loadingLabel={SET_SHEET_COPY.join.busy}');
  });

  it('joins through the existing store action and reports failure with the shared mapper', () => {
    expect(src).toContain('useFestivalDataStore((s) => s.joinFestival)');
    expect(src).toContain('joinFestival(currentFestival.id)');
    expect(src).toContain('mapErrorToUserMessage(err, SET_SHEET_COPY.join.failure)');
  });

  it('keeps notes and crew controls read-only on archived festivals', () => {
    expect(src).toContain('editable={!readOnly}');
    expect(src).toContain('disabled={readOnly}');
  });
});
