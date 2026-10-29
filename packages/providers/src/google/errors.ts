/** Common base for every error this package's rating/match providers throw. */
export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** Invalid construction options (e.g. empty API key). */
export class ProviderConfigError extends ProviderError {}

/** HTTP 429, or 403 whose body indicates a quota / rate-limit reason. */
export class ProviderQuotaError extends ProviderError {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The request exceeded timeoutMs, or the caller's AbortSignal fired. */
export class ProviderTimeoutError extends ProviderError {}

/** The response did not match the expected shape. Never carries the API key. */
export class ProviderSchemaError extends ProviderError {
  constructor(
    message: string,
    readonly issues: string,
  ) {
    super(message);
  }
}

/** Any other non-2xx response (or network failure; status null). */
export class ProviderRequestError extends ProviderError {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}
