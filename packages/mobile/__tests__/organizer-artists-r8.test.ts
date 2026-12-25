import { describe, it, expect } from 'vitest';
import { read } from './read-source';
import { MANAGE_ARTISTS_COPY as COPY } from '@festie/shared/constants/manageArtistsCopy';
import { isWebAddress } from '@festie/shared/services/organizer';

// Source-level guards (mobile tests run without an RN renderer). R4-291: organizer Artists on mobile.
describe('organizer Artists screen on mobile (R4-291)', () => {
  const screen = read('app/manage/artists.tsx');

  it('reads the organization from ?orgId= and gates writes on role and suspension', () => {
    expect(screen).toContain('useLocalSearchParams<{ orgId?: string }>');
    expect(screen).toContain('o.id === orgId');
    expect(screen).toContain("organization.status === 'suspended'");
    expect(screen).toContain('canEditOrgFestival(organization.role)');
  });

  it('debounces the search and drops stale replies', () => {
    expect(screen).toContain('SEARCH_DELAY_MS = 300');
    expect(screen).toContain('searchManageArtists(text)');
    expect(screen).toContain('mine === latestSearch.current');
  });

  it('creates and updates with the organization id and shows the suggestions list', () => {
    expect(screen).toContain('createManageArtist(');
    expect(screen).toContain('updateManageArtist(editing.id, editing.updatedAt, changes, organization.id)');
    expect(screen).toContain('fetchManageArtistSuggestions()');
    expect(screen).toContain('SUGGESTIONS_SHOWN');
  });

  it('handles the changed-by-someone-else conflict like the web: keep the draft, reopen on the fresh row, reload', () => {
    expect(screen).toContain("code?: string })?.code === 'ARTIST_CHANGED'");
    expect(screen).toContain('changedArtistFrom(error)');
    expect(screen).toContain('setEditing({ ...editing, ...fresh })');
    expect(screen).toContain('rebaseArtistDraft(current, editing, fresh)');
    expect(screen).toContain('await refresh()');
  });

  it('refuses a link that is not a safe web address before sending it', () => {
    for (const bad of ['https://', 'https://a b', 'javascript:alert(1)', 'ftp://x.example', 'x.example']) expect(isWebAddress(bad)).toBe(false);
    expect(isWebAddress('https://x.example')).toBe(true);
    expect(screen.match(/!isWebAddress\(/g)).toHaveLength(3); // save, create and the field error
    expect(screen).toContain('linkError(editTried, draft.addLink)');
    expect(screen).toContain('linkError(createTried, newLink)');
  });

  it('guards unsaved edits, uses the shared retry label and the house fields, and has no merge panel', () => {
    expect(screen).toContain('useUnsavedGuard(dirty)');
    expect(screen).toContain('{leaveDialog}');
    expect(screen).toContain('label: RETRY_LABEL');
    expect(screen).toContain('LabeledTextInput');
    expect(screen).not.toContain('ArtistMergePanel');
  });

  it('scrolls to each result note and speaks it, because the buttons sit far below it', () => {
    expect(screen).toContain('const scrollRef = useNoticeScroll<ScrollViewInstance>(note);');
    expect(screen).toMatch(/<ScrollView\s+ref=\{scrollRef\}/);
    expect(screen).toContain('accessibilityLiveRegion="polite"');
  });

  it('spins only the button whose action runs and disables the other one', () => {
    expect(screen).toContain("loading={busy === 'save'} disabled={busy === 'create'}");
    expect(screen).toContain("loading={busy === 'create'} disabled={busy === 'save' || !canWrite || !newName.trim()}");
  });

  it('keeps its words in the shared copy file and matches the web wording', () => {
    expect(screen).toContain("from '@festie/shared/constants/manageArtistsCopy'");
    expect(COPY.nameError).toBe('Enter the artist name.');
    expect(COPY.linkError).toBe('Enter a full web address starting with https://.');
    expect(COPY.saved(1)).toBe('Saved. 1 festival updated.');
    expect(COPY.saved(2)).toBe('Saved. 2 festivals updated.');
    expect(COPY.created('Avello (NL)')).toBe('Created Avello (NL). It says "Not checked" until Festie checks it.');
  });
});
