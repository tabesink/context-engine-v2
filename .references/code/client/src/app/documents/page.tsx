import { AppPageFrame } from "@/components/layout/AppPageFrame";
import { DocumentRoute } from "@/features/documents/DocumentRoute";

export const dynamic = "force-dynamic";

export default function DocumentsPage() {
  return (
    <AppPageFrame>
      <DocumentRoute />
    </AppPageFrame>
  );
}
