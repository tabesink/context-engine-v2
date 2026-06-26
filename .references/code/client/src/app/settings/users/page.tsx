"use client";

import { AppPageFrame } from "@/components/layout/AppPageFrame";
import { AccountSettingsPanel } from "@/components/settings/panels/AccountSettingsPanel";

export default function SettingsUsersPage() {
  return (
    <AppPageFrame
      contentClassName="overflow-y-auto"
      title="Account settings"
      description="Manage local user accounts and roles with the same controls used in the settings dialog."
    >
      <section className="mx-auto w-full max-w-5xl px-5 py-6 pb-24 sm:px-6 md:px-8">
        <AccountSettingsPanel />
      </section>
    </AppPageFrame>
  );
}
