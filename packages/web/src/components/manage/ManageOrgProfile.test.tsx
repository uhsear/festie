import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ManageOrganizationDetail } from '@festie/shared/services/organizer';
import { createTestQueryClient, renderWithQueryClient } from '../../test-utils';
import ManageOrgProfile from './ManageOrgProfile';

vi.mock('../../lib/toastContext', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }));

const org = (over: Partial<ManageOrganizationDetail> = {}) =>
  ({ id: 'o1', name: 'Venue A', displayName: null, contactEmail: null, website: null, verified: false, ...over }) as ManageOrganizationDetail;

const ui = (o: ManageOrganizationDetail, canEdit = true) => <ManageOrgProfile organization={o} canEdit={canEdit} />;

describe('ManageOrgProfile', () => {
  const client = createTestQueryClient();

  it('keeps a typed draft when a refetch brings other values, and offers a reload', async () => {
    const { rerender } = renderWithQueryClient(ui(org()), client);
    await userEvent.type(screen.getByLabelText('Contact email'), 'me@x.example');
    rerender(ui(org({ website: 'https://new.example' })));
    expect(screen.getByLabelText('Contact email')).toHaveValue('me@x.example');
    await userEvent.click(screen.getByRole('button', { name: 'Reload their version' }));
    expect(screen.getByLabelText('Website')).toHaveValue('https://new.example');
    expect(screen.getByLabelText('Contact email')).toHaveValue('');
  });

  it('takes new values at once while the form is untouched', () => {
    const { rerender } = renderWithQueryClient(ui(org()), client);
    rerender(ui(org({ website: 'https://new.example' })));
    expect(screen.getByLabelText('Website')).toHaveValue('https://new.example');
    expect(screen.queryByRole('button', { name: 'Reload their version' })).toBeNull();
  });

  it('links an https website in the read-only view', () => {
    renderWithQueryClient(ui(org({ website: 'https://v.example' }), false), client);
    expect(screen.getByRole('link', { name: 'https://v.example' })).toHaveAttribute('rel', 'noreferrer');
  });
});
