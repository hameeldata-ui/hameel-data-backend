export class EducationUnsupportedError extends Error {
  constructor() {
    super("Education services are coming soon and no approved provider endpoint is configured.");
    this.name = "EducationUnsupportedError";
  }
}

/**
 * Education services remain intentionally fail-closed until an approved
 * provider endpoint and activation decision are supplied.
 */
export async function purchaseEducationService(): Promise<never> {
  throw new EducationUnsupportedError();
}
