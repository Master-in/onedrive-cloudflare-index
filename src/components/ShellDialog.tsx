import type { ReactNode, RefObject } from 'react'
import { Dialog } from '@headlessui/react'

/** The panel traps focus; clicking the scrim or pressing Escape returns focus to the opener. */
export default function ShellDialog({ open, onClose, initialFocus, children, wide = false }: {
  open: boolean
  onClose: () => void
  initialFocus?: RefObject<HTMLElement>
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Dialog open={open} onClose={onClose} initialFocus={initialFocus} className="mi-dialog">
      <div className="mi-scrim" aria-hidden="true" />
      <div className="mi-dialog-layout">
        <Dialog.Panel className={wide ? 'mi-panel mi-panel-wide' : 'mi-panel'}>{children}</Dialog.Panel>
      </div>
    </Dialog>
  )
}
