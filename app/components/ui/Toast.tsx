'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type ToastState = { text: string; error: boolean } | null;

/** Small status message (bottom-right). Errors stay a little longer. */
export function useToast() {
  const [toast, setToast] = useState<ToastState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((text: string, error = false) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ text, error });
    timer.current = setTimeout(() => setToast(null), error ? 7000 : 4000);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return { toast, show };
}

export function Toast({ toast }: { toast: ToastState }) {
  if (!toast) return null;
  return <div className={`toast${toast.error ? ' is-error' : ''}`} role={toast.error ? 'alert' : 'status'}>{toast.text}</div>;
}
