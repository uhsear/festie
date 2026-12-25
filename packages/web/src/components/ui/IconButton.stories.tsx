import type { Meta, StoryObj } from '@storybook/react-vite';
import { X, Trash2, Settings, Heart, Share2, MoreVertical } from 'lucide-react';
import IconButton from './IconButton';

const meta = {
  title: 'UI/IconButton',
  component: IconButton,
  tags: ['autodocs'],
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'danger'],
    },
    on: { control: 'boolean' },
    floating: { control: 'boolean' },
    disabled: { control: 'boolean' },
    label: { control: 'text' },
  },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    icon: <X />,
    label: 'Close',
  },
};

export const Danger: Story = {
  args: {
    icon: <Trash2 />,
    label: 'Delete',
    variant: 'danger',
  },
};

export const Chosen: Story = {
  args: {
    icon: <Heart />,
    label: 'Like',
    on: true,
  },
};

export const Floating: Story = {
  args: {
    icon: <Share2 />,
    label: 'Share',
    floating: true,
  },
};

export const Disabled: Story = {
  args: {
    icon: <Heart />,
    label: 'Like',
    disabled: true,
  },
};

// -- Every state, 320 px wide --

function EveryState({ theme }: { theme: 'stage' | 'daylight' }) {
  return (
    <div data-theme={theme} className="flex flex-wrap items-center gap-3 bg-bg-primary p-4" style={{ width: 320 }}>
      <IconButton icon={<Settings />} label="Settings" />
      <IconButton icon={<Trash2 />} label="Delete" variant="danger" />
      <IconButton icon={<Heart />} label="Like" on />
      <IconButton icon={<MoreVertical />} label="More" floating />
      <IconButton icon={<Heart />} label="Liked, floating" floating on />
      <IconButton icon={<Heart />} label="Disabled" disabled />
      <IconButton icon={<Share2 />} label="Floating, disabled" floating disabled />
    </div>
  );
}

const args = { icon: <X />, label: 'All states' };

export const AllStatesStage: Story = { args, render: () => <EveryState theme="stage" /> };

export const AllStatesDaylight: Story = { args, render: () => <EveryState theme="daylight" /> };
