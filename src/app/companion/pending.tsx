"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { LoaderCircle, Send } from "lucide-react";

import { SubmitButton } from "@/components/ui/submit-button";

/**
 * Rendered inside the Companion send form. While the reply is being
 * generated (several seconds), shows the message that was just sent and a
 * "thinking" bubble, so it's clear the tap went through.
 */
export function PendingExchange({ thinkingLabel }: { thinkingLabel: string }) {
  const { pending, data } = useFormStatus();
  if (!pending) return null;

  const sent = String(data?.get("message") ?? "").trim();

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {sent && (
        <div className="ms-auto max-w-[85%] whitespace-pre-wrap rounded-xl bg-primary px-3 py-2 text-sm text-primary-foreground opacity-70">
          {sent}
        </div>
      )}
      <div className="me-auto flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
        {thinkingLabel}
      </div>
    </div>
  );
}

export function SendButton({ label }: { label: string }) {
  return (
    <SubmitButton size="icon" className="rounded-full" aria-label={label}>
      <SendIcon />
    </SubmitButton>
  );
}

// SubmitButton already shows a spinner while pending; hide the send arrow then.
function SendIcon() {
  const { pending } = useFormStatus();
  return pending ? null : <Send className="size-4" />;
}

/** A quick-prompt chip that locks and shows a spinner once tapped. */
export function QuickPromptButton({
  children,
  thinkingLabel,
}: {
  children: ReactNode;
  thinkingLabel: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className="flex w-full items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-start text-sm hover:bg-muted disabled:opacity-60"
    >
      {children}
      {pending && (
        <span className="ms-auto flex items-center gap-1 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
          {thinkingLabel}
        </span>
      )}
    </button>
  );
}
