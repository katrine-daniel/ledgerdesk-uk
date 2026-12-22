import type { ReactNode } from 'react'

/** Content inside this box is what gets printed (everything else on screen is hidden when printing). */
export function PrintArea({ children }: { children: ReactNode }) {
  return <div className="print-area bg-white">{children}</div>
}
