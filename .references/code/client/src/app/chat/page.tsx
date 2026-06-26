import { AppPageFrame } from "@/components/layout/AppPageFrame";
import { ChatRoute } from "@/features/chat/ChatRoute";

export const dynamic = "force-dynamic";

export default function ChatPage() {
  return (
    <AppPageFrame>
      <ChatRoute />
    </AppPageFrame>
  );
}
