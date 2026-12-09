import type { SanitizerCatalog } from '@url-sanitize/core';
export type ConformanceCatalog = 'default' | 'all-sources';
export declare const allSourcesCatalog: SanitizerCatalog;
/** Throws on an unknown name, so a typo in a seed vector fails generation. */
export declare function catalogFor(name: string | undefined): SanitizerCatalog;
//# sourceMappingURL=catalogs.d.ts.map
