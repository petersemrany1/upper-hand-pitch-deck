import { refreshAge, type Board } from "./model";

// Share concurrent reads and the last verified board within one signed-in session. No storage,
// service-worker cache, or cross-session lookups for private manager data.
export function sessionReader(
  read: () => Promise<Board>,
  update: () => Promise<Board>,
) {
  const sessions = new WeakMap<object, ReturnType<typeof create>>();
  function create() {
    let saved: Board | undefined,
      checked = 0;
    let loading: Promise<Board> | undefined,
      updating: Promise<Board> | undefined;
    const accept = (board: Board) => {
      if (!saved || board.asOf >= saved.asOf) saved = board;
      checked = Date.now();
      return saved;
    };
    function forget(error: unknown): never {
      saved = undefined;
      checked = 0;
      throw error;
    }
    return {
      peek: () => (Date.now() - checked < 60_000 ? saved : undefined),
      load: () =>
        (loading ??= read()
          .then(accept, forget)
          .finally(() => {
            loading = undefined;
          })),
      update: (board: Board) => {
        if (
          (board.version !== 3 || (board.calendar && board.hasRepReviews)) &&
          Date.now() - board.asOf < refreshAge
        )
          return Promise.resolve(board);
        return (updating ??= update()
          .then(accept, forget)
          .finally(() => {
            updating = undefined;
          }));
      },
    };
  }
  return (identity: object) => {
    let reader = sessions.get(identity);
    if (!reader) {
      reader = create();
      sessions.set(identity, reader);
    }
    return reader;
  };
}
