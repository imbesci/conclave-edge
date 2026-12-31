export class Failure {
  reason: string;
  at: string;
  constructor(reason: string, at = "") {
    this.reason = reason;
    this.at = at;
  }
}

export class Stop extends Error {
  failure: Failure;
  constructor(failure: Failure) {
    super(failure.reason);
    this.failure = failure;
  }
}

export const stop = (reason: string) => new Stop(new Failure(reason));
