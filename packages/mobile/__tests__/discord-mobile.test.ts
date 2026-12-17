// Source-level guards for Sign in with Discord on mobile (mobile tests run without an RN renderer).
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
    expect(src).toContain("if (p === 'discord') return mode === 'signin' && discordOk;");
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

  it('the consent modal uses the approved copy and only Allow turns sharing on', () => {
    expect(DISCORD_MOBILE_COPY.consentTitle).toBe('Let people in party favors compare your picks?');
    expect(DISCORD_MOBILE_COPY.consentBody).toBe(
      "Anyone in the party favors Discord server who linked Discord in Festie can post a comparison of your festival picks in the channel with /clash. People you blocked in Festie can't.",
    );
    expect(DISCORD_MOBILE_COPY.sharingHelp).toBe(DISCORD_MOBILE_COPY.consentBody);
    expect(DISCORD_MOBILE_COPY.consentBody).toBe(DISCORD_COPY.consentBody);
    expect([DISCORD_MOBILE_COPY.consentAllow, DISCORD_MOBILE_COPY.consentNotNow]).toEqual(['Allow', 'Not now']);
    const src = read('components/DiscordConsentHost.tsx');
    expect(src.match(/setDiscordSharing\(/g)).toHaveLength(1);
    expect(src).toContain('setDiscordSharing(true)');
    expect(read('app/_layout.tsx')).toContain('<DiscordConsentHost />');
    expect(read('app/(auth)/complete-signup.tsx')).toContain('if (isDiscordSignup(payload)) requestDiscordConsent();');
  });

  it('the reauth dialog offers Discord for a linked account', () => {
    const src = read('components/admin/ReauthDialog.tsx');
    expect(src).not.toContain("p !== 'discord');\n  return platform");
    expect(src).toContain("usable.includes('discord')");
    expect(src).toContain('discordReauth()');
  });

  it('complete-signup fills the suggested username', () => {
    expect(read('app/(auth)/complete-signup.tsx')).toContain("useState(payload?.suggestedUsername ?? '')");
  });
});
