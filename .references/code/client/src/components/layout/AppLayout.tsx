"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { useAuthStore } from "@/stores/auth-store";

export function AppLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const isLogin = pathname === "/login";

  useEffect(() => {
    if (!isLogin && status === "unauthenticated") {
      router.replace("/login");
    }
    if (isLogin && status === "authenticated") {
      router.replace("/chat");
    }
  }, [isLogin, router, status]);

  if (isLogin) {
    return <>{children}</>;
  }

  if (status === "idle" || status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 text-sm text-muted-foreground">
        <div className="flex w-full max-w-48 flex-col items-center gap-3">
          <Progress value={40} aria-label="Loading session" className="h-1 w-full" />
          <p>Loading session...</p>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    return null;
  }

  return (
    <div className="flex min-h-screen min-w-0 flex-col bg-background text-foreground">
      {children}
    </div>
  );
}
