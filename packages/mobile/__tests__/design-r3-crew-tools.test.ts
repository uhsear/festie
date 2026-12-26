import { describe, expect, it } from 'vitest';
import { crewFormCopy } from '@festie/shared/utils/crewFormCopy';
// Source-level guards for the round 3 crew tools fixes. Mobile vitest runs in plain node
// with no RN renderer, so these read the files directly.
import { read } from './read-source';

describe('schedule poll', () => {
  const src = read('components/CrewPolls.tsx');

  it('re-prefills the question through the shared helper and tells the empty cases apart', () => {
    expect(src).toContain('questionAfterSlotChange(question, autoQuestion, slot.startTime)');
    expect(src).toContain('scheduleSlotsEmptyReason(!!crewFestival, storeSets.length)');
    expect(src).toContain("label=\"Open this crew's festival\"");
  });

  it('drops the second create button from the empty state', () => {
    expect(src).not.toMatch(/action=\{\{ label: 'Create poll'/);
  });

  it('says so when no poll is open', () => {
    expect(src).toContain('No open polls.');
  });
});

describe('closed poll card', () => {
  it('shows the check only when the poll has a decision', () => {
    const src = read('components/CrewPollCard.tsx');
    expect(src).toContain("isClosed && decision.kind !== 'none'");
    expect(src).toContain("isClosed && decision.kind === 'none'");
  });
});

describe('expense form', () => {
  const src = read('components/CrewExpenses.tsx');

  it('exposes selected and checked state on its chips', () => {
    expect(src).toMatch(/accessibilityState=\{\{ selected: active \}\}\s+accessibilityLabel=\{`Category/);
    expect(src).toMatch(/accessibilityRole="checkbox"\s+accessibilityState=\{\{ checked: active \}\}/);
  });

  it('falls back to the username through nameOf, with one fallback word', () => {
    expect(src).not.toContain("m.name || 'Member'");
    expect(src).toContain("nameOf(m.userId) ?? 'Crewmate'");
  });

  it('keeps the micro role for badges only, and names its three groups with the section label', () => {
    for (const file of ['CrewExpenses', 'crew/MoneyRow', 'crew/MoneyLead', 'crew/ExpenseRow']) {
      expect(read(`components/${file}.tsx`), file).not.toContain("typeStyle('micro'");
    }
    const labels = [...src.matchAll(/<SectionLabel[^>]*>([^<]+)<\/SectionLabel>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Settle up', 'To confirm', 'Paid already']);
    expect(read('components/SectionLabel.tsx')).toContain('<Text accessibilityRole="header"');
  });

  it('leads the Money tab with a primary Add expense button, like web, or keeps a quiet one beside the list', () => {
    const tag = /<Button\s+icon="add"\s+label="Add expense"[^/]*/g;
    const [quiet, main, ...more] = [...src.matchAll(tag)].map((m) => m[0]);
    expect(more).toEqual([]);
    expect(quiet).toContain('variant="quiet"');
    expect(main).toMatch(/size="lg"\s+fullWidth/);
    expect(main).not.toContain('variant=');
    expect(src).toMatch(/const head = leadAdds \? \(\s*heading\s*\) : \(/);
    expect(src.indexOf('<MoneyLead')).toBeLessThan(src.indexOf('Amounts in {currency}'));
  });
});

describe('section title and add button', () => {
  it.each([
    ['CrewExpenses', 'readOnly \\|\\| showForm', 'Add expense', 'crew/CrewMoneyTab'],
    ['CrewPolls', 'readOnly \\|\\| shownKind', 'Create poll', 'crew/CrewPlanTab'],
    ['CrewRides', 'readOnly \\|\\| showForm', 'Post a ride', 'crew/CrewPlanTab'],
    ['CrewPacking', 'readOnly \\|\\| ended \\|\\| showForm', 'Add packing item', 'crew/CrewPlanTab'],
  ])('%s share one row, and the title stays without the button', (name, hidden, label, tab) => {
    const src = read(`components/${name}.tsx`);
    const row = src.slice(src.lastIndexOf('<View style={crewStyles.sectionHead}>'));
    expect(row).toMatch(new RegExp(`^<View style=\\{crewStyles\\.sectionHead\\}>\\s*\\{heading\\}\\s*\\{${hidden} \\? null : \\(\\s*<Button\\b[^/]*label="${label}"[^/]*size="sm"`));
    expect(read(`components/${tab}.tsx`)).toMatch(new RegExp(`<${name}\\b[^/]*heading=\\{\\s*<View style=\\{styles\\.sectionHeadTitle\\}>\\s*<SectionLabel`));
  });

  it('draws the Plan and status actions as the same small outline button', () => {
    for (const [name, label] of [
      ['CrewPolls', 'label="Create poll"'],
      ['CrewPacking', 'label="Add packing item"'],
      ['CrewRides', 'label="Post a ride"'],
      ['CrewStatus', "label={mine ? 'Update mine' : 'Share status'}"],
    ] as const) {
      const button = read(`components/${name}.tsx`).match(/<Button\b[^/]*\/>/g)!.find((tag) => tag.includes(label));
      expect(button, name).toContain('variant="secondary"');
      expect(button, name).toContain('size="sm"');
    }
  });

  it('puts Remind under the sentence and keeps the name in the spoken label', () => {
    const src = read('components/CrewExpenses.tsx');
    const receipts = src.slice(src.indexOf('{myReceipts.map('), src.indexOf('const everyonesBalance'));
    expect(receipts).toMatch(/<MoneyRow[\s\S]*>\s*\{readOnly \? null : \(\s*<Button[\s\S]*<\/MoneyRow>/);
    expect(read('components/crew/MoneyRow.tsx')).toMatch(/buttons: \{\s*flexDirection: 'row',\s*flexWrap: 'wrap',/);
    expect(receipts).toContain("label={remindedUserIds.has(s.fromUserId) ? 'Reminded today' : 'Remind'}");
    expect(receipts).toContain('`Remind ${s.fromName} to pay you`');
  });
});

describe('visible form labels', () => {
  it.each([
    ['components/CrewExpenses.tsx', ['Description', 'Amount ({currency})']],
    ['components/CrewMeetingPoints.tsx', ['{crewFormCopy.meetingPoint.name}', '{crewFormCopy.meetingPoint.place}']],
    ['components/CrewRides.tsx', ['Driver', 'Open seats', 'Leaving from', 'Note', 'When']],
    ['components/CrewPolls.tsx', ['Question']],
  ])('%s labels its fields above the input', (file, labels) => {
    const src = read(file);
    for (const label of labels) expect(src).toMatch(new RegExp(`<Text style=\\{styles\\.fieldLabel\\}>${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</Text>`));
  });

  it('calls the meeting point fields Name and Place, with no stage field', () => {
    expect(crewFormCopy.meetingPoint.name).toBe('Name');
    expect(crewFormCopy.meetingPoint.place).toBe('Place');
    expect(read('components/CrewMeetingPoints.tsx')).not.toContain('Near stage');
  });

  it('keeps hints as example placeholders only', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toContain('placeholder="e.g. Main entrance"');
  });
});

describe('labels start with the visible text (WCAG 2.5.3)', () => {
  it.each([
    ['components/CrewExpenses.tsx', 'accessibilityLabel="Add expense"'],
    ['components/CrewExpenses.tsx', '`Reminded today: ${s.fromName}`'],
    ['components/CrewPacking.tsx', 'accessibilityLabel="Add packing item"'],
    ['components/CrewPacking.tsx', '`Not bringing it: ${item.label}`'],
    ['components/CrewPacking.tsx', '`Remove claim: ${item.label}`'],
    ['components/CrewPolls.tsx', 'accessibilityLabel="Create poll"'],
    ['components/CrewPolls.tsx', "label: 'Your own'"],
    ['components/CrewPolls.tsx', "label: 'Which set'"],
    ['components/CrewPolls.tsx', "label: 'Where to meet'"],
    ['components/CrewMeetingPoints.tsx', 'accessibilityLabel="Add meeting point"'],
  ])('%s contains %s', (file, text) => {
    expect(read(file)).toContain(text);
  });

  it('names each poll kind chip as a radio', () => {
    expect(read('components/CrewPolls.tsx')).toMatch(/accessibilityRole="radio"\s+accessibilityState=\{\{ checked \}\}\s+accessibilityLabel=\{k\.label\}/);
  });
});

describe('packing', () => {
  const src = read('components/CrewPacking.tsx');

  it('shows a pencil and lets the Android back key cancel a rename', () => {
    expect(src).toContain('name="pencil-outline"');
    expect(src).toContain("BackHandler.addEventListener('hardwareBackPress'");
    expect(src).toContain('cancelEditRef.current');
  });

  it('drops the empty-state add button', () => {
    expect(src).not.toContain("action={{ label: 'Add item'");
  });
});

describe('meeting points', () => {
  it('opens the form in a sheet with a pinned main button on the Find tab, and inline on its own page', () => {
    const src = read('components/CrewMeetingPoints.tsx');
    expect(src).toMatch(/<CrewFormSheet visible=\{showForm\}[^>]*footer=\{formButton\}>\s*\{formFields\}\s*<\/CrewFormSheet>/);
    expect(src).toMatch(/<View style=\{styles\.formBox\}>[\s\S]*?\{formFields\}\s*\{formButton\}\s*<\/View>/);
    expect(read('components/crew/CrewFindTab.tsx')).not.toContain('onFormShown');
  });

  it('says nothing is upcoming when only past points exist', () => {
    expect(read('components/CrewMeetingPoints.tsx')).toContain('No meeting points right now.');
  });

  it('lifts the form above the Android keyboard in the new-point sheet', () => {
    const src = read('app/meeting-point-new.tsx');
    expect(src).toContain("behavior={Platform.OS === 'android' ? 'height' : undefined}");
  });
});

describe('rides', () => {
  const src = read('components/CrewRides.tsx');

  it('names a full ride and explains a day with no time', () => {
    expect(src).toContain('`Full: ${title}`');
    expect(src).toContain('Add a time to save the day');
  });
});

describe('SOS banner', () => {
  it('caps the font scale on every text node', () => {
    const src = read('components/SosBanner.tsx');
    expect(src.match(/maxFontSizeMultiplier=\{MAX_FONT_SCALE\}/g)).toHaveLength(4);
  });
});
