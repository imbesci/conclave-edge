import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { BadgeCheck, Bot } from "lucide-react";
import { ScField } from "../shared/ScField";
import { usePromotionRequest } from "./usePromotionRequest";

type PromotionFiguresProps = {
  agentsEnabled: boolean;
  isEnableDiscovery: boolean;
  promotionRequest: ReturnType<typeof usePromotionRequest>;
};
export function PromotionFigures({
  agentsEnabled,
  isEnableDiscovery,
  promotionRequest,
}: PromotionFiguresProps) {
  const { whenToUse, setWhenToUse, desiredDiscoverable, setDesiredDiscoverable, figures, setFigures } =
    promotionRequest;

  return (
    <div className="border border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-2 bg-[var(--card)]">
      <label
        className={cn(
          "flex items-center justify-between gap-2 text-[13px] font-[550]",
          isEnableDiscovery ? "cursor-default" : "cursor-pointer",
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <Bot size={14} className="text-[var(--brand-accent)]" />
          Discoverable by agents once approved
        </span>
        <input
          type="checkbox"
          checked={desiredDiscoverable}
          disabled={isEnableDiscovery}
          onChange={(e) => setDesiredDiscoverable(e.target.checked)}
        />
      </label>
      {!agentsEnabled && desiredDiscoverable && (
        <span className="lbl text-[11.5px]">
          Note: &ldquo;Agent calculator use &amp; discovery&rdquo; is currently disabled by your admin; once
          enabled, agents will discover this calculator automatically.
        </span>
      )}
      <ScField label="When should agents use this calculator?" htmlFor="promo-when">
        <Input
          id="promo-when"
          value={whenToUse}
          onChange={(e) => setWhenToUse(e.target.value)}
          placeholder="e.g. Use whenever calculating adjusted EBITDA or covenant headroom for Credit funds"
          maxLength={400}
        />
      </ScField>
      {desiredDiscoverable && (
        <ScField
          label={
            <span className="inline-flex items-center gap-1.5">
              <BadgeCheck size={13} className="text-[var(--brand-accent)]" /> Required for these figures
            </span>
          }
          htmlFor="promo-required"
          hint={`Optional. Agents must then use this calculator whenever they state one of them, and an answer that doesn't is marked. Write each name the way people do, separated by commas: Net IRR, not just IRR.${isEnableDiscovery ? "" : " If this updates a calculator that is already required, leave it empty to keep its figures."}`}
        >
          <Input
            id="promo-required"
            value={figures}
            onChange={(e) => setFigures(e.target.value)}
            placeholder="e.g. Net IRR, Covenant headroom"
            maxLength={620}
          />
        </ScField>
      )}
    </div>
  );
}
