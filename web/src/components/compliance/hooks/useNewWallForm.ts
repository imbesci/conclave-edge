import { api } from "@/lib/api";
import { useState } from "react";
import { toast } from "sonner";

export function useNewWallForm(load: () => Promise<void>) {
  const [wallA, setWallA] = useState("");
  const [wallB, setWallB] = useState("");
  const [wallDesc, setWallDesc] = useState("");
  const [savingWall, setSavingWall] = useState(false);
  const addWall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallA.trim() || !wallB.trim() || savingWall) return;
    setSavingWall(true);
    try {
      await api.addBarrierConflict({
        barrier_a: wallA.trim(),
        barrier_b: wallB.trim(),
        description: wallDesc.trim(),
      });
      setWallA("");
      setWallB("");
      setWallDesc("");
      toast.success("Ethical wall conflict saved");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not save ethical wall");
    } finally {
      setSavingWall(false);
    }
  };
  return { wallA, setWallA, wallB, setWallB, wallDesc, setWallDesc, savingWall, addWall };
}
