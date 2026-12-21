"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Trash2 } from "lucide-react";
import { FEEDBACK_EVENT, type FeedbackKind } from "@/lib/feedback";

/** Aviso flotante tipo iPhone ("Gasto registrado ✓") que se va solo a los 2 segundos. */
export default function FeedbackToast() {
  const [toast, setToast] = useState<{ id: number; message: string; kind: FeedbackKind } | null>(null);

  useEffect(() => {
    let timer = 0;
    const onFeedback = (e: Event) => {
      const { message, kind } = (e as CustomEvent<{ message: string; kind: FeedbackKind }>).detail;
      setToast({ id: Date.now(), message, kind });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), 2000);
    };
    window.addEventListener(FEEDBACK_EVENT, onFeedback);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(FEEDBACK_EVENT, onFeedback);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" className="fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[70] flex justify-center pointer-events-none print:hidden">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="glass-dock flex items-center gap-2 h-11 pl-2 pr-4 rounded-full"
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center text-white ${
                toast.kind === "delete" ? "bg-zinc-500" : "bg-[#34c759]"
              }`}
            >
              {toast.kind === "delete" ? <Trash2 className="w-3.5 h-3.5" /> : <Check className="w-4 h-4" strokeWidth={3} />}
            </span>
            <span className="text-[15px] font-semibold text-zinc-950">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
