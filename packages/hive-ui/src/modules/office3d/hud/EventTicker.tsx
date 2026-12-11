import { useTranslation } from "react-i18next";
import type { TickerEvent } from "./useEventFeed";

export function EventTicker({ events }: { events: TickerEvent[] }) {
  const { t } = useTranslation("office");
  return (
    <div className="office3d-ticker">
      <div className="office3d-ticker-title">{t("ticker.title")}</div>
      <div className="office3d-ticker-list" role="log" aria-live="polite" aria-relevant="additions">
        {events.length === 0 && <div className="office3d-ticker-empty">{t("ticker.empty")}</div>}
        {events.slice(0, 6).map((e) => (
          <div key={e.id} className={`office3d-ticker-item office3d-ticker-item--${e.kind}`}>
            <span className="office3d-ticker-dot" style={{ background: e.color }} />
            <span className="office3d-ticker-text">{e.text}</span>
            <span className="office3d-ticker-time">{e.time}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
