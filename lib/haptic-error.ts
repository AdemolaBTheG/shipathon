/** An operation error whose user-facing failure feedback has already played. */
export class HapticFeedbackError extends Error {
  readonly feedbackAlreadyPlayed = true;

  constructor(error: unknown) {
    const message = error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null &&
          "message" in error && typeof error.message === "string"
        ? error.message
        : "The operation could not be completed.";
    super(message, { cause: error });
    this.name = "HapticFeedbackError";
  }
}

export function hasHapticFeedbackPlayed(error: unknown): boolean {
  return typeof error === "object" && error !== null &&
    "feedbackAlreadyPlayed" in error && error.feedbackAlreadyPlayed === true;
}
