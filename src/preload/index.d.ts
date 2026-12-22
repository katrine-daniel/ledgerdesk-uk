import type { LedgerDeskApi } from '../shared/ipc-contract'

declare global {
  interface Window {
    ledgerdesk: LedgerDeskApi
  }
}
