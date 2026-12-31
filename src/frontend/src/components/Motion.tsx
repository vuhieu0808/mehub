import { useEffect, useState, type ReactNode } from "react";

/**
 * Keeps a boolean-controlled element mounted long enough to run its exit animation.
 */
export function useAnimatedPresence(open: boolean, durationMs = 180) {
  const [shouldRender, setShouldRender] = useState(open);

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      return;
    }
    if (!shouldRender) return;
    const timer = window.setTimeout(() => setShouldRender(false), durationMs);
    return () => window.clearTimeout(timer);
  }, [open, durationMs, shouldRender]);

  return {
    shouldRender: open || shouldRender,
    isExiting: !open && shouldRender,
  };
}

/**
 * Retains the last non-null value during the exit animation so popovers/menus
 * positioned via state objects can smoothly drop out before unmounting.
 */
export function usePresenceValue<T>(value: T | null, durationMs = 180) {
  const [retained, setRetained] = useState<T | null>(value);

  useEffect(() => {
    if (value !== null) {
      setRetained(value);
      return;
    }
    if (retained === null) return;
    const timer = window.setTimeout(() => setRetained(null), durationMs);
    return () => window.clearTimeout(timer);
  }, [value, durationMs, retained]);

  return {
    value: value ?? retained,
    isExiting: value === null && retained !== null,
  };
}

interface AnimatedPanelProps {
  open: boolean;
  className?: string;
  durationMs?: number;
  children: ReactNode;
}

export function AnimatedPanel({
  open,
  className = "",
  durationMs = 180,
  children,
}: AnimatedPanelProps) {
  const { shouldRender, isExiting } = useAnimatedPresence(open, durationMs);
  if (!shouldRender) return null;

  return (
    <div
      className={`${isExiting ? "animate-drop-out pointer-events-none" : "animate-rise-in"} ${className}`}
    >
      {children}
    </div>
  );
}
