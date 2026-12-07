/**
 * Thrown when page metrics monitoring exceeds retry limit without achieving stability
 */
export class MetricsTimeoutError extends Error {
  static {
    this.prototype.name = 'MetricsTimeoutError';
  }
}

/**
 * Thrown in strict mode for what is otherwise a warning
 */
export class ScreenshotCheckError extends Error {
  static {
    this.prototype.name = 'ScreenshotCheckError';
  }
}

/**
 * Thrown when screenshot retake attempts exceed retry limit without getting identical images
 */
export class RetakeExceededError extends Error {
  static {
    this.prototype.name = 'RetakeExceededError';
  }
}

/**
 * Thrown when the page does not settle before a capture within the
 * `flakiness.timeout` time limit
 */
export class StabilityTimeoutError extends Error {
  static {
    this.prototype.name = 'StabilityTimeoutError';
  }
}

/**
 * Thrown when the captures of a story repeated with `STORYCAP_REPEAT` differ,
 * the run stopped before every capture asked for, or fewer than two were taken
 */
export class RepeatCaptureError extends Error {
  static {
    this.prototype.name = 'RepeatCaptureError';
  }
}
