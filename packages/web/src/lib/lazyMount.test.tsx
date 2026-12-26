import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createLazyMount } from './lazyMount';
import { ToastProvider, useToasts } from './toastContext';

function Hello({ name }: { name: string }) {
  return <p data-testid="hello">{name}</p>;
}

type Hook = (wanted: boolean) => React.ComponentType<{ name: string }> | null;

// One Host per hook, so a rerender updates it instead of remounting it.
const hosts = new WeakMap<Hook, React.ComponentType<{ wanted: boolean }>>();
function host(useLazyMount: Hook, wanted: boolean) {
  if (!hosts.has(useLazyMount)) {
    hosts.set(useLazyMount, function Host({ wanted: w }: { wanted: boolean }) {
      const Comp = useLazyMount(w);
      return Comp ? <Comp name="x" /> : null;
    });
  }
  const Host = hosts.get(useLazyMount)!;
  return <Host wanted={wanted} />;
}

describe('createLazyMount', () => {
  it('does not call the loader until the component is wanted', async () => {
    const loader = vi.fn(async () => ({ default: Hello }));
    const { useLazyMount } = createLazyMount(loader);
    const { rerender } = render(host(useLazyMount, false));
    expect(loader).not.toHaveBeenCalled();
    rerender(host(useLazyMount, true));
    expect(await screen.findByTestId('hello')).toHaveTextContent('x');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('stays mounted after wanted turns false again, so an exit animation can finish', async () => {
    const { useLazyMount } = createLazyMount(async () => ({ default: Hello }));
    const { rerender } = render(host(useLazyMount, true));
    await screen.findByTestId('hello');
    rerender(host(useLazyMount, false));
    expect(screen.getByTestId('hello')).toBeInTheDocument();
  });

  it('returns a cached component on the first render, with no extra tick', async () => {
    const { useLazyMount, prefetch } = createLazyMount(async () => ({ default: Hello }));
    prefetch();
    await act(async () => {});
    render(host(useLazyMount, true));
    expect(screen.getByTestId('hello')).toBeInTheDocument();
  });

  it('retries after a failed load the next time it is wanted', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loader = vi.fn<() => Promise<{ default: typeof Hello }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Hello });
    const { useLazyMount } = createLazyMount(loader);
    const { rerender } = render(host(useLazyMount, true));
    await waitFor(() => expect(error).toHaveBeenCalled());
    rerender(host(useLazyMount, false));
    rerender(host(useLazyMount, true));
    expect(await screen.findByTestId('hello')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('calls onFail when a wanted load fails, so the caller can reset its trigger', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loader = vi.fn<() => Promise<{ default: typeof Hello }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Hello });
    const { useLazyMount } = createLazyMount(loader);
    const onFail = vi.fn();
    function Trigger() {
      const [open, setOpen] = useState(true);
      const Comp = useLazyMount(open, () => {
        onFail();
        setOpen(false);
      });
      return (
        <>
          <button onClick={() => setOpen(true)}>open</button>
          {Comp && <Comp name="x" />}
        </>
      );
    }
    render(<Trigger />);
    await waitFor(() => expect(onFail).toHaveBeenCalledTimes(1));
    // The reset does not retry on its own.
    await act(async () => {});
    expect(loader).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByTestId('hello')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('raises one toast for a tap whose parts all failed, and none for a part nobody asked for or whose caller said so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = () => createLazyMount<{ name: string }>(async () => { throw new Error('offline'); }).useLazyMount;
    const [first, second, background, ownWords] = [failing(), failing(), failing(), failing()];
    let toasts: string[] = [];
    function Page({ tapped }: { tapped: boolean }) {
      first(tapped, () => {});
      second(tapped, () => {});
      background(true);
      ownWords(true, () => true);
      toasts = useToasts().map((t) => `${t.type}: ${t.message}`);
      return null;
    }
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    const { rerender } = render(<ToastProvider><Page tapped={false} /></ToastProvider>);
    await settle();
    expect(toasts).toEqual([]);
    rerender(<ToastProvider><Page tapped /></ToastProvider>);
    await settle();
    expect(toasts).toEqual(["error: Couldn't open that. Check your connection and try again."]);
    expect(error).toHaveBeenCalledTimes(4);
    error.mockRestore();
  });

  it('returns a component that a prefetch finished while the hook was mounted and waiting', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { useLazyMount, prefetch } = createLazyMount(async () => {
      await gate;
      return { default: Hello };
    });
    prefetch();
    const { rerender } = render(host(useLazyMount, false));
    release();
    await act(async () => {});
    rerender(host(useLazyMount, true));
    expect(screen.getByTestId('hello')).toBeInTheDocument();
  });

  it('gives the component to a caller only when its chunk is in', async () => {
    const { prefetch, ready } = createLazyMount(async () => ({ default: Hello }));
    prefetch();
    expect(ready()).toBeNull();
    await act(async () => {});
    expect(ready()).toBe(Hello);
  });

  it('prefetch swallows a failed load', async () => {
    const { prefetch } = createLazyMount(async () => {
      throw new Error('offline');
    });
    expect(() => prefetch()).not.toThrow();
    await act(async () => {});
  });
});
