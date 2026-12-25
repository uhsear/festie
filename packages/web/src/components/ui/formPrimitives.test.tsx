import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Radio from './Radio';
import Select from './Select';
import Textarea from './Textarea';

describe('Radio', () => {
  it('names the radio from its label, reports changes and has a 24px control', async () => {
    const onChange = vi.fn();
    render(<Radio name="g" label="Stage" description="Dark look" checked={false} onChange={onChange} />);
    const radio = screen.getByRole('radio', { name: /Stage/ });
    expect(radio.className).toContain('h-6');
    expect(radio).toHaveClass('[.items-center>&]:mt-0');
    await userEvent.click(screen.getByText('Stage'));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not fire when disabled', async () => {
    const onChange = vi.fn();
    render(<Radio name="g" label="Nope" checked={false} disabled onChange={onChange} />);
    await userEvent.click(screen.getByRole('radio'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Select and Textarea', () => {
  it('use the 3:1 field border, 48px height and the outline focus pattern', () => {
    render(
      <>
        <Select aria-label="Pick" className="w-auto" defaultValue="">
          <option value="">None</option>
        </Select>
        <Textarea aria-label="Notes" />
      </>,
    );
    for (const el of [screen.getByRole('combobox', { name: 'Pick' }), screen.getByRole('textbox', { name: 'Notes' })]) {
      expect(el.className).toContain('border-border-input');
      expect(el.className).toContain('min-h-12');
      expect(el.className).toContain('focus-visible:outline-2');
      expect(el.className).not.toContain('focus-visible:ring-2');
    }
    expect(screen.getByRole('combobox').className).toContain('w-auto');
  });
});

// Source guard: raw fields must not use the 1.2:1 glass hairline, and aqua primary actions use ui/Button.
const OWNED = [
  'admin/AdminAnalytics.tsx',
  'admin/DayEditor.tsx',
  'admin/ArtistSlotMatch.tsx',
  'admin/LineupImportSource.tsx',
  'admin/AdminFestivals.tsx',
  'admin/AdminOrganizationDetail.tsx',
  'admin/FestivalAnnouncements.tsx',
  'admin/FestivalEditForm.tsx',
  'admin/FestivalStatusPanel.tsx',
  'admin/MapSiteplanPanel.tsx',
  'admin/MapZonesPanel.tsx',
  'features/IOSInstallDrawer.tsx',
  'features/RatingButtons.tsx',
  'features/UpdatePrompt.tsx',
  'manage/ManageFestivalList.tsx',
  'manage/ManageOrgProfile.tsx',
  'manage/ManageTeam.tsx',
];

describe('form primitive adoption', () => {
  it.each(OWNED)('%s has no glass-border field and no raw solid aqua button', (file) => {
    const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
    for (const tag of src.match(/<(?:input|select|textarea)\b[^>]*>/gs) ?? []) {
      expect(tag).not.toContain('glass-border');
    }
    for (const tag of src.match(/<button\b[^>]*>/gs) ?? []) {
      expect(tag).not.toMatch(/bg-accent-aqua(?![/\w-])/);
    }
  });
});
