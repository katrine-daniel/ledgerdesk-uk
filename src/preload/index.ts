import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNEL_NAMES } from '@shared/ipc-channels'
import type { LedgerDeskApi } from '@shared/ipc-contract'

const allowed = new Set<string>(IPC_CHANNEL_NAMES)

// The renderer gets exactly one capability: invoke a whitelisted, schema-validated channel.
const api: LedgerDeskApi = {
  invoke: ((channel: string, payload?: unknown) => {
    if (!allowed.has(channel)) return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    return ipcRenderer.invoke(channel, payload)
  }) as LedgerDeskApi['invoke']
}

contextBridge.exposeInMainWorld('ledgerdesk', api)
