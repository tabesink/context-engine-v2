"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Database, FileText, LogOut, MessageCircle, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuthStore } from "@/stores/auth-store";
import { openSettingsDialog, useSettingsDialogStore } from "@/stores/settings-dialog-store";

function railButtonClassName(active = false, className?: string) {
  return cn(
    "size-8 rounded-md border border-transparent text-muted-foreground",
    "hover:bg-accent hover:text-accent-foreground",
    "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
    active && "border-border bg-background text-foreground",
    className,
  );
}

function RailTooltip({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" align="center">
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export function AppSideRail() {
  const pathname = usePathname();
  const status = useAuthStore((state) => state.status);
  const logout = useAuthStore((state) => state.logout);
  const settingsOpen = useSettingsDialogStore((state) => state.isOpen);
  const authenticated = status === "authenticated";

  return (
    <TooltipProvider>
      <aside className="flex h-full min-h-0 w-14 shrink-0 flex-col items-center border-r border-border bg-muted/50 py-3">
        <div className="flex size-8 items-center justify-center rounded-md" aria-label="Context Engine">
          <Image
            src="/logo.svg"
            alt=""
            width={28}
            height={28}
            priority
            className="size-7 object-contain"
          />
        </div>

        <div className="my-3 h-px w-7 bg-border" />

        <nav className="flex flex-col items-center gap-1.5" aria-label="Application actions">
          <RailTooltip label="Chat">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className={railButtonClassName(pathname.startsWith("/chat"))}
              aria-current={pathname.startsWith("/chat") ? "page" : undefined}
            >
              <Link href="/chat" aria-label="Chat">
                <MessageCircle className="size-4.5" aria-hidden />
              </Link>
            </Button>
          </RailTooltip>

          <RailTooltip label="Documents">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className={railButtonClassName(pathname.startsWith("/documents"))}
              aria-current={pathname.startsWith("/documents") ? "page" : undefined}
            >
              <Link href="/documents" aria-label="Documents">
                <FileText className="size-4.5" aria-hidden />
              </Link>
            </Button>
          </RailTooltip>

          <RailTooltip label="Knowledge graph">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className={railButtonClassName(pathname.startsWith("/database-visualize"))}
              aria-current={pathname.startsWith("/database-visualize") ? "page" : undefined}
            >
              <Link href="/database-visualize" aria-label="Knowledge graph">
                <Database className="size-4.5" aria-hidden />
              </Link>
            </Button>
          </RailTooltip>

          <RailTooltip label="Settings">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => openSettingsDialog("general")}
              aria-label="Settings"
              aria-current={settingsOpen || pathname.startsWith("/settings") ? "page" : undefined}
              className={railButtonClassName(settingsOpen || pathname.startsWith("/settings"))}
            >
              <Settings className="size-4.5" aria-hidden />
            </Button>
          </RailTooltip>
        </nav>

        {authenticated ? (
          <RailTooltip label="Logout">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void logout()}
              aria-label="Logout"
              className={railButtonClassName(false, "mt-auto")}
            >
              <LogOut className="size-4.5" aria-hidden />
            </Button>
          </RailTooltip>
        ) : null}
      </aside>
    </TooltipProvider>
  );
}
