import type { ErrorEnvelope, ErrorPayload } from "./types.js";

export class AdvisorError extends Error {
  public readonly code: string;
  public readonly recovery: "agent" | "user";
  public readonly fix: string;
  public readonly exitCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(options: ErrorPayload & { exitCode?: number }) {
    super(options.message);
    this.name = "AdvisorError";
    this.code = options.code;
    this.recovery = options.recovery;
    this.fix = options.fix;
    this.exitCode = options.exitCode ?? 1;
    this.details = options.details;
  }

  toEnvelope(): ErrorEnvelope {
    const error: ErrorPayload = {
      code: this.code,
      message: this.message,
      recovery: this.recovery,
      fix: this.fix,
    };
    if (this.details && Object.keys(this.details).length > 0) {
      error.details = this.details;
    }
    return { ok: false, error };
  }
}

export function toErrorEnvelope(err: unknown): ErrorEnvelope {
  if (err instanceof AdvisorError) {
    return err.toEnvelope();
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message,
      recovery: "user",
      fix: "Inspect the error message and verify registry directory permissions and Node >= 22 runtime.",
    },
  };
}
