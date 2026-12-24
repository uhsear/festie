// Source-level guards for the More tab index and the settings pages it opens (mobile tests run without an RN renderer).
import { ACCOUNT_SECTIONS } from '@festie/shared/constants';
import { read } from './read-source';

const index = read('app/(tabs)/account.tsx');
const page = read('app/settings/[section].tsx');

/** The keys of a `const NAME ... = { key: value, ... };` map in a source file. */
const keysOf = (src: string, name: string) => {
  const start = src.indexOf(`const ${name}:`);
  const map = src.slice(start, src.indexOf('\n};', start));
  return [...map.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
};

describe('More tab index and settings pages', () => {
  const onIndex = ['signOut', 'danger'];
  const rows = ACCOUNT_SECTIONS.map((s) => s.id).filter((id) => !onIndex.includes(id));

  it('every section has a row, except the ones drawn on the index and Account, which the identity card opens', () => {
    expect(keysOf(index, 'ROW_ICON')).toEqual(rows.filter((id) => id !== 'account'));
    const card = read('components/AccountIdentityCard.tsx');
    expect(card).toContain("router.push('/settings/account')");
    expect(card).toContain('name="chevron-forward"');
    expect(index).toContain('onPress={confirmLogout}');
    expect(index).toContain('<AccountDangerSection');
  });

  it('a link to ?section=account still opens the page, though it has no row', () => {
    expect(index).toContain("if (section.id === 'account' || ROW_ICON[section.id]) router.push(pathOf(section.id));");
  });

  it('Sign out and Delete account are two one-line rows of one card', () => {
    const card = index.slice(index.indexOf('<AccountDangerSection'), index.indexOf('</AccountDangerSection>'));
    expect(card).toContain('onPress={confirmLogout}');
    const danger = read('components/AccountDangerSection.tsx');
    expect(danger.slice(danger.indexOf('<View style={styles.card}>'))).toMatch(/^<View style=\{styles\.card\}>\s*\{children\}/);
    expect(danger).not.toContain('rowHint');
  });

  it('Offline and data can save the festival, names it, and says what to do when there is nothing to save', () => {
    const body = page.slice(page.indexOf('function OfflinePage('), page.indexOf('function AppearancePage('));
    expect(body).toMatch(/festival && !summary\.hidden \? \([^]*\{festival\.name\}[^]*<OfflineReadinessCard\s+festivalId=\{festival\.id\}\s+hideDeleteMap/);
    expect(body).toMatch(/\) : \([^]*Pick an upcoming festival to save it for no signal\.[^]*router\.navigate\(SCHEDULE_HREF\)/);
    expect(body.indexOf('<OfflineReadinessCard')).toBeLessThan(body.indexOf('<LowPowerToggle />'));
    // The row below asks before it deletes, so the card's own button must not show beside it.
    expect(read('components/OfflineReadinessCard.tsx')).toContain('{hideDeleteMap ? null : deleteMapButton}');
  });

  it('every group heading is a SectionLabel above its card, and every card has one grey', () => {
    expect(page).toContain('<SectionLabel>{ACCOUNT_COPY.themeTitle}</SectionLabel>');
    expect(read('components/AccountSignInMethodsSection.tsx').match(/<SectionLabel>\{PROVIDER_COPY\.methodsTitle\}<\/SectionLabel>/g)).toHaveLength(2);
    const privacy = read('components/AccountPrivacySection.tsx');
    expect(privacy).toContain('<SectionLabel>{PRIVACY_COPY.title}</SectionLabel>');
    expect(privacy).toContain('<SectionLabel>{MODERATION_COPY.blockedListTitle}</SectionLabel>');
    for (const name of ['Data', 'Devices', 'SignInMethods', 'PublicSchedule', 'Privacy', 'History']) {
      expect(read(`components/Account${name}Section.tsx`), name).not.toContain('bg.secondary');
    }
  });

  it('every row opens a page with a body, except Admin, which opens its own screen', () => {
    expect(keysOf(page, 'PAGES')).toEqual(rows.filter((id) => id !== 'admin'));
    expect(index).toContain("id === 'admin' ? '/admin'");
    expect(page).toContain('if (!section || !PAGES[section.id]) return <TabsRedirect href="/(tabs)/account" />;');
  });

  it('the reminders row of the ready card opens the notifications page, not the bare More list', () => {
    const card = read('components/FestivalReadyCard.tsx');
    expect(card).toContain("reminders: { pathname: '/(tabs)/account', params: { section: 'notifications' } },");
  });

  it('a signed-out visitor sees no settings page', () => {
    expect(page).toContain('if (!user) return null;');
  });

  it('the index has no sideways chip row, and a second tap on the tab goes back to the top', () => {
    expect(index).not.toMatch(/<ScrollView[^>]*\bhorizontal\b/);
    expect(index).toContain('useScrollToTop(scrollRef)');
  });

  it('a page is titled with its section label in the native header', () => {
    expect(page).toContain('options={{ headerShown: true, title: section.label }}');
  });

  it('a theme option shows a radio mark in the icon column', () => {
    expect(page).toContain("name={checked ? 'radio-button-on' : 'radio-button-off'}");
    expect(page).not.toContain('name="checkmark"');
  });

  it('the legal links on the Help page are rows, and the ones that leave the app say so', () => {
    expect(page).not.toContain('LegalLinks');
    const rowOf = (title: string) => page.match(new RegExp(`<LinkRow(?:(?!/>)[^])*title=\\{ACCOUNT_COPY\\.${title}\\}(?:(?!/>)[^])*/>`))![0];
    expect(rowOf('terms')).toMatch(/\bexternal\b[^]*openPage\(GUEST_LEGAL_COPY\.termsPath\)/);
    expect(rowOf('privacyTitle')).toContain("router.push('/privacy')");
    expect(rowOf('privacyTitle')).not.toMatch(/\bexternal\b/);
    expect(rowOf('thirdPartyNotices')).toMatch(/\bexternal\b[^]*openPage\('\/third-party-notices\.txt'\)/);
    expect(read('components/GuestLegalFooter.tsx')).toContain('<LegalLinks items={items} testID="guest-legal-footer" />');
  });

  it('the identity card repeats neither the email nor the upload rules', () => {
    const card = read('components/AccountIdentityCard.tsx');
    expect(card).not.toContain('user?.email');
    expect(card).not.toContain('AVATAR_COPY.rules');
  });

  const cards = [
    'app/(tabs)/account.tsx', 'app/settings/[section].tsx', 'components/settings/LinkRow.tsx', 'components/AccountIdentityCard.tsx',
    'components/AccountDisplayNameSection.tsx', 'components/AccountEmailSection.tsx', 'components/AccountPasswordSection.tsx',
    'components/AccountPaymentHandlesSection.tsx', 'components/AccountEmailVerifySection.tsx', 'components/AccountDangerSection.tsx',
  ];

  it.each(cards)('%s hides its decorative icons from screen readers', (file) => {
    const src = read(file);
    for (const [tag] of src.matchAll(/<View style=\{styles\.rowIcon\}[^>]*>/g)) expect(tag).toContain('accessibilityElementsHidden');
    for (const [tag] of src.matchAll(/<Ionicons[^>]*'chevron-(?:forward|down)'[^>]*>/g)) expect(tag).toContain('accessibilityElementsHidden');
    for (const [tag] of src.matchAll(/<Ionicons[^>]*styles\.(?:saved|notice|match|callout)Icon[^>]*>/g)) expect(tag).toContain('accessible={false}');
  });

  // A forward chevron means "opens a page".
  it.each(['Danger', 'Devices', 'DisplayName', 'Email', 'Password', 'PaymentHandles'])('the closed %s row unfolds with a down chevron', (name) => {
    expect(read(`components/Account${name}Section.tsx`)).not.toContain("'chevron-up' : 'chevron-forward'");
  });

  it.each([cards[0]!, cards[1]!, cards[3]!, cards[8]!, cards[9]!])('%s fills its card with bg.card, so it does not look switched off in Daylight', (file) => {
    expect(read(file)).toMatch(/^ {2}(?:card|identity): \{[^}]*backgroundColor: t\.colors\.bg\.card,/m);
  });

  it.each([
    ['components/CrewPhotoLink.tsx', 'card'], ['components/CrewLiveLocation.tsx', 'row'], ['components/BeaconModal.tsx', 'row'],
    ['components/CrewLockRow.tsx', 'row'], ['components/CrewStatus.tsx', 'statusRow'], ['components/CrewMeetingPoints.tsx', 'pointRow'],
    ['components/CrewPacking.tsx', 'itemRow'], ['components/CrewRides.tsx', 'itemRow'], ['components/CrewPollCard.tsx', 'pollCard'],
    ['components/CrewHomeBase.tsx', 'addRow'], ['components/CrewHomeBase.tsx', 'card'], ['components/CrewCheckIn.tsx', 'card'],
    ['components/CrewExpenses.tsx', 'statBox'], ['components/CrewExpenses.tsx', 'ledger'], ['components/CrewExpenses.tsx', 'expenseRow'],
    ['components/CrewActivity.tsx', 'moreButton'], ['components/crew/CrewTopPicksCard.tsx', 'card'], ['app/crew-plan.tsx', 'card'],
    ['components/crew/styles.ts', 'overlapToggle'], ['components/crew/styles.ts', 'dangerButton'],
    ['components/FestivalReadyCard.tsx', 'card'], ['components/OfflineReadinessCard.tsx', 'card'], ['app/wrap.tsx', 'nextRow'],
    ['components/set-detail/styles.ts', 'priorityButton'], ['components/SetCardMobile.tsx', 'priorityButton'],
  ])('%s fills %s with bg.card too', (file, style) => {
    expect(read(file)).toMatch(new RegExp(`^ {2}${style}: \\{[^}]*backgroundColor: t\\.colors\\.bg\\.card,`, 'm'));
  });

  it('switches on a page use AppSwitch', () => {
    expect(page).not.toMatch(/<Switch\b/);
  });
});
