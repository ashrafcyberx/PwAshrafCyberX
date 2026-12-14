'use client';

// Key system disabled — render children directly without any gate or key UI.
export function AccessStatusChip() {
  return null;
}

export function AccessBanner() {
  return null;
}

export default function AccessGate({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
