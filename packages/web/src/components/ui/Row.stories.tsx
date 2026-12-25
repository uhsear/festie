import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Bell } from 'lucide-react';
import SectionLabel from '../features/SectionLabel';
import Avatar from './Avatar';
import Button from './Button';
import { Card } from './Card';
import Row, { SignDisc } from './Row';
import { StageRail } from './StageName';
import StatusWord from './StatusWord';

const meta = { title: 'UI/Row', component: Row, args: { name: 'Ana Lee' } } satisfies Meta<typeof Row>;

export default meta;
type Story = StoryObj<typeof meta>;

const face = (name: string) => <Avatar name={name} size={40} decorative />;
const press = () => {};

export const InACard: Story = {
  render: () => (
    <div style={{ width: 'min(24rem, 100vw - 32px)' }}>
      <SectionLabel action={<Button variant="quiet">See all</Button>}>Your crew</SectionLabel>
      <Card rows>
        <Row lead={face('Ana Lee')} name="Ana Lee" second="Lake Stage, 6 min walk" onPress={press} />
        <Row lead={<StageRail color="#496ea2" />} name="Gamma" second="22:00 to 23:00" end="Lake Stage" onPress={press} opens="page" />
        <Row lead={<StageRail color="#9d4d8d" />} name="Night Set" second={<StatusWord kind="soon">In 25m</StatusWord>} onPress={press} />
        <Row lead={<SignDisc><Bell /></SignDisc>} name="Gate B is closed" second="Use gate C." />
        <Row name="English" chosen onPress={press} />
        <Row name="Leave this crew" tone="danger" onPress={press} />
      </Card>
    </div>
  ),
};

export const TwoTargets: Story = {
  render: () => (
    <div style={{ width: 'min(18rem, 100vw - 32px)' }}>
      <Card rows>
        <Row
          help
          lead={face('Ben')}
          name="Ben"
          second="Needs help, 2 min ago"
          onPress={press}
          action={<Button variant="secondary">Find</Button>}
        />
        <Row
          lead={face('Cem')}
          name="Alexandria Montgomery-Featherstonehaugh"
          second="Last seen 12 min ago"
          onPress={press}
          action={<Button variant="secondary">Ask where they are</Button>}
        />
        <Row name="Tent pegs" second="Ana brings it" waiting />
        <Row name="Water" second="Nobody yet" />
      </Card>
    </div>
  ),
};

function Select() {
  const [on, setOn] = useState(['Ana Lee']);
  const [open, setOpen] = useState(false);
  return (
    <div style={{ width: 'min(20rem, 100vw - 32px)' }}>
      <Card rows>
        {['Ana Lee', 'Ben', 'Cem'].map((name) => (
          <Row
            key={name}
            lead={face(name)}
            name={name}
            selected={on.includes(name)}
            onPress={() => setOn((was) => (was.includes(name) ? was.filter((n) => n !== name) : [...was, name]))}
          />
        ))}
        <Row name="More people" expanded={open} onPress={() => setOpen(!open)} />
      </Card>
    </div>
  );
}

export const SelectAndExpand: Story = { render: () => <Select /> };
