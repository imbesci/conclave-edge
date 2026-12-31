import { type Node, FLEXIBLE } from "@/lib/calculators/engine/parse";

export function varies(n: Node, isSeries: (name: string) => boolean): boolean {
  switch (n.k) {
    case "period":
      return true;
    case "name":
      return isSeries(n.v);
    case "neg":
      return varies(n.a, isSeries);
    case "op":
      return varies(n.a, isSeries) || varies(n.b, isSeries);
    case "call": {
      const { fn, args } = n;
      if (fn === "prev") return true;
      if (FLEXIBLE.has(fn) && args.length === 1) return false;
      if (fn === "at" || fn === "lookup") return varies(args[1]!, isSeries);
      if (fn === "npv") return varies(args[0]!, isSeries);
      if (fn === "irr" || fn === "xirr" || fn === "first" || fn === "last") return false;
      return args.some((a) => varies(a, isSeries));
    }
    default:
      return false;
  }
}

export function reads(n: Node, into: Set<string>): Set<string> {
  if (n.k === "name") into.add(n.v);
  else if (n.k === "neg") reads(n.a, into);
  else if (n.k === "op") {
    reads(n.a, into);
    reads(n.b, into);
  } else if (n.k === "call") for (const a of n.args) reads(a, into);
  return into;
}
