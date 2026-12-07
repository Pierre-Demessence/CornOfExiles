import type { SpikeError, SpikeErrorCode } from './result';

/** A problem the page shows and publishes as an error instead of a result. */
export class SpikeFailure extends Error {
  readonly code: SpikeErrorCode;

  constructor(code: SpikeErrorCode, message: string) {
    super(message);
    this.code = code;
  }

  toError(): SpikeError {
    return { code: this.code, message: this.message };
  }
}
