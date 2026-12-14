/** Rok pretrage: svaki mrežni korak staje kad rok prođe; ono što je skupljeno do tada se ipak ocenjuje i vraća. */
export class DeadlineReached extends Error {
  constructor() {
    super("deadline");
  }
}

export class Deadline {
  constructor(private readonly at: number) {}

  static in(seconds: number) {
    return new Deadline(Date.now() + seconds * 1000);
  }

  /** Preostale sekunde (može biti negativno). */
  remaining() {
    return (this.at - Date.now()) / 1000;
  }

  check() {
    if (this.remaining() <= 0) throw new DeadlineReached();
  }

  /** Timeout zahteva nikad ne prelazi rok. */
  cap(timeoutSeconds: number) {
    return Math.min(timeoutSeconds, this.remaining());
  }
}
