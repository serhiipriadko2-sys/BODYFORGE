/** Runs requestAnimationFrame only while a 3D surface actually needs animation.
 * The callback may synchronously turn the loop off; it is never rearmed then. */
export class ActiveFrameLoop {
  private pending: number | null = null;
  private active = false;
  private stopped = false;
  private generation = 0;

  constructor(
    private readonly onFrame: (time: number) => void,
    private readonly requestFrame: (callback: (time: number) => void) => number,
    private readonly cancelFrame: (id: number) => void,
  ) {}

  setActive(active: boolean): void {
    if (this.stopped || this.active === active) return;
    this.active = active;
    this.generation++;
    if (!active) {
      if (this.pending !== null) {
        this.cancelFrame(this.pending);
        this.pending = null;
      }
    } else if (this.pending === null) {
      this.schedule(this.generation);
    }
  }

  stop(): void {
    this.setActive(false);
    this.stopped = true;
  }

  private schedule(generation: number): void {
    this.pending = this.requestFrame((time) => this.tick(time, generation));
  }

  private tick(time: number, generation: number): void {
    // A callback cancelled before pause/resume cannot clear the new pending RAF.
    if (generation !== this.generation) return;
    this.pending = null;
    if (!this.active || this.stopped) return;
    try {
      this.onFrame(time);
    } finally {
      if (generation === this.generation && this.active && !this.stopped && this.pending === null) {
        this.schedule(generation);
      }
    }
  }
}

/** Coalesce explicit invalidations into one pending browser frame. Unlike an
 * active animation loop this owns no recurring work when the scene is idle.
 * Cancellation invalidates late callbacks before a replacement is scheduled. */
export class FrameInvalidation {
  private pending: number | null = null;
  private generation = 0;
  private stopped = false;

  constructor(
    private readonly onFrame: (time: number) => void,
    private readonly requestFrame: (callback: (time: number) => void) => number,
    private readonly cancelFrame: (id: number) => void,
  ) {}

  request(): void {
    if (this.stopped || this.pending !== null) return;
    const generation = ++this.generation;
    this.pending = this.requestFrame(time => {
      if (this.stopped || generation !== this.generation) return;
      this.pending = null;
      this.onFrame(time);
    });
  }

  cancel(): void {
    this.generation++;
    if (this.pending !== null) {
      const id = this.pending;
      this.pending = null;
      this.cancelFrame(id);
    }
  }

  stop(): void {
    this.stopped = true;
    this.cancel();
  }
}
