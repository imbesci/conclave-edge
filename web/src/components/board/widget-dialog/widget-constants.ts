import type { Block } from "@/lib/widgets/widget-types";
import { ChartColumn, ChartLine, ChartPie, Hash, Table2, type LucideIcon } from "lucide-react";

export const BLOCKS: { id: Block; label: string; icon: LucideIcon }[] = [
  { id: "number", label: "Number", icon: Hash },
  { id: "table", label: "Table", icon: Table2 },
  { id: "bar", label: "Bars", icon: ChartColumn },
  { id: "line", label: "Line", icon: ChartLine },
  { id: "donut", label: "Donut", icon: ChartPie },
];
