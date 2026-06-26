"use client";

import { useSettingsStore } from "@/stores/graph-settings";

export default function SettingsDisplay() {
  const maxDepth = useSettingsStore.use.graphQueryMaxDepth();
  const maxNodes = useSettingsStore.use.graphMaxNodes();

  return (
    <div className="absolute bottom-4 left-[calc(1rem+2.5rem)] flex items-center gap-2 rounded-md border border-neutral-200 bg-white/85 px-2 py-1 font-mono text-[11px] text-neutral-500 backdrop-blur">
      <div>depth {maxDepth}</div>
      <div>max {maxNodes}</div>
    </div>
  );
}
