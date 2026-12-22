import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AdminLayout from './AdminLayout';

const fetchAdminEnv = vi.fn();
vi.mock('@festie/shared/services/festivalAdmin', () => ({ fetchAdminEnv: () => fetchAdminEnv() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

const renderLayout = () =>
  render(
    <AdminLayout title="Admin" onTabChange={vi.fn()} activeTab="a" tabs={[{ id: 'a', label: 'A' }]}>
      <p>body</p>
    </AdminLayout>,
  );

describe('AdminLayout environment band', () => {
  beforeEach(() => fetchAdminEnv.mockReset());

  it('shows the band when a label is set', async () => {
    fetchAdminEnv.mockResolvedValue({ label: 'STAGING' });
    renderLayout();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'STAGING environment. Changes here do not reach festie.us.',
    );
  });

  it('shows no band without a label', async () => {
    fetchAdminEnv.mockResolvedValue({ label: null });
    renderLayout();
    await screen.findByText('body');
    await Promise.resolve();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('AdminLayout section picker', () => {
  it('is named "Admin section" and reports the chosen tab', async () => {
    fetchAdminEnv.mockResolvedValue({ label: null });
    const onTabChange = vi.fn();
    render(
      <AdminLayout
        title="Admin"
        onTabChange={onTabChange}
        activeTab="dashboard"
        tabs={[
          { id: 'dashboard', label: 'Dashboard' },
          { id: 'analytics', label: 'Analytics' },
        ]}
      >
        <p>body</p>
      </AdminLayout>,
    );
    const select = screen.getByRole('combobox', { name: 'Admin section' });
    expect(select).toHaveValue('dashboard');
    fireEvent.change(select, { target: { value: 'analytics' } });
    expect(onTabChange).toHaveBeenCalledWith('analytics');
    await screen.findByText('body');
  });
});

describe('AdminLayout section change', () => {
  const tabs = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'analytics', label: 'Analytics' },
  ];

  it('moves focus to the new tab h2 when the tab changes', () => {
    fetchAdminEnv.mockResolvedValue({ label: null });
    const { rerender } = render(
      <AdminLayout title="Admin" onTabChange={vi.fn()} activeTab="dashboard" tabs={tabs}>
        <p>body</p>
      </AdminLayout>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Dashboard' })).not.toHaveFocus();
    rerender(
      <AdminLayout title="Admin" onTabChange={vi.fn()} activeTab="analytics" tabs={tabs}>
        <p>body</p>
      </AdminLayout>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Analytics' })).toHaveFocus();
    expect(screen.getByRole('heading', { level: 2, name: 'Analytics' })).toHaveAttribute('data-focus-sink');
    expect(screen.getByLabelText('Admin content')).toHaveTextContent('Analytics section');
  });

  it('previews arrow-key moves on the select and applies on Enter', () => {
    fetchAdminEnv.mockResolvedValue({ label: null });
    const onTabChange = vi.fn();
    render(
      <AdminLayout title="Admin" onTabChange={onTabChange} activeTab="dashboard" tabs={tabs}>
        <p>body</p>
      </AdminLayout>,
    );
    const select = screen.getByRole('combobox', { name: 'Admin section' });
    fireEvent.keyDown(select, { key: 'ArrowDown' });
    fireEvent.change(select, { target: { value: 'analytics' } });
    expect(onTabChange).not.toHaveBeenCalled();
    fireEvent.keyDown(select, { key: 'Enter' });
    expect(onTabChange).toHaveBeenCalledWith('analytics');
  });
});
