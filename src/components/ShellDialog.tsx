import type { ReactNode, RefObject } from 'react'
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react'

/**
 * The panel traps focus; clicking the backdrop or pressing Escape returns focus to the
 * opener. Headless UI v2 renders the dialog through a portal and its initialFocus prop takes
 * the same mutable ref shape returned by useRef<HTMLElement | null>(null).
 */
export default function ShellDialog({
  open,
  onClose,
  initialFocus,
  children,
  wide = false,
}: {
  open: boolean
  onClose: () => void
  initialFocus?: RefObject<HTMLElement | null>
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Dialog open={open} onClose={onClose} initialFocus={initialFocus} className="mi-dialog">
      <DialogBackdrop className="mi-scrim" />
      <div className="mi-dialog-layout">
        <DialogPanel className={wide ? 'mi-panel mi-panel-wide' : 'mi-panel'}>{children}</DialogPanel>
      </div>
    </Dialog>
  )
}
