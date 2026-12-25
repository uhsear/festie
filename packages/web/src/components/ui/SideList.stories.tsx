import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import SideList from './SideList';

const meta = {
  title: 'UI/SideList',
  component: SideList,
  tags: ['autodocs'],
} satisfies Meta<typeof SideList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    label: 'Account sections',
    current: 'notifications',
    onSelect: fn(),
    className: 'w-80',
    items: [
      { id: 'profile', label: 'Profile' },
      { id: 'notifications', label: 'Notifications' },
      { id: 'delete', label: 'Delete account', danger: true },
    ],
  },
};
