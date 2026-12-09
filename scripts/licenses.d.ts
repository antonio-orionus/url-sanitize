import type { SanitizerCatalog } from '@url-sanitize/core';
export interface LicenseInputs {
  /** The default catalog, embedded in the native binary. */
  defaultCatalog: SanitizerCatalog;
  /** Each source package's own catalog, keyed by package directory. */
  sourcePackages: Record<string, SanitizerCatalog>;
}
export declare function writeLicenseArtifacts({
  defaultCatalog,
  sourcePackages
}: LicenseInputs): Promise<void>;
//# sourceMappingURL=licenses.d.ts.map
