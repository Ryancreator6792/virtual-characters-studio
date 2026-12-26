const trustedNotAppliedErrors = new WeakSet();

/**
 * Marks a provider failure as definitely not applied.
 *
 * Only trusted provider adapter code may construct this error, and only
 * after validating provider-specific evidence that proves the operation
 * was rejected before application. Generic SDK/network errors must remain
 * ambiguous even if they contain similarly named properties.
 */
export class ProviderNotAppliedError extends Error {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ProviderNotAppliedError";
    trustedNotAppliedErrors.add(this);
  }
}

export function isProviderNotAppliedError(error) {
  return Boolean(
    error &&
    typeof error === "object" &&
    trustedNotAppliedErrors.has(error)
  );
}
