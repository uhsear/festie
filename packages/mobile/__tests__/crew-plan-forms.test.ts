import { describe, expect, it } from 'vitest';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
// Source-level guards for the crew poll, ride, meeting point and packing forms. Mobile vitest runs in
// plain node with no RN renderer, so these read the files directly.
import { read } from './read-source';

const between = (src: string, from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));

describe('number keyboards', () => {
  const field = read('components/TextField.tsx');

  it('default to a done key, which makes iOS draw a bar that closes the pad', () => {
    expect(field).toContain("const numberPad = keyboardType === 'number-pad' || keyboardType === 'decimal-pad';");
    expect(field).toContain('keyboardType={keyboardType}');
  });

  it('keep a return key the caller sets', () => {
    expect(field).toContain("returnKeyType={returnKeyType ?? (numberPad ? 'done' : undefined)}");
  });

  it('move on from Open seats to Leaving from', () => {
    const src = read('components/CrewRides.tsx');
    expect(src).toMatch(/keyboardType="number-pad"[\s\S]{0,200}returnKeyType="next"\s+blurOnSubmit=\{false\}\s+onSubmitEditing=\{\(\) => departFromRef\.current\?\.focus\(\)\}/);
    expect(src).toContain('inputRef={departFromRef}');
  });
});

describe('new poll form', () => {
  const src = read('components/CrewPolls.tsx');
  const choose = between(src, 'const chooseKind =', '\n  };');
  const where = between(src, 'const startMeetWhere =', '\n  };');

  it('has one create button, which opens a poll of your own', () => {
    expect(src.match(/<Button[^>]*?icon="add"/g)).toHaveLength(1);
    expect(src).toContain("onPress={() => setKind('own')}");
  });

  it('keeps the kind in the snapshot that a failed create restores', () => {
    expect(between(src, 'const formSnapshot =', '\n')).toContain(' kind,');
    expect(between(src, 'const restoreForm =', '\n  };')).toContain('setKind(f.kind);');
    expect(between(src, 'const reset =', '\n  };')).toContain('setKind(null);');
  });

  it('offers Which set only while a set can be chosen, and falls back to your own poll', () => {
    expect(src).toContain('const canPickSet = !crewFestival || slots.length > 0;');
    expect(src).toContain("const shownKind = kind === 'set' && !canPickSet ? 'own' : kind;");
    expect(src).toContain("POLL_KINDS.filter((k) => k.id !== 'set' || canPickSet)");
  });

  it('clears only generated text on a change of kind', () => {
    expect(choose).toContain('const typedQuestion = question === autoQuestion ? \'\' : question;');
    expect(choose).toContain('const typed = options.filter((o) => !autoOptions.includes(o));');
    for (const reset of ['setMeetHint(false);', 'setSlotKey(null);', 'setPicked({});', "if (endChoice === 'setStart') setEndChoice('none');"]) {
      expect(choose).toContain(reset);
    }
  });

  it('never writes the Where to meet template over typed text', () => {
    expect(where).toContain('if (!typedQuestion.trim()) {');
    expect(where).toContain("setAutoQuestion('Meet where?');");
    expect(where).toContain('if (typed.some((o) => o.trim())) return;');
  });

  it('labels each option once', () => {
    expect(src).not.toMatch(/>\{`Option \$\{i \+ 1\}`\}</);
    expect(src).toContain('accessibilityLabel={`Poll option ${i + 1}`}');
  });
});

describe('meeting point form', () => {
  const src = read('components/CrewMeetingPoints.tsx');
  const place = between(src, 'testID="mp-location-input"', '/>');
  const submit = between(src, 'const handleCreate =', 'const handleRemove =');

  it('takes its words from the shared form copy', () => {
    expect(crewFormCopy.meetingPoint).toMatchObject({
      name: 'Name',
      place: 'Place',
      nameSpoken: 'Meeting point name',
      placeSpoken: 'Meeting point place',
      pinned: 'Pinned on the map',
      removePin: 'Remove pin',
    });
    expect(src).toContain('accessibilityLabel={crewFormCopy.meetingPoint.nameSpoken}');
    expect(place).toContain('accessibilityLabel={crewFormCopy.meetingPoint.placeSpoken}');
  });

  it('asks where once: no stage field, and the location button sits under Place', () => {
    expect(src).not.toContain('Near stage');
    expect(src).not.toContain('mp-stage-input');
    const at = src.indexOf('testID="mp-location-input"');
    expect(src.indexOf('label="Use my location"')).toBeGreaterThan(at);
    expect(src.indexOf('label="Use my location"')).toBeLessThan(src.indexOf('Meet at (optional)</Text>'));
  });

  it('says the point is pinned instead of printing coordinates', () => {
    expect(src).not.toContain('toFixed(4)');
    expect(src).toContain('{crewFormCopy.meetingPoint.pinned}');
    expect(src).toContain('accessibilityLabel={crewFormCopy.meetingPoint.removePin}');
  });

  it('sends the stage of an edited point back unchanged', () => {
    expect(between(src, 'const startEdit =', '\n  };')).toContain("setStageRef(point.stage_reference ?? '');");
    expect(submit).toContain('const stageReference = stageRef.trim() || null;');
    expect(between(submit, 'updateMeetingPoint(', '});')).toMatch(/\bstageReference,/);
  });

  it('drops the stage once the user types a different place', () => {
    expect(place).toMatch(/onChangeText=\{\(text\) => \{\s*setLocation\(text\);\s*setStageRef\(''\);\s*\}\}/);
  });
});

describe('packing item form', () => {
  it('focuses its field, but not when a failed add reopens it with its label', () => {
    const src = read('components/CrewPacking.tsx');
    expect(between(src, 'placeholder="Tent, cooler', '/>')).toContain('accessibilityLabel="Packing item label"');
    expect(src).toMatch(/autoFocus=\{!label\}\s+placeholder="Tent, cooler/);
  });
});

describe('list row actions', () => {
  const menu = /\{canRemove \? \(\s*<RowActions[\s\S]{0,300}?\{ key: 'edit', label: 'Edit' \}, \{ key: 'remove', label: 'Remove', destructive: true \}/;

  it.each(['components/CrewRides.tsx', 'components/CrewMeetingPoints.tsx'])('%s puts Edit and Remove behind one menu', (file) => {
    const src = read(file);
    expect(src).toMatch(menu);
    expect(src).not.toContain('trash-outline');
    expect(src).not.toContain('create-outline');
    expect(between(src, '<RowActions', '/>')).toMatch(/disabled=\{isInFlight\(\w+\)\}/);
  });

  it('keeps compass and directions on a meeting point row, stacked on a narrow screen or at large text', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toContain('name="compass-outline"');
    expect(src).toContain('name="navigate-outline"');
    expect(src).toContain('const stackActions = useLargeText() || width < 400;');
    // Half of a wide screen is narrow too, so a list in a column goes by the column.
    expect(src).toContain('const width = columnWidth ?? windowWidth;');
    expect(read('components/crew/CrewFindTab.tsx')).toContain('columnWidth={paneWidth}');
  });

  it('removes a packing item from the rename row, before the blur can save and close it', () => {
    const src = read('components/CrewPacking.tsx');
    const editRow = between(src, '<View style={styles.editRow}>', ') : readOnly ? (');
    expect(editRow).toMatch(/\{canRemove \? \(\s*<AppPressable[\s\S]*?onPressIn=\{\(\) => \{\s*cancelEditRef\.current = true;\s*\}\}\s*onPress=\{\(\) => \{\s*setEditingId\(null\);\s*handleDelete\(item\);\s*\}\}[\s\S]*?name="trash-outline"/);
    expect(src.match(/name="trash-outline"/g)).toHaveLength(1);
    expect(src).toContain('onLongPress: () => confirmDelete(item)');
  });
});
