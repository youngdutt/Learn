/**
 * A StepRunner for running a manifest WITHOUT Inngest — evals and local dev.
 *
 * Same executor, different durability: Inngest gives production runs
 * resume-after-failure; this gives CI and the eval harness a plain in-process
 * run with per-step timings. It also enforces the manifest's maxConcurrency,
 * which Inngest handles at the function level in production.
 */
import type { StepRunner } from "./engine.js";

export interface StepTiming {
  id: string;
  ms: number;
  ok: boolean;
  error?: string;
}

export class LocalStepRunner implements StepRunner {
  readonly timings: StepTiming[] = [];
  private active = 0;
  private readonly maxConcurrency: number;
  private readonly queue: (() => void)[] = [];

  constructor(maxConcurrency = 4) {
    this.maxConcurrency = Math.max(1, maxConcurrency);
  }

  private async acquire(): Promise<void> {
    if (this.active < this.maxConcurrency) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active++;
  }

  private release(): void {
    this.active--;
    const next = this.queue.shift();
    if (next) next();
  }

  async run<T>(id: string, fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    const started = Date.now();
    try {
      const result = await fn();
      this.timings.push({ id, ms: Date.now() - started, ok: true });
      return result;
    } catch (err) {
      this.timings.push({
        id,
        ms: Date.now() - started,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      this.release();
    }
  }
}
