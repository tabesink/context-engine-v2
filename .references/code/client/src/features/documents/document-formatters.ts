const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(value?: number | null): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return "—";
  }

  if (value === 0) return "0 B";

  const unitIndex = Math.min(Math.floor(Math.log(value) / Math.log(1024)), BYTE_UNITS.length - 1);
  const scaled = value / 1024 ** unitIndex;
  const precision = scaled >= 10 || unitIndex === 0 ? 0 : 1;
  return `${scaled.toFixed(precision)} ${BYTE_UNITS[unitIndex]}`;
}

export function formatModifiedDate(value?: string | null, locale?: string): string {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatModifiedDateTime(value?: string | null, locale?: string): string {
  if (!value) return "Unknown modification time";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown modification time";

  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
