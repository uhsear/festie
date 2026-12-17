// Source-level guards for T33 packet P4 (privacy policy text and in-app Terms).
import { read } from './read-source';

const WEB = read('../../public/privacy.html');
const MOBILE = read('app/privacy.tsx');

// Lawyer notes, draft markers, database names and API paths must never reach users.
const FORBIDDEN = /DRAFT|[Cc]ounsel|<code>|users\.|_handle|\/api\/v1|Spotify Account|OAuth|username, and avatar/;

const webText = WEB.replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\/?(?:a|strong)\b[^>]*>/g, '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');

/** Every string literal in the mobile SUMMARY and SECTIONS data. */
function mobilePolicyStrings(): string[] {
  const data = MOBILE.slice(MOBILE.indexOf('const SUMMARY'), MOBILE.indexOf('function Bullet('));
  return [...data.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) =>
    (m[1] ?? m[2] ?? '').replace(/\\(.)/g, '$1'),
  );
}

describe('T33 privacy policy copy (source-level guards)', () => {
  it.each([
    ['public/privacy.html', WEB],
    ['app/privacy.tsx', MOBILE],
  ])('%s has no draft markers, lawyer notes, column names or API paths', (_name, src) => {
    expect(src).not.toMatch(FORBIDDEN);
  });

  it.each([
    ['public/privacy.html', WEB],
    ['app/privacy.tsx', MOBILE],
  ])('%s has the summary and the fixed-username statement', (_name, src) => {
    expect(src).toContain('In short');
    expect(src).toContain('Your username cannot be changed.');
  });

  it.each([
    ['public/privacy.html', WEB],
    ['app/privacy.tsx', MOBILE],
  ])('%s states the 90-day install-prompt count retention', (_name, src) => {
    expect(src).toContain('We delete the install-prompt counts after 90 days.');
  });

  it('the mobile text matches the web text word for word', () => {
    const strings = mobilePolicyStrings();
    expect(strings.length).toBeGreaterThan(100);
    for (const s of strings) expect(webText, s).toContain(s);
  });

  it('both copies carry the same Discord passages', () => {
    const mobile = mobilePolicyStrings().join(' ');
    const passages = [
      'Anyone in the party favors Discord server who linked Discord in Festie and turned on Share my picks in Discord can post a comparison',
      'Everyone in the server can see a comparison.',
      "People you blocked in Festie can't run /clash with you, but they can still read comparisons others post.",
      "/clash can only say that you can't be compared right now.",
      'members of the server can see a festie role on your Discord profile',
      'We keep the email only if Discord says it is verified.',
      'our bot also gives you the festie role in the party favors server',
      'The Discord parts of this policy apply from the day Sign in with Discord becomes available',
      'Share my picks in Discord',
    ];
    for (const p of passages) {
      expect(webText, p).toContain(p);
      expect(mobile, p).toContain(p);
    }
  });

  it('support.html says the same about who can run /clash and what it shows', () => {
    const support = read('../../public/support.html')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    for (const p of [
      'Anyone in the party favors Discord server who linked Discord in Festie and turned on Share my picks in Discord can post a comparison',
      'Everyone in the server can see a comparison.',
      "People you blocked in Festie can't run /clash with you, but they can still read comparisons others post.",
      "/clash can only say that you can't be compared right now.",
    ]) expect(support, p).toContain(p);
    expect(support).not.toContain('Only people who linked Discord in Festie can run /clash');
    expect(support).not.toContain('whether you turned on sharing');
  });

  // Fails on purpose until the owner approves the text and fills in the placeholders.
  it.each([
    ['public/privacy.html', WEB],
    ['app/privacy.tsx', MOBILE],
  ])('%s has an effective date and an operator name', (_name, src) => {
    expect(src).not.toContain('{PUBLISH DATE}');
    expect(src).not.toContain('[YOUR NAME]');
  });

  it('both copies carry the previous-policy line and the same effective date', () => {
    const webDate = WEB.match(/Effective Date: ([A-Z][a-z]+ \d{1,2}, \d{4})\./)?.[1];
    const mobileDate = MOBILE.match(/const EFFECTIVE_DATE = '([^']+)';/)?.[1];
    expect(webDate).toBeDefined();
    expect(mobileDate).toBe(webDate);
    expect(webText).toContain(`The previous policy applies until ${webDate}.`);
    expect(WEB).toContain('<a href="/privacy-previous.html">The previous policy</a> applies until');
    expect(MOBILE).toContain("const PREVIOUS_POLICY_PATH = '/privacy-previous.html';");
    expect(MOBILE).toContain('openPage(PREVIOUS_POLICY_PATH)');
    expect(MOBILE).toContain('Until then the previous policy applies.');
  });

  it.each([
    ['public/privacy.html', WEB],
    ['app/privacy.tsx', MOBILE],
  ])('%s says email is required and states the 90-day security log', (_name, src) => {
    expect(src).toContain('Email address (required)');
    expect(src).not.toContain('Email address (optional)');
    expect(src).toContain('We keep these records for up to 90 days.');
    expect(src).not.toContain('up to one year');
  });

  it('the privacy screen opens Terms the same way', () => {
    expect(MOBILE).toContain('openPage(GUEST_LEGAL_COPY.termsPath)');
  });
});
