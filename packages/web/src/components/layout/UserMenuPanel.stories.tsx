import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import UserMenuPanel from './UserMenuPanel';

const meta = {
  title: 'Layout/UserMenuPanel',
  component: UserMenuPanel,
  args: {
    open: true,
    ariaLabel: 'Account menu',
    onClose: fn(),
    children: <p className="text-sm text-text-secondary">Profile, settings and Sign out.</p>,
  },
} satisfies Meta<typeof UserMenuPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Menu: Story = {};

/** A phone of 320px: the menu stands at the bottom. */
export const Menu320: Story = { globals: { viewport: { value: 'mobile1' } } };

/** 320px with text at 140 %. */
export const MenuLargeText: Story = {
  globals: { viewport: { value: 'mobile1' } },
  decorators: [
    (Story) => (
      <>
        <style>{':root { font-size: 140%; }'}</style>
        <Story />
      </>
    ),
  ],
};
