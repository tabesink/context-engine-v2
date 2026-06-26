/**
 * Shared settings shell and control tokens.
 *
 * Keep these classes token-first. The dialog is the only settings surface that
 * is permitted a soft elevation shadow; internal rows/panels remain flat.
 */

export const settingsInputClassName =
  "h-9 rounded-md border-neutral-200 bg-white shadow-none";

export const settingsSelectTriggerClassName =
  "h-9 rounded-md border-neutral-200 bg-white shadow-none";

export const settingsButtonClassName = "rounded-md shadow-none";

export const settingsCompactButtonClassName =
  "h-8 rounded-md px-3 text-xs shadow-none";

export const settingsCompactSelectClassName =
  "h-8 rounded-md border border-neutral-200 bg-white px-3 text-xs shadow-none";

/** Dim the app in light mode; do not use bg-background here. */
export const settingsDialogOverlayClassName =
  "fixed inset-0 z-50 bg-black/25 backdrop-blur-[1px] " +
  "data-[state=open]:animate-in data-[state=closed]:animate-out " +
  "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0";

/**
 * Desktop shell: enough width for settings navigation plus provider list/detail.
 * This is the only elevated settings surface.
 */
export const settingsDialogShellClassName =
  "fixed left-1/2 top-1/2 z-50 " +
  "h-[min(800px,calc(100dvh-32px))] w-[min(1180px,calc(100vw-24px))] " +
  "-translate-x-1/2 -translate-y-1/2 overflow-hidden " +
  "rounded-xl border border-neutral-200 bg-white p-0 " +
  "shadow-2xl shadow-black/10 outline-none " +
  "data-[state=open]:animate-in data-[state=closed]:animate-out " +
  "data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0";

export const settingsSidebarClassName =
  "flex min-h-0 flex-col border-r border-neutral-100 bg-neutral-50/40 px-3 py-4";

export const settingsNavButtonClassName =
  "flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[13px] leading-none font-normal transition-colors";

export const settingsPanelContentClassName = "w-full space-y-4";

export const settingsPanelSectionHeadingClassName =
  "text-[15px] font-medium leading-5 text-neutral-950";

export const settingsPanelSectionDescriptionClassName =
  "mt-0.5 text-[11px] leading-4 text-neutral-600";

export const settingsSectionTitleClassName =
  "text-[13px] font-medium leading-5 text-neutral-900";

export const settingsSectionDescriptionClassName =
  "mt-0.5 text-[11px] leading-4 text-neutral-600";

export const settingsRowGroupClassName =
  "overflow-hidden rounded-lg border border-neutral-200 bg-white";

export const settingsProviderLayoutClassName =
  "grid min-h-[420px] grid-cols-1 border-b border-neutral-100 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]";

export const settingsProviderListClassName =
  "flex min-h-0 flex-col border-b border-neutral-100 bg-neutral-50/40 lg:border-b-0 lg:border-r";

export const settingsProviderDetailClassName = "min-h-0 bg-white px-5 py-5";
