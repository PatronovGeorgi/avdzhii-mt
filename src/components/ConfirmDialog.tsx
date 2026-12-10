import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <div className="flex flex-col gap-6">
        <div className="flex items-start gap-3 rounded-2xl bg-red-50 border border-red-100 p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
          <p className="text-sm leading-relaxed text-red-900">{message}</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            className="flex-1 rounded-2xl bg-stone-100 py-3.5 font-semibold text-stone-700 active:scale-[0.98] transition"
          >
            Отказ
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 rounded-2xl bg-red-600 py-3.5 font-semibold text-white active:scale-[0.98] transition"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
