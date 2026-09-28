export const FREE_LIBRARY_LIMIT = 10;

export type BacklogLimitContext = {
  library_count: number;
  free_limit: number;
  game_id?: number;
};

export class BacklogSaveCancelledError extends Error {
  constructor() {
    super("Backlog save cancelled");
    this.name = "BacklogSaveCancelledError";
  }
}

// The provider supplies the existing native paywall invocation. Keep billing UI
// outside the database, while enforcing the limit for every save entry point.
let requestProAccess: ((context: BacklogLimitContext) => Promise<boolean>) | undefined;
export function registerBacklogProAccess(handler: (context: BacklogLimitContext) => Promise<boolean>) {
  requestProAccess = handler;
  return () => {
    if (requestProAccess === handler) requestProAccess = undefined;
  };
}

export function createBacklogSaveGate() {
  let pending: Promise<unknown> = Promise.resolve();
  return function run<T>(
    readLibrary: () => Promise<{ count: number; alreadySaved: boolean; game_id?: number }>,
    save: () => Promise<T>,
    authorize: (context: BacklogLimitContext) => Promise<boolean> = (context) => requestProAccess?.(context) ?? Promise.resolve(false),
  ): Promise<T> {
    const result = pending.then(async () => {
      const { count, alreadySaved, game_id } = await readLibrary();
      if (!alreadySaved && count >= FREE_LIBRARY_LIMIT && !(await authorize({
        library_count: count,
        free_limit: FREE_LIBRARY_LIMIT,
        ...(game_id === undefined ? {} : { game_id }),
      }))) {
        throw new BacklogSaveCancelledError();
      }
      return save();
    });
    // Count and insert are serialized so simultaneous saves cannot exceed 10.
    pending = result.catch(() => undefined);
    return result;
  };
}
