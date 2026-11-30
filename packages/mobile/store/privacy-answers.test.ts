import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const md = readFileSync(join(here, 'privacy-answers.md'), 'utf8');
const appJson = JSON.parse(readFileSync(join(here, '..', 'app.json'), 'utf8')) as {
  expo: { ios: { privacyManifests: { NSPrivacyCollectedDataTypes: { NSPrivacyCollectedDataType: string }[] } } };
};
const declared = appJson.expo.ios.privacyManifests.NSPrivacyCollectedDataTypes.map((t) => t.NSPrivacyCollectedDataType);
const appleTable = (md.split('## Apple App Privacy')[1] ?? '').split('## Google Play Data safety')[0] ?? '';

describe('privacy answers', () => {
  it('lists every collected data type declared in app.json', () => {
    expect(declared.length).toBeGreaterThan(0);
    for (const type of declared) expect(appleTable).toContain(`\`${type}\``);
  });

  it('lists the 13 Apple data types the code collects, each linked or not as decided', () => {
    const linked: Record<string, 'Yes' | 'No'> = {
      Name: 'Yes', EmailAddress: 'Yes', OtherFinancialInfo: 'Yes', PreciseLocation: 'Yes', PhotosorVideos: 'Yes',
      OtherUserContent: 'Yes', UserID: 'Yes', DeviceID: 'Yes', ProductInteraction: 'Yes', CrashData: 'No',
      PerformanceData: 'No', OtherDiagnosticData: 'Yes', OtherDataTypes: 'Yes',
    };
    for (const [type, isLinked] of Object.entries(linked)) {
      const row = appleTable.split('\n').find((l) => l.includes(`\`NSPrivacyCollectedDataType${type}\``));
      expect(row, type).toBeDefined();
      const cells = row!.split('|').map((c) => c.trim());
      expect(cells[5], `${type} linked`).toBe(isLinked);
      expect(cells[4], `${type} purpose`).toMatch(/^App Functionality/);
    }
  });

  it('adds the Analytics purpose to Other User Content only', () => {
    const rows = appleTable.split('\n').filter((l) => /Analytics/.test(l.split('|')[4] ?? ''));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('NSPrivacyCollectedDataTypeOtherUserContent');
  });

  it('declares Product Interaction because of the security log', () => {
    expect(md).not.toMatch(/Do not declare it in App Privacy/);
    expect(appleTable).toContain('lib/audit-middleware.ts');
  });

  it('flags that the Play Contains ads answer changes when the Stay22 card ships', () => {
    expect(md).toMatch(/Contains ads.*Stay22/);
  });

  it('has no placeholders', () => {
    expect(md).not.toMatch(/TODO|TBD|FIXME/);
  });

  it('cites only code paths that exist', () => {
    const paths = [...md.matchAll(/`((?:routes|lib|public|packages)\/[^`\s]+\.[a-z]+)`/g)].map((m) => m[1] as string);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(existsSync(join(repoRoot, p)), p).toBe(true);
  });
});
