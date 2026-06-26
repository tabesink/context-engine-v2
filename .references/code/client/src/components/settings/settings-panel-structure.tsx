"use client";

import * as React from "react";
import {
  settingsPanelSectionDescriptionClassName,
  settingsPanelSectionHeadingClassName,
  settingsSectionDescriptionClassName,
  settingsSectionTitleClassName,
} from "@/components/settings/settings-controls";

export function SettingsRouteHeader({
  title,
  description,
}: {
  title: string;
  description?: React.ReactNode;
}) {
  return (
    <div className="border-b border-neutral-100 px-5 py-4">
      <h2 className={settingsPanelSectionHeadingClassName}>{title}</h2>
      {description ? <p className={settingsPanelSectionDescriptionClassName}>{description}</p> : null}
    </div>
  );
}

export function SettingsSectionTitle({
  title,
  description,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <div>
      <p className={settingsSectionTitleClassName}>{title}</p>
      {description ? <p className={settingsSectionDescriptionClassName}>{description}</p> : null}
    </div>
  );
}
