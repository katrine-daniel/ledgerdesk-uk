import { vi } from 'vitest'
import { fakeApi } from './harness'

vi.mock('../../../src/renderer/src/lib/api', () => ({
  api: (channel: string, input?: Record<string, unknown>) => fakeApi(channel, input),
  ApiError: class ApiError extends Error {}
}))
