export { detect, type DetectOptions } from './detect.ts';
export type { BloomData } from './bloom.ts';
export { buildCompanyList, type CompanyList, type CompanyTerm } from './detectors/company.ts';
export { FINGERPRINTABLE, fingerprint, hashTerm, normalizeTerm } from './hash.ts';
export { createMaskSession, mask, rehydrate, type Masked, type MaskSession, type Vault } from './mask.ts';
export { normalize, type Normalized } from './normalize.ts';
export { score, type Band, type Bands, type Destination, type Exposure, type Score } from './score.ts';
export { warmUp, warmUpSample } from './warm-up.ts';
export type { Finding, FindingType, Severity, Source, TermCategory } from './types.ts';
