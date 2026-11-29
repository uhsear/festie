import { mock } from 'node:test';

// Fake Socket.IO server for route tests: io.to(room).emit(...) is recorded on _emit,
// and io.to(room).except(rooms) on _except.
// Kept free of DB and server imports so mock-only tests need no Postgres.
export function makeIo() {
  const emitFn = mock.fn(() => {});
  const exceptFn = mock.fn((_rooms: string[]) => ({ emit: emitFn }));
  return {
    to: mock.fn(() => ({ emit: emitFn, except: exceptFn })),
    _emit: emitFn,
    _except: exceptFn,
  };
}
