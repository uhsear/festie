// Source-level guards for Sign in with Discord on mobile (mobile tests run without an RN renderer).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { availableProviders } from '@festie/shared/services';
import { DISCORD_MOBILE_COPY } from '@festie/shared/constants/discordMobileCopy';
import { DISCORD_COPY } from '@festie/shared/constants/discordCopy';
import { read } from './read-source';

describe('Discord on mobile', () => {
  it('lists Apple, Google, then Discord, and only when the server enables Discord', () => {
    const cfg = { google: { webClientId: 'w' }, apple: { servicesId: null }, discord: {} };
    expect(availableProviders(cfg, 'ios')).toEqual(['apple', 'google', 'discord']);
    expect(availableProviders(cfg, 'android')).toEqual(['google', 'discord']);
    expect(availableProviders({ ...cfg, discord: null }, 'android')).toEqual(['google']);
    expect(availableProviders({ google: cfg.google, apple: cfg.apple }, 'ios')).toEqual(['apple', 'google']);
  });

  it('ProviderButtons renders Discord after Apple and Google, on sign-in screens only, with no native module', () => {
    const src = read('components/ProviderButtons.tsx');
    expect(src).toContain("if (p === 'discord') return discordSignInVisible(mode, platform, discordOk, appleOk);");
    expect(src.indexOf("p === 'apple' && apple")).toBeLessThan(src.indexOf("p === 'discord' ?"));
    expect(src).toContain('DISCORD_MOBILE_COPY.continue');
    expect(src).toContain('availableProviders(cfg, platform)');
  });

  it('never imports expo-auth-session or adds a native module for Discord', () => {
    for (const f of ['lib/nativeProviders.ts', 'lib/discordAuth.ts', 'app/oauth/discord.tsx', 'app/discord/[action].tsx']) {
      expect(read(f)).not.toContain('expo-auth-session');
    }
    expect(read('lib/nativeProviders.ts')).toContain("import('expo-web-browser')");
    expect(read('app.config.js')).not.toMatch(/discord/i);
  });

  it('the festie:// route claims a held flow and signs in nothing else', () => {
    const src = read('app/oauth/discord.tsx');
    expect(src).toContain('discordFlow.claim()');
    expect(src).toContain('redeemDiscordLogin(code, flow.verifier)');
    expect(src).toContain('if (!flow) {');
  });

  it('the universal link route covers signin and link, and link goes through a reauth-aware ticket', () => {
    const src = read('app/discord/[action].tsx');
    expect(src).toContain("action === 'signin'");
    expect(src).toContain("action === 'link'");
    expect(src).toContain('withReauth(discordLink, ask)');
    expect(src).toContain('DISCORD_MOBILE_COPY.signedIn');
  });

  it('the account section links Discord with a ticket, unlinks it, and shows the sharing row only when linked', () => {
    const src = read('components/AccountSignInMethodsSection.tsx');
    expect(src).toContain("['google', 'apple', 'discord']");
    expect(src).toContain('withReauth(discordLink, ask)');
    expect(src).toContain("state.identities.some((i) => i.provider === 'discord') ? <DiscordSharingRow");
    expect(src).toContain('requestDiscordConsent()');
    expect(read('lib/discordAuth.ts')).toContain("createDiscordLinkTicket('link')");
  });

  it('the sharing row reads and writes the discord-sharing contract and starts off', () => {
    const src = read('components/DiscordSharingRow.tsx');
    expect(src).toContain('getDiscordSharing()');
    expect(src).toContain('setDiscordSharing(next)');
    expect(src).toContain('value={enabled === true}');
    expect(src).toContain('DISCORD_MOBILE_COPY.sharingHelp');
  });

  it('"Try again" after a failed save sends the same answer, so a failed "off" never turns sharing on', () => {
    const src = read('components/DiscordSharingRow.tsx');
    expect(src).toContain('const change = async (next: boolean) => {');
    expect(src).toMatch(/\} catch \(err\) \{\s*setFailed\(\{ reason: mapErrorToUserMessage\(err, DISCORD_MOBILE_COPY\.sharingFailed\), next \}\);\s*\} finally/);
    expect(src).toContain('onPress={() => void change(failed.next)}');
    // The switch and the retry are the only two ways to send an answer.
    expect(src.match(/\bchange\([^)]*\)/g)).toEqual(['change(v)', 'change(failed.next)']);
  });

  it('the Discord screens show the name in the same place as the sign-in screens', () => {
    const page = read('components/MessagePage.tsx');
    const top = 'paddingTop: insets.top + t.spacing[6]';
    expect(page).toContain('<BrandWordmark />');
    expect(page).not.toContain('festieNameArt');
    expect(page).toContain(top);
    expect(read('app/(auth)/login.tsx')).toContain(top);
    expect(page).toContain('paddingHorizontal: t.spacing[4]');
    expect(read('hooks/useAuthStyles.ts')).toContain('paddingHorizontal: t.spacing[4]');
  });

  it('the consent modal uses the approved copy and only Allow turns sharing on', () => {
    expect(DISCORD_MOBILE_COPY.consentTitle).toBe('Let people in party favors compare your picks?');
    expect(DISCORD_MOBILE_COPY.consentBody).toBe(
      "Anyone in the party favors Discord server who linked Discord in Festie and also allowed this can post a comparison of your festival picks in the channel with /clash. Everyone in the server can see a comparison. People you blocked in Festie can't run /clash with you, but they can still read comparisons others post. You can turn this off any time in More, under Sign-in methods. Our bot deletes a comparison 30 days after the festival ends. If it cannot reach one, we remove it by hand.",
    );
    expect(DISCORD_MOBILE_COPY.sharingHelp).toBe(DISCORD_MOBILE_COPY.consentBody);
    expect(DISCORD_MOBILE_COPY.consentBody).toBe(DISCORD_COPY.consentBody);
    expect([DISCORD_MOBILE_COPY.consentAllow, DISCORD_MOBILE_COPY.consentDeny]).toEqual(['Allow', "Don't allow"]);
    const src = read('components/DiscordConsentHost.tsx');
    expect(src.match(/setDiscordSharing\(/g)).toHaveLength(1);
    expect(src).toContain('setDiscordSharing(true)');
    expect(read('app/_layout.tsx')).toContain('<DiscordConsentHost />');
    expect(read('app/(auth)/complete-signup.tsx')).toContain('if (isDiscordSignup(payload)) requestDiscordConsent();');
  });

  it('Allow and Don\'t allow are the same Button at the same size and variant, and the modal discloses the role', () => {
    const src = read('components/DiscordConsentHost.tsx');
    const buttons = src.match(/<Button\b[\s\S]*?\/>/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain('label={DISCORD_MOBILE_COPY.consentDeny}');
    expect(buttons[1]).toContain('label={DISCORD_MOBILE_COPY.consentAllow}');
    // Refusing only closes. Sharing goes on from Allow and from nothing else.
    expect(buttons[0]).toContain('onPress={close}');
    expect(buttons[1]).toContain('onPress={() => void allow()}');
    expect(src.match(/\ballow\(\)/g)).toHaveLength(1);
    for (const b of buttons) {
      expect(b).toContain('variant="secondary" size="lg" style={!stacked && styles.half}');
    }
    // Only the words scroll, so both answers are always in view.
    expect(src.indexOf('</ScrollView>')).toBeLessThan(src.indexOf('<Button'));
    expect(src.indexOf('DISCORD_MOBILE_COPY.roleNotice')).toBeLessThan(src.indexOf('</ScrollView>'));
    expect(src).not.toContain('AppPressable');
    expect(src).toContain('DISCORD_MOBILE_COPY.roleNotice');
    expect(DISCORD_MOBILE_COPY.roleNotice).toBe('Linking gives you the festie role in party favors.');
  });

  it('the account section discloses the festie role next to Link Discord', () => {
    const src = read('components/AccountSignInMethodsSection.tsx');
    expect(src.indexOf('DISCORD_MOBILE_COPY.roleNotice')).toBeGreaterThan(-1);
    expect(src.indexOf('DISCORD_MOBILE_COPY.roleNotice')).toBeLessThan(src.indexOf('label={DISCORD_MOBILE_COPY.link}'));
  });

  it('finish sign-up tells the user the real email address is used for account email, and not for a hidden one', () => {
    const src = read('app/(auth)/complete-signup.tsx');
    expect(src).toContain('{payload.email ? (');
    expect(src).toContain('DISCORD_MOBILE_COPY.finishEmailNotice');
    expect(DISCORD_MOBILE_COPY.finishEmailNotice).toBe('Festie will email this address about your account. You can change it later in More.');
  });

  it('finish sign-up explains a missing Discord email under an empty field, and keeps Hidden by Apple for Apple', () => {
    const src = read('app/(auth)/complete-signup.tsx');
    expect(src).toContain("value={payload.email ?? (isDiscordSignup(payload) ? '' : PROVIDER_COPY.privateRelay)}");
    expect(src).toMatch(/\) : isDiscordSignup\(payload\) \? \(\s*<Text[^>]*>\s*\{DISCORD_MOBILE_COPY\.finishNoEmail\}/);
    expect(DISCORD_MOBILE_COPY.finishNoEmail).toBe('No verified email on your Discord account. Add one in More.');
  });

  it('the reauth dialog offers Discord for a linked account', () => {
    const src = read('components/admin/ReauthDialog.tsx');
    expect(src).not.toContain("p !== 'discord');\n  return platform");
    expect(src).toContain("usable.includes('discord')");
    expect(src).toContain('discordReauth()');
  });

  it('the reauth dialog never filters Discord out of the linked providers', () => {
    expect(read('components/admin/ReauthDialog.tsx')).not.toMatch(/filter\(\(p\) => p !== 'discord'\)\s*,\s*Platform/);
  });

  it('the reauth dialog clears an old Discord error during the opening render, before LiveText can announce it', () => {
    const src = read('components/admin/ReauthDialog.tsx');
    expect(src).toMatch(/if \(linked !== prevLinked\) \{\s*setPrevLinked\(linked\);\s*if \(linked\) setDiscordError\(null\);\s*\}/);
    expect(src).not.toContain('useEffect');
  });

  it('Stop all sharing refreshes the Discord sharing row', () => {
    const src = read('components/AccountPrivacySection.tsx');
    expect(src.indexOf('notifyDiscordSharingChanged()')).toBeGreaterThan(src.indexOf('await stopAllSharing()'));
  });

  it('the festie:// route and /discord/signin finish a sign-in like the button does', () => {
    expect(read('app/oauth/discord.tsx')).toContain('afterSignedIn(outcome.reactivated');
    expect(read('app/discord/[action].tsx')).toContain('afterSignedIn(outcome.reactivated');
    expect(read('components/ProviderButtons.tsx')).toContain('afterSignedIn(result.reactivated');
  });

  it('/discord/[action] checks that Discord is offered before it opens the browser, and a failure offers Try again and Back to sign in', () => {
    const src = read('app/discord/[action].tsx');
    expect(src.indexOf('await discordStartBlock(')).toBeGreaterThan(-1);
    expect(src.indexOf('await discordStartBlock(')).toBeLessThan(src.indexOf('await discordLogin()'));
    expect(src.match(/await discordStartBlock\(/g)).toHaveLength(1);
    // Its answer stops the flow: the screen says why, and no browser opens.
    expect(src).toMatch(/if \(blocked\) \{\s*setStop\(\{ kind: 'off', reason: blocked \}\);\s*return;\s*\}\s*offered = true;/);
    // Try again runs the whole effect once more, so that check comes first again.
    expect(src).toMatch(/const retry = \(\) => \{\s*started\.current = false;\s*setStop\(null\);\s*setAttempt\(\(n\) => n \+ 1\);\s*\};/);
    expect(src).toContain('label={PROVIDER_COPY.tryAgain} onPress={retry}');
    expect(src).toContain("router.replace('/(auth)/login')");
    expect(src).toContain('DISCORD_COPY.backToSignIn');
    // Both ways on stand together, also when the sign-in ways did not load: iOS has no Back when a link opened this screen.
    expect(src).toMatch(
      /\{stop\.kind === 'failed' \|\| stop\.kind === 'providers' \? \(\s*<>\s*<Button size="lg" label=\{PROVIDER_COPY\.tryAgain\} onPress=\{retry\} \/>[\s\S]{0,140}?<Button size="lg" variant="secondary" label=\{backLabel\} onPress=\{back\} \/>\s*<\/>\s*\) : null\}/,
    );
    expect(src).toContain("const back = action === 'link' ? home : () => router.replace('/(auth)/login');");
  });

  it('"Not now" and Back stop a link that still waits, before the browser opens', () => {
    const src = read('app/discord/[action].tsx');
    expect(src).toMatch(/const home = \(\) => \{\s*left\.current = true;\s*router\.replace\('\/'\);\s*\};/);
    expect(src).toContain('label={DISCORD_COPY.notNow} onPress={home}');
    // Back unmounts the screen.
    expect(src).toMatch(/left\.current = false;\s*return \(\) => \{\s*left\.current = true;\s*\};\s*\}, \[\]\);/);
    // Checked after the first answer, for sign-in and link, and again after the link ticket (lib/discordAuth.test.ts).
    expect(src).toMatch(/await discordStartBlock\(action, Platform\.OS\);\s*if \(left\.current\) return;/);
    expect(src).toMatch(/const discordLink = \(\) => startDiscordLink\(\(\) => left\.current\);\s*const done = await withReauth\(discordLink, ask\);/);
    expect(src).toMatch(/requestDiscordConsent\(\);\s*if \(!left\.current\) router\.replace\('\/'\);/);
  });

  it('web and mobile read the same words for each state', () => {
    const web = readFileSync(join(__dirname, '../../web/src/routes/discord-entry.tsx'), 'utf8');
    const mobile = read('app/discord/[action].tsx');
    for (const words of [
      'DISCORD_COPY.connecting',
      'DISCORD_COPY.openFestie',
      'DISCORD_COPY.failedTitle',
      'DISCORD_COPY.failedLine',
      'DISCORD_COPY.unavailableTitle',
      'DISCORD_COPY.alreadyLinked',
      'DISCORD_COPY.roleNotice',
      'DISCORD_COPY.notNow',
      'DISCORD_COPY.backToSignIn',
      'PROVIDER_COPY.loadFailedTitle',
      'PROVIDER_COPY.loadFailedLine',
    ]) {
      expect(web, words).toContain(words);
      expect(mobile, words).toContain(words);
    }
    for (const src of [readFileSync(join(__dirname, '../../web/src/routes/login-discord.tsx'), 'utf8'), read('app/oauth/discord.tsx')]) {
      expect(src).toContain('DISCORD_COPY.signingIn');
    }
    expect(DISCORD_MOBILE_COPY.signedIn).toBe(DISCORD_COPY.alreadySignedIn);
    expect(DISCORD_MOBILE_COPY.unavailable).toBe(DISCORD_COPY.unavailable);
  });

  it('the consent modal keeps the reason of a failed save on screen instead of closing', () => {
    const src = read('components/DiscordConsentHost.tsx');
    expect(src).toMatch(/\} catch \(err\) \{[^}]*setFailed\(mapErrorToUserMessage\(err, DISCORD_MOBILE_COPY\.sharingFailed\)\);\s*\} finally/);
    expect(src).toContain('{failed ? <DiscordFailure text={failed} /> : null}');
  });

  it('the reason of a failed save scrolls with the consent words and comes into view, so it never takes their room', () => {
    const src = read('components/DiscordConsentHost.tsx');
    const reason = src.indexOf('<DiscordFailure');
    expect(reason).toBeGreaterThan(src.indexOf('{DISCORD_MOBILE_COPY.roleNotice}'));
    expect(reason).toBeLessThan(src.indexOf('</ScrollView>'));
    expect(src).toContain('if (failed) words.current?.scrollToEnd(');
    expect(src).toMatch(/<ScrollView ref=\{words\}[^>]*onContentSizeChange=\{showReason\}>/);
  });

  it('the backdrop and Back do not close the consent modal while a save runs', () => {
    expect(read('components/DiscordConsentHost.tsx')).toContain('onClose={() => { if (!busy) close(); }}');
  });

  it('the sharing row reads nothing while disabled, reads again when enabled, and offers a retry', () => {
    const src = read('components/DiscordSharingRow.tsx');
    expect(src).toContain('if (disabled) return;');
    expect(src).toContain('[version, disabled, attempt]');
    expect(src).toContain('DISCORD_MOBILE_COPY.sharingLoadFailed');
    expect(src).toContain('PROVIDER_COPY.tryAgain');
  });

  it('complete-signup fills the suggested username', () => {
    expect(read('app/(auth)/complete-signup.tsx')).toContain("useState(payload?.suggestedUsername ?? '')");
  });
});
