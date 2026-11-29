/** Test double for the emitter's generic fan-out methods over a fake `io`; a null `io` drops every emit. */
export function ioEmitter(io: any) {
  return {
    toCrew: (crewId: string, event: string, payload: unknown, exceptUserIds: string[] = []) => {
      const room = io?.to('crew:' + crewId);
      return (exceptUserIds.length ? room?.except(exceptUserIds.map((id) => 'user:' + id)) : room)?.emit(event, payload);
    },
    toRoom: (room: string | string[], event: string, payload: unknown) => io?.to(room).emit(event, payload),
    broadcast: (event: string, payload: unknown) => io?.emit(event, payload),
  };
}
