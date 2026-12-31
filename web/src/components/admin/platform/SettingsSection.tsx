import type { ReactNode } from "react";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h2 className="page-sec-title">{title}</h2>
      </div>
      <div className="set-list">{children}</div>
    </section>
  );
}

export function Row({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <strong>{title}</strong>
        {about && <span>{about}</span>}
      </div>
      {children}
    </div>
  );
}
