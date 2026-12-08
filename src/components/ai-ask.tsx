'use client';
/*
 * « Demander à l'assistant » button. It only raises an event; the drawer mounted in the app
 * shell owns the conversation, so every screen gets the same behaviour, the same audit trail
 * and the same provider badge without duplicating state.
 */
import { useEffect, useState } from 'react';
import { Button } from './ui';

import { useLang } from "@/components/lang";
export type AiAskProps = {
  kind: 'general' | 'chemical' | 'inventory' | 'location' | 'alerts' | 'dashboard' | 'compliance' | 'sds';
  id?: number | null;
  label?: string;
  question?: string;
  children?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  className?: string;
};

export function AiAsk({ kind, id, label, question, children, size = 'sm', variant = 'secondary', className }: AiAskProps) {
  const { tr } = useLang();
  // HSEE_AI_PROVIDER=off must remove the entry points, not leave buttons that open nothing.
  const [off, setOff] = useState(false);
  useEffect(() => {
    const read = (v: any) => setOff(!!v && v.enabled === false);
    const h = (e: Event) => read((e as CustomEvent).detail);
    read((window as any).__hseeAi);
    window.addEventListener('hsee-ai-state', h);
    return () => window.removeEventListener('hsee-ai-state', h);
  }, []);
  if (off) return null;
  return (
    <Button
      size={size as any}
      variant={variant as any}
      icon="sparkle"
      className={className}
      title={tr("Ouvre l'assistant HSEE avec le contexte de cet écran")}
      onClick={() => {
        window.dispatchEvent(new CustomEvent('hsee-ai-ask', { detail: { kind, id: id ?? null, label: label ?? '', question: question ?? '' } }));
      }}
    >
      {children ?? 'Assistance IA'}
    </Button>
  );
}
