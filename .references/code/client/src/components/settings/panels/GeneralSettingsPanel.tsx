"use client";

import { ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { SettingsSectionTitle } from "@/components/settings/settings-panel-structure";
import { Button } from "@/components/ui/button";
import { settingsRowGroupClassName } from "@/components/settings/settings-controls";
import { useAuthStore } from "@/stores/auth-store";
import { setSettingsDialogRoute } from "@/stores/settings-dialog-store";

export function GeneralSettingsPanel() {
  const user = useAuthStore((state) => state.user);

  const roleLabel = useMemo(() => {
    if (!user) return "Guest";
    return user.role === "admin" ? "Admin" : "User";
  }, [user]);

  return (
    <div className={settingsRowGroupClassName}>
      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div className="flex gap-3">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-neutral-200 bg-neutral-50">
            <ShieldCheck className="size-4 text-neutral-800" />
          </div>
          <div className="max-w-[34rem]">
            <SettingsSectionTitle
              title="Review your account"
              description={
                user
                  ? `${user.username} is signed in as ${roleLabel.toLowerCase()}. Manage account access and user settings from the Users panel.`
                  : "Sign in to manage account access and user settings."
              }
            />
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSettingsDialogRoute("account")}
          className="rounded-md border-neutral-200 bg-white px-3 shadow-none"
        >
          Open users
        </Button>
      </div>
    </div>
  );
}
