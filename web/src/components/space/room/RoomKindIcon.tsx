import { Hash, Lock, User } from "lucide-react";
import type { Space } from "@/lib/api";

export function RoomKindIcon({ kind }: { kind: Space["kind"] | undefined }) {
  const Icon = kind === "personal" ? User : kind === "division" ? Hash : Lock;
  return <Icon size={15} className="text-muted-foreground" />;
}
