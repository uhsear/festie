import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import EmptyState from './EmptyState';
import FlagPlants from './FlagPlants';

const meta = {
  title: 'UI/FlagPlants',
  component: FlagPlants,
  tags: ['autodocs'],
} satisfies Meta<typeof FlagPlants>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const YouAreIn: Story = {
  render: () => (
    <EmptyState
      art={<FlagPlants />}
      title="You're in Night Owls"
      description="jordan, sam and casey can see your picks now."
      cta={{ label: 'See the crew', onClick: fn() }}
    />
  ),
};
