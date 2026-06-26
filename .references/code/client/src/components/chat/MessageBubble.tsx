"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MessageSquareText, Target, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/types/chat";

type MessageBubbleProps = {
  message: ChatMessage;
  isSelected?: boolean;
  onSelect?: () => void;
};

export function MessageBubble({ message, isSelected, onSelect }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const selectableAssistant = !isUser && typeof onSelect === "function";

  return (
    <article className={cn("w-full", isUser && "flex justify-end")}>
      <div
        role={selectableAssistant ? "button" : undefined}
        tabIndex={selectableAssistant ? 0 : undefined}
        onClick={onSelect}
        onKeyDown={
          selectableAssistant
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect?.();
                }
              }
            : undefined
        }
        className={cn(
          "text-sm leading-6",
          isUser
            ? "w-fit max-w-[82%] whitespace-pre-wrap break-words rounded-lg border border-border bg-muted px-4 py-3 text-sm leading-6 text-foreground"
            : "mx-auto flex w-full max-w-3xl flex-col gap-3 rounded-lg border border-transparent px-3 py-2 text-foreground",
          selectableAssistant &&
            "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          isSelected && !isUser && "border-border bg-muted/50",
          message.error && "text-destructive",
        )}
      >
        {isUser ? (
          message.content
        ) : (
          <div className="prose prose-neutral prose-sm max-w-none dark:prose-invert prose-p:my-3 prose-li:my-1 prose-pre:rounded-lg prose-pre:border prose-pre:border-border prose-pre:bg-muted prose-code:text-foreground">
            {message.content ? (
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
            ) : (
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <span className="size-1.5 rounded-full bg-blue-500" aria-hidden />
                Thinking...
              </span>
            )}
          </div>
        )}
        {message.error ? <p className="mt-2 text-xs">{message.error}</p> : null}
        {!isUser && message.content ? <ResponseActions /> : null}
      </div>
    </article>
  );
}

function ResponseActions() {
  return (
    <div className="mt-2 flex items-center justify-between text-xs leading-5 text-muted-foreground">
      <div className="flex items-center gap-1">
        <ActionButton label="Mark response helpful">
          <ThumbsUp className="size-3.5" aria-hidden />
        </ActionButton>
        <ActionButton label="Leave feedback">
          <MessageSquareText className="size-3.5" aria-hidden />
        </ActionButton>
      </div>
      <ActionButton label="Jump to retrieved context">
        <Target className="size-3.5" aria-hidden />
      </ActionButton>
    </div>
  );
}

function ActionButton({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground hover:text-foreground"
      aria-label={label}
    >
      {children}
    </Button>
  );
}
