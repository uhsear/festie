import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Source-level guards: mobile tests run in plain node with no RN render harness.
const screen = readFileSync(join(__dirname, '..', 'app', 'friend-picks.tsx'), 'utf8');

describe('T38 mobile friend picks', () => {
  it('add=1 scrolls to the add section and focuses its heading', () => {
    expect(screen).toContain("add !== '1'");
    expect(screen).toContain('listRef.current?.getScrollResponder()?.scrollToEnd({ animated: false })');
  });
  it('waits for the add section before it uses up its one scroll, because the profile can arrive after the picks', () => {
    expect(screen).toContain("if (add !== '1' || !canAdd || scrolledToAdd.current) return;");
    expect(screen).toContain('}, [add, canAdd]);');
  });
  it('follows the end while the list still lays out rows, until the user drags', () => {
    expect(screen).toContain('onLayout={jumpToAdd}');
    expect(screen).toContain('onContentSizeChange={jumpToAdd}');
    expect(screen).toContain('onScrollBeginDrag={stopJump}');
  });
  it("ignores the other festival's profile while a switch loads", () => {
    expect(screen).toContain('currentProfile.festivalId !== payload?.festivalId');
    expect(screen).toContain('const mine = sameFestival && !otherProfile ?');
  });

  it('uses the shared compare and add helpers', () => {
    for (const name of [
      'parseSharedPicksRef',
      'compareSharedPicks',
      'planSharedPicksAdd',
      'bulkSavePicks',
      'restorePicks',
    ]) {
      expect(screen).toContain(name);
    }
  });

  it('reads through the shared service, not fetch', () => {
    expect(screen).toContain('fetchSharedPicks');
    expect(screen).not.toContain('fetch(');
  });
});

describe('friend picks on an archived or finished festival', () => {
  it('offers no tick box or Add, because the server refuses the picks', () => {
    expect(screen).toContain('const canAdd = !!user && !!currentProfile && !!mine && !readOnly;');
    expect(screen).toContain('const readOnly = useFestivalEnded();');
  });
  it('does not ask a viewer without a profile to join, because the server refuses that too', () => {
    expect(screen).toMatch(/\) : !currentProfile && !readOnly \? \(\s*<View style=\{styles\.banner\}>/);
  });
});

describe('friend picks for a viewer who has not joined', () => {
  it('joins the festival on this screen instead of leading to the lineup', () => {
    const banner = screen.slice(screen.indexOf(') : !currentProfile && !readOnly ? ('), screen.indexOf('const header ='));
    expect(banner).toContain('label={SET_SHEET_COPY.join.cta}');
    expect(banner).toContain('joinFestival(payload.festivalId)');
    expect(banner).toContain('SET_SHEET_COPY.join.failure');
    expect(banner).not.toContain('router.');
  });
});

describe('friend picks parity (F16)', () => {
  it('sends sign-in back to the shared link and waits for the festival list', () => {
    expect(screen).toContain("setReturnTo(`/friend-picks?from=");
    expect(screen).toContain('festivalsPending');
  });
  it('asks a guest from an add link to sign in to add, and keeps add=1 through sign-in', () => {
    expect(screen).toContain("signInTo(add === '1' && !linkOver ? 'add these picks' : 'compare these picks with yours')");
    expect(screen).toContain(
      'const linkOver = sameFestival && !festivalsPending ? readOnly : isSharedPicksFestivalOver(payload, festivals);',
    );
    expect(screen).toContain("${encodeURIComponent(from ?? '')}${add === '1' ? '&add=1' : ''}`);");
  });
});

describe('friend picks design sweep round 2', () => {
  it('offers Open Festie on the bad-link and dead-link states', () => {
    expect(screen).toContain("router.replace('/(tabs)')");
    expect(screen).toMatch(/<EmptyState icon="link-outline" title=\{BAD_LINK\} action=\{openFestie\}/);
    expect(screen).toContain(': openFestie');
  });
  it('guards stage text contrast and gives each priority mark its own icon', () => {
    expect(screen).toContain('ensureStageTextContrast(stageColor, t.colors.bg.card)');
    expect(screen).toContain('marks.map((m)');
  });
  it('pins the add action and says when the friend has no picks', () => {
    expect(screen).toContain('addBar');
    expect(screen).toContain('has no picks for');
  });
});

describe('friend picks design sweep round 5', () => {
  it('hands focus to the add heading after a successful add', () => {
    expect(screen).toContain('AccessibilityInfo.setAccessibilityFocus');
    expect(screen).toContain('addHeadingRef');
  });
  it('explains the pre-ticked picks in the header, before the list', () => {
    const header = screen.slice(screen.indexOf('const header ='), screen.indexOf('const footer ='));
    expect(header).toContain('Their Must See picks are ticked');
    expect(screen.slice(screen.indexOf('const footer ='), screen.indexOf('const renderItem'))).not.toContain('Their Must See');
  });
  it('names the friend in the row marks and matches the web copy', () => {
    expect(screen).toContain('label: username');
    expect(screen).not.toContain("label: 'Them'");
    expect(screen).toContain('label="Loading picks…"');
    expect(screen).toContain("title: 'Friend picks'");
  });
});
