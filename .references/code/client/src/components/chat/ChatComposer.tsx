"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Plus, Upload } from "lucide-react";
import { RetrievalSettingsPopover } from "@/components/chat/RetrievalSettingsPopover";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { selectIsAdmin, useAuthStore } from "@/stores/auth-store";
import type { LightRagDomain } from "@/types/chat";

type ChatComposerProps = {
  disabled?: boolean;
  busy?: boolean;
  placeholder?: string;
  onSubmit: (content: string) => boolean | void | Promise<boolean | void>;
  lightragDomains: LightRagDomain[];
  selectedDomainId: string | null;
  onDomainChange: (domainId: string) => void;
  className?: string;
};

const MAX_HEIGHT_PX = 220;

export function ChatComposer({
  disabled,
  busy,
  placeholder = "Ask LightRAG Domain",
  onSubmit,
  lightragDomains,
  selectedDomainId,
  onDomainChange,
  className,
}: ChatComposerProps) {
  const [value, setValue] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isAdmin = useAuthStore(selectIsAdmin);
  const router = useRouter();

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, []);

  useEffect(() => {
    resize();
  }, [resize, value]);

  const send = useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    const shouldClear = await onSubmit(trimmed);
    if (shouldClear !== false) {
      setValue("");
    }
  }, [disabled, onSubmit, value]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  const openUpload = useCallback(() => {
    if (!isAdmin) return;
    router.push("/documents");
    setRetrievalOpen(false);
    setMenuOpen(false);
  }, [isAdmin, router]);

  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-end gap-2 rounded-lg border border-border bg-muted/70 px-3 py-2 focus-within:bg-background focus-within:ring-1 focus-within:ring-ring">
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              className="shrink-0 border-border bg-background text-muted-foreground shadow-none"
              aria-label="Open chat actions"
            >
              <Plus className="size-4" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            className="max-h-[min(30rem,calc(100vh-2rem))] w-[min(20rem,calc(100vw-2rem))] rounded-lg border-border bg-background p-2 shadow-none"
            align="start"
            side="top"
            sideOffset={10}
          >
            <div className="space-y-2">
              {isAdmin ? (
                <Button
                  type="button"
                  onClick={openUpload}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-foreground"
                >
                  <Upload className="size-4 text-muted-foreground" aria-hidden />
                  <span>Upload</span>
                </Button>
              ) : null}
              {isAdmin ? <div className="h-px bg-border" aria-hidden /> : null}
              <RetrievalSettingsPopover
                lightragDomains={lightragDomains}
                selectedDomainId={selectedDomainId}
                onDomainChange={onDomainChange}
              />
            </div>
          </PopoverContent>
        </Popover>
        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
          className="max-h-48 min-h-8 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-0 py-1 text-sm leading-6 text-foreground shadow-none outline-none placeholder:text-muted-foreground focus-visible:border-transparent focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Message"
        />
        <Button
          type="button"
          onClick={() => void send()}
          disabled={disabled || !value.trim()}
          size="icon-sm"
          className="shrink-0"
          aria-label={busy ? "LightRAG Domain is busy" : "Send message"}
        >
          <ArrowUp className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
