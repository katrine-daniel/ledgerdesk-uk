/** LedgerDesk UK mark: an open ledger with a balancing bar. Original artwork. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="5" fill="#6b52d6" />
      <path d="M8 8h3v13h9v3H8z" fill="#fff" />
      <rect x="14" y="8" width="10" height="2.5" fill="#d9d1ff" />
      <rect x="14" y="13" width="10" height="2.5" fill="#d9d1ff" />
      <rect x="14" y="18" width="6" height="2.5" fill="#d9d1ff" />
    </svg>
  )
}
