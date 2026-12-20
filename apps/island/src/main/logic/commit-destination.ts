import type { Destination } from '@hussh/engine';
import type { AccountType } from '../../shared/types.ts';

export const destinationFor = (accountType: AccountType): Destination => ({
  accountType,
  // Nothing about a tool's terms is known yet, so only the account type counts.
  trainsOnInputs: accountType !== 'company',
  retention: 'unknown',
  exposure: accountType === 'company' ? 0.4 : 1,
});
