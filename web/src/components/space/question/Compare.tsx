import { Other } from "./Other";
import { isRecommended } from "./question-helpers";
import { Recommended } from "./RecommendedTag";
import type { ControlProps } from "./question-types";

export function Compare({ spec, form, onChange, name }: ControlProps) {
  const points = spec.points ?? [];
  const options = spec.options ?? [];
  return (
    <div className="q-options">
      <div
        className="q-compare"
        style={{ "--q-options": options.length, "--q-rows": points.length + 1 } as React.CSSProperties}
      >
        {options.map((o) => {
          const id = `${name}-${o.id}`;
          return (
            <label key={o.id} className="q-option">
              <span className="q-compare-head">
                <input
                  type="radio"
                  name={name}
                  checked={form.option === o.id}
                  aria-labelledby={id}
                  aria-describedby={`${id}-points`}
                  onChange={() => onChange({ option: o.id, otherOn: false })}
                />
                <span className="q-option-text">
                  <span className="q-option-name">
                    <span id={id}>{o.label}</span> {isRecommended(spec, o.id) && <Recommended />}
                  </span>
                  {o.description && <span className="q-note">{o.description}</span>}
                </span>
              </span>
              <span id={`${id}-points`} style={{ display: "contents" }}>
                {points.map((point, i) => (
                  <span key={point} className="q-point">
                    <span className="q-note">{point} </span>
                    <span>{o.values?.[i]} </span>
                  </span>
                ))}
              </span>
            </label>
          );
        })}
      </div>
      <Other type="radio" name={name} form={form} onChange={onChange} />
    </div>
  );
}
