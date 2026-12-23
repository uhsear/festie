import { describe, expect, it } from 'vitest';
import { createFormTurn } from './formTurn';

// Lets every released waiter run.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function waiter(turn: ReturnType<typeof createFormTurn>) {
  const state = { released: false };
  void turn.wait().then(() => (state.released = true));
  return state;
}

describe('createFormTurn', () => {
  it('releases at once while the form is closed', async () => {
    const draft = waiter(createFormTurn());
    await settle();
    expect(draft.released).toBe(true);
  });

  it('holds a draft while the form is open and releases it on close', async () => {
    const turn = createFormTurn();
    turn.setOpen(true);
    expect(turn.isTaken()).toBe(true);
    const draft = waiter(turn);
    await settle();
    expect(draft.released).toBe(false);
    turn.setOpen(false);
    await settle();
    expect(draft.released).toBe(true);
  });

  it('hands out one draft per closing, in order, so none overwrites another', async () => {
    const turn = createFormTurn();
    const first = waiter(turn);
    const second = waiter(turn);
    await settle();
    expect([first.released, second.released]).toEqual([true, false]);
    turn.setOpen(true); // the first draft's form
    await settle();
    expect(second.released).toBe(false);
    turn.setOpen(false);
    await settle();
    expect(second.released).toBe(true);
  });
});
