import { CHANNEL_LABELS } from "@/lib/notifications/notifications-api";
import {
  type NotificationSettings,
  type NotificationChannelOffer,
  type OutsideChannel,
} from "@/lib/notifications/notification-types";
import { type Draft, CARD_CLS, CARD_HEAD_CLS } from "./notification-settings-types";

type DeliveryMatrixCardProps = {
  draft: Draft;
  settings: NotificationSettings;
  availableChannels: NotificationChannelOffer[];
  toggleMatrix: (catId: string, ch: OutsideChannel) => void;
};
export function DeliveryMatrixCard({
  draft,
  settings,
  availableChannels,
  toggleMatrix,
}: DeliveryMatrixCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Where notifications go</h2>
          <p className="lbl mt-[3px] mb-0">
            Everything always appears here in Conclave. Choose what should also reach you outside the app.
          </p>
        </div>
      </div>

      {availableChannels.length === 0 ? (
        <div className="lbl">
          No outside delivery channels are set up for this workspace yet. Notifications stay inside Conclave.
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-[13px] [&_th]:border-b [&_th]:border-[var(--line)] [&_th]:px-2.5 [&_th]:py-[9px] [&_th]:text-left [&_th]:text-[12px] [&_th]:font-semibold [&_th]:text-[var(--muted-text)] [&_td]:border-b [&_td]:border-[var(--line)] [&_td]:px-2.5 [&_td]:py-[9px] [&_td]:text-left [&_tr:last-child_td]:border-b-0 [&_th:not(:first-child)]:w-[110px] [&_th:not(:first-child)]:text-center [&_td:not(:first-child)]:w-[110px] [&_td:not(:first-child)]:text-center max-[540px]:[&_th]:px-1.5 max-[540px]:[&_th]:py-2 max-[540px]:[&_td]:px-1.5 max-[540px]:[&_td]:py-2 max-[540px]:[&_th:not(:first-child)]:w-[52px] max-[540px]:[&_th:not(:first-child)]:px-1 max-[540px]:[&_th:not(:first-child)]:text-[11px] max-[540px]:[&_td:not(:first-child)]:w-[52px] max-[540px]:[&_td:not(:first-child)]:px-1 max-[540px]:[&_td:not(:first-child)]:text-[11px]">
            <thead>
              <tr>
                <th>Notification type</th>
                {availableChannels.map((ch) => (
                  <th key={ch.id}>
                    <div>{CHANNEL_LABELS[ch.id]}</div>
                    {!ch.reachable && <div className="lbl text-[11px] font-normal">Not linked</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {settings.categories.map((cat) => (
                <tr key={cat.id}>
                  <td>{cat.name}</td>
                  {availableChannels.map((ch) => (
                    <td key={ch.id}>
                      <input
                        type="checkbox"
                        aria-label={`${cat.name} via ${CHANNEL_LABELS[ch.id]}`}
                        checked={Boolean(draft.channels[cat.id]?.[ch.id])}
                        onChange={() => toggleMatrix(cat.id, ch.id)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
