import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], desc: 'Open command palette' },
  { keys: ['/'], desc: 'Search RFIs & jump to screens' },
  { keys: ['?'], desc: 'Show keyboard shortcuts' },
  { keys: ['N'], desc: 'Raise new RFI (Contractor / Admin)' },
  { keys: ['G', 'D'], desc: 'Go to Progress Dashboard' },
  { keys: ['G', 'R'], desc: 'Go to RFI Register' },
  { keys: ['A'], desc: 'Approve RFI (on RFI Detail page)' },
  { keys: ['R'], desc: 'Reject RFI (on RFI Detail page)' },
];

export function ShortcutsModal({ open, onOpenChange }: ShortcutsModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 transition-opacity duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-elevated p-5 shadow-[var(--shadow-overlay)]"
        >
          <div className="flex items-center justify-between pb-3 border-b border-line-subtle">
            <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
              Keyboard Shortcuts
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close shortcuts"
                className="p-1 rounded-sm text-ink-muted hover:text-ink-primary hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="mt-3 divide-y divide-line-subtle">
            {SHORTCUTS.map((s) => (
              <div key={s.desc} className="flex items-center justify-between py-2 text-[13px]">
                <span className="text-ink-secondary">{s.desc}</span>
                <span className="flex items-center gap-1">
                  {s.keys.map((k, idx) => (
                    <span key={k} className="flex items-center gap-1">
                      {idx > 0 && <span className="text-[11px] text-ink-muted">then</span>}
                      <kbd className="px-1.5 py-0.5 text-[11px] font-mono rounded-sm border border-line-strong bg-muted text-ink-primary">
                        {k}
                      </kbd>
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
