import { Button } from "@/components/ui/Button";
import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { useState, useRef, useLayoutEffect } from "react";
import type { ControlProps } from "./question-types";

export function Rank({ spec, form, onChange, inside }: ControlProps) {
  const options = spec.options ?? [];
  const order = form.order ?? options.map((o) => o.id);
  const [said, setSaid] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const movedRef = useRef<{ id: string; way: "up" | "down" } | null>(null);

  useLayoutEffect(() => {
    const moved = movedRef.current;
    movedRef.current = null;
    if (!moved) return;
    const buttons = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-item]") ?? []),
    ].filter((b) => b.dataset.item === moved.id && !b.disabled);
    (buttons.find((b) => b.dataset.way === moved.way) ?? buttons[0])?.focus();
  }, [form.order]);

  const move = (at: number, way: "up" | "down") => {
    const to = at + (way === "up" ? -1 : 1);
    const next = [...order];
    [next[at], next[to]] = [next[to]!, next[at]!];
    movedRef.current = { id: order[at]!, way };
    setSaid(`${options.find((o) => o.id === order[at])?.label} is now ${to + 1} of ${order.length}.`);
    onChange({ order: next });
  };

  return (
    <>
      <ol className="q-rank" ref={listRef}>
        {order.map((id, i) => {
          const o = options.find((x) => x.id === id);
          return (
            <li key={id}>
              <span className="q-rank-place">{i + 1}</span>
              <span className="q-option-text">
                <span className="q-option-name">{o?.label}</span>
                {o?.description && <span className="q-note">{o.description}</span>}
              </span>
              {(["up", "down"] as const).map((way) => (
                <Button
                  key={way}
                  size="icon"
                  variant="ghost"
                  data-item={id}
                  data-way={way}
                  aria-label={`Move ${o?.label} ${way}`}
                  disabled={way === "up" ? i === 0 : i === order.length - 1}
                  onClick={() => move(i, way)}
                >
                  {way === "up" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                </Button>
              ))}
            </li>
          );
        })}
      </ol>
      <span className="sr-only" role="status">
        {said}
      </span>
      {inside && !form.order && (
        <div className="q-buttons">
          <Button size="sm" onClick={() => onChange({ order })}>
            <Check size={13} /> Keep this order
          </Button>
        </div>
      )}
    </>
  );
}
