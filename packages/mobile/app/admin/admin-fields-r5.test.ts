// Source-level guards for design-sweep round 5: admin form fields, festival-edit and publish-requests
// (no RN renderer in mobile vitest, so these pin the wiring in the source).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(join(here, '..', '..', ...parts), 'utf8');
const fields = read('components', 'admin', 'AdminFields.tsx');
const days = read('components', 'admin', 'festival-edit', 'FestivalDaysSection.tsx');
const stages = read('components', 'admin', 'festival-edit', 'FestivalStagesSection.tsx');
const statusCard = read('components', 'admin', 'festival-edit', 'FestivalStatusCard.tsx');
const edit = read('app', 'admin', 'festival-edit.tsx');
const audit = read('app', 'admin', 'audit.tsx');
const orgs = read('app', 'admin', 'organizations.tsx');
const publish = read('app', 'admin', 'publish-requests.tsx');

describe('AdminFields', () => {
  it('speaks every field error to VoiceOver through one FieldError', () => {
    expect(fields).toContain('useAnnounceIos(message)');
    expect(fields).not.toMatch(/<Text style=\{styles\.error\} accessibilityLiveRegion/);
    expect(fields).toContain('accessibilityHint={error ?? undefined}');
  });

  it('opens the native spinner on iOS and keeps typed entry', () => {
    expect(fields).toContain('function IosPickerField');
    expect(fields).toContain('display="spinner"');
    expect(fields).toContain("Platform.OS === 'android' ? AndroidPickerField : IosPickerField");
  });

  it('names every colour preset and explains an invalid hex', () => {
    const names = /STAGE_COLOR_NAMES: readonly string\[\] = \[([^\]]*)\]/.exec(fields)?.[1]?.split(',').filter((n) => n.trim()) ?? [];
    const presets = /STAGE_COLOR_PRESETS: readonly string\[\] = \[([^\]]*)\]/.exec(fields)?.[1]?.split(',').filter((n) => n.trim()) ?? [];
    expect(names.length).toBe(presets.length);
    expect(fields).toContain('Use 6 hex digits, for example');
    expect(fields).toContain('inkOnFill(hex, t.colors.text.onLightAccent, t.colors.text.onDark)');
  });

  it('shows No matches for an empty select search', () => {
    expect(fields).toContain('No matches');
  });
});

describe('festival-edit', () => {
  it('gives repeated fields context in their accessible names', () => {
    expect(days).toContain('accessibilityLabel={`Start time for ${setName}`}');
    expect(days).toContain('accessibilityLabel={`Add artist to ${dayName}`}');
    expect(stages).toContain('accessibilityLabel={`Name for stage ${stageIndex + 1}');
    expect(edit).toContain('accessibilityLabel={i === 0 ? `Artist for ${setName}`');
  });

  it('scrolls to and focuses the block an issue row names', () => {
    expect(edit).toContain('onPress={() => openIssue(issue)}');
    expect(edit).toContain('measureLayout');
    expect(edit).toContain('AccessibilityInfo.setAccessibilityFocus');
    expect(days).toContain('blockRef(`set:${s.id}`)');
    expect(stages).toContain('blockRef(`stage:${stage.id}`)');
  });

  it('keeps the form when a reload after save fails', () => {
    expect(edit).toContain('if (!hasLoaded.current) setLoadError(true)');
    expect(edit).toContain("Couldn't refresh the form");
  });

  it('offers Import lineup, Preview and Artists for draft and published festivals', () => {
    expect(statusCard).toContain("'/admin/festival-preview'");
    expect(statusCard).toContain("'/admin/artists'");
    expect(statusCard).toContain("'/admin/lineup-import'");
  });
});

describe('audit and organizations', () => {
  it('audit has an Apply button and says when the draft is not applied', () => {
    expect(audit).toContain('label="Apply"');
    expect(audit).toContain('Not applied yet');
  });

  it('organizations shows the create error above the button, with a Kind label and a disabled reason', () => {
    expect(orgs).toContain('{createError ? <FieldError message={createError} /> : null}');
    expect(orgs).not.toContain('error={createError}');
    expect(orgs).toContain('<Text style={styles.kindLabel}>Kind</Text>');
    expect(orgs).toContain('Enter a name of at least 2 characters.');
  });
});

describe('publish-requests', () => {
  it('keeps the loaded queue when a refresh fails', () => {
    expect(publish).toContain('if (error && !loaded)');
  });

  it('shows progress on the pressed button and leads with held alerts', () => {
    expect(publish).toContain("loading={isWorking('approve', r.festivalId)}");
    expect(publish).toContain('{held.length > 0 ? heldSection : null}');
    expect(publish).toContain('{held.length === 0 ? heldSection : null}');
  });
});
