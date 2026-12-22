import type { IpcChannel, IpcInput, IpcOutput } from '@shared/ipc-contract'

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public issues: { path: string; message: string }[] = []
  ) {
    super(message)
  }
  /** Field-level messages keyed by field name. */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const i of this.issues) if (i.path && !out[i.path]) out[i.path] = i.message
    return out
  }
}

/** Call the main process. Every request is validated there; failures become ApiError. */
export async function api<C extends IpcChannel>(channel: C, ...args: IpcInput<C> extends void ? [] : [IpcInput<C>]): Promise<IpcOutput<C>> {
  if (!window.ledgerdesk) throw new ApiError('INTERNAL', 'LedgerDesk must be run as the desktop app (npm run dev), not in a web browser.')
  const res = await window.ledgerdesk.invoke(channel, ...args)
  if (!res.ok) throw new ApiError(res.error.code, res.error.message, res.error.issues)
  return res.data
}
