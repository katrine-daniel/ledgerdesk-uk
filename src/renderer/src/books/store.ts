/**
 * Storage for each company's books. Data is kept in the browser's localStorage (in the desktop app,
 * Electron's own storage), one record per company. Every change is applied to a copy and only
 * replaces the stored books when it completes, so a failed action never leaves half-posted entries.
 */
import { useSyncExternalStore } from 'react'
import { emptyBooks, normaliseBooks } from './defaults'
import type { BooksData } from './types'

export const BOOKS_KEY_PREFIX = 'ledgerdesk-books-v1:'

const cache = new Map<string, BooksData>()
const listeners = new Set<() => void>()

export class BooksError extends Error {}

function key(companyId: string): string {
  return BOOKS_KEY_PREFIX + companyId
}

export function readBooks(companyId: string): BooksData {
  let data = cache.get(companyId)
  if (!data) {
    try {
      const raw = localStorage.getItem(key(companyId))
      data = raw ? normaliseBooks(JSON.parse(raw) as Partial<BooksData>) : emptyBooks()
    } catch {
      data = emptyBooks()
    }
    cache.set(companyId, data)
  }
  return data
}

/** Apply a change to a copy of the books; store it only if the change succeeds. */
export function changeBooks<T>(companyId: string, fn: (draft: BooksData) => T): T {
  const draft = structuredClone(readBooks(companyId))
  const result = fn(draft)
  try {
    localStorage.setItem(key(companyId), JSON.stringify(draft))
  } catch {
    throw new BooksError('The change could not be saved: browser storage is full or blocked.')
  }
  cache.set(companyId, draft)
  for (const l of listeners) l()
  return result
}

/** Remove a company's books (used when the training company is reset). */
export function forgetBooks(companyId: string): void {
  localStorage.removeItem(key(companyId))
  cache.delete(companyId)
  for (const l of listeners) l()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** React hook: the current books of a company, re-rendering whenever they change. */
export function useBooksData(companyId: string | null | undefined): BooksData | null {
  return useSyncExternalStore(subscribe, () => (companyId ? readBooks(companyId) : null))
}

export function nextCounter(d: BooksData, name: string): number {
  d.counters[name] = (d.counters[name] ?? 0) + 1
  return d.counters[name]
}

export function newId(): string {
  return crypto.randomUUID()
}
