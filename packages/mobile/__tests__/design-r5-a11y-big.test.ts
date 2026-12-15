import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// Source-level guards for round 5: mobile vitest runs in plain node with no RN renderer.
import { read } from './read-source';

const ROOT = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === 'node_modules' || name === '__tests__') return [];
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith('.tsx') ? [full] : [];
  });
}

const FILES = ['app', 'components'].flatMap((d) => sourceFiles(join(ROOT, d)));

describe('progressbar Views', () => {
  it('are accessible, or VoiceOver drops the label', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/<View\b[^>]*?accessibilityRole="progressbar"[^>]*?>/gs)) {
        if (!/\baccessible\b(?!\w)(?!=\{false)/.test(m[0].replace(/accessibility\w+/g, ''))) offenders.push(`${file}: ${m[0].slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('micro type role', () => {
  // Badge and tab styles only (mobile/DESIGN.md: Micro is for tab labels and badges). Meaning text uses caption.
  const MEANING_STYLES: Record<string, string[]> = {
    'components/OfflineReadinessCard.tsx': ['detail', 'retryText', 'timeLabel'],
    'components/CrewStatus.tsx': ['sendHint', 'staleness', 'lastSeenText', 'clearText'],
    'components/RatingButtons.tsx': ['optionLabel'],
    'components/TimelineView.tsx': ['hintText', 'countdownText', 'countdownEta', 'countdownName', 'timeLabel', 'clashText', 'clashMinutes'],
    'components/SetCardMobile.tsx': ['reminderText', 'conflictText', 'priorityLabel'],
    'app/wrap.tsx': ['previewCaption', 'footer', 'topMeta', 'allStage', 'seenCount', 'memberEmpty'],
    'app/grid.tsx': ['cellTime', 'hourLabel', 'hintText', 'clashMinutes'],
    'components/TBASection.tsx': ['pickText'],
  };
  for (const [file, names] of Object.entries(MEANING_STYLES)) {
    it(`${file} keeps meaning text off micro`, () => {
      const src = read(file);
      for (const name of names) {
        const block = (src.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? '').replace(/^\s*\/\/.*$/gm, '');
        expect(block, name).toContain('typeStyle(');
        expect(block, name).not.toContain("typeStyle('micro'");
      }
    });
  }
});

describe('share and invite copy', () => {
  it('guards the full-crew guest branch and the retry', () => {
    const join = read('app/join/[code].tsx');
    expect(join).toContain('inviteUsable && !user && full');
    expect(join).toContain('inviteUsable && !user && !full');
    expect(read('components/InviteCard.tsx')).toContain('label={AUTH_COPY.tryAgain}');
  });

  it('uses LiveText for crew and invite errors so iOS announces them', () => {
    for (const f of ['app/join/[code].tsx', 'components/crew/CrewNoCrewView.tsx', 'components/CreateCrewForm.tsx', 'components/CrewSwitcherSheet.tsx']) {
      expect(read(f), f).toContain('<LiveText');
    }
  });

  it('toasts a failed share instead of swallowing it', () => {
    expect(read('components/PlanLinkPanel.tsx')).toContain('SHARE_FAILED_COPY');
    expect(read('hooks/usePicksCalendar.ts')).toContain('SHARE_FAILED_COPY');
    expect(read('app/(tabs)/picks.tsx')).toContain('SHARE_FAILED_COPY');
  });
});

describe('LoadErrorState', () => {
  it('defaults to the offline art when offline', () => {
    const src = read('components/LoadErrorState.tsx');
    expect(src).toContain('s.offlineMode');
    expect(src).toContain("'offline'");
  });
});
