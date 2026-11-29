import { useEffect, useMemo, useState } from "react";
import { privacyPolicy } from "../content/privacy-policy";
import { policies } from "@mobile/config/policies";
import "../styles/privacy.css";

const refundPolicy = policies["payments-refunds"];

function setMeta(name: string, content: string | null) {
  const tag =
    document.querySelector(`meta[name="${name}"]`) ??
    document.createElement("meta");
  if (name === "robots") tag.setAttribute("name", "robots");
  tag.setAttribute("content", content ?? "");
  if (!document.head.contains(tag)) document.head.appendChild(tag);
}

export default function PrivacyPolicyPage() {
  const [activeId, setActiveId] = useState<string>(
    privacyPolicy.sections[0]?.id ?? "",
  );

  useEffect(() => {
    document.title = "Privacy Policy · Gabfix Home Solutions";
    setMeta("description", privacyPolicy.metaDescription);
    setMeta("robots", "index, follow");

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      const link = document.createElement("link");
      link.rel = "canonical";
      link.href = `${window.location.origin}/privacy-policy`;
      document.head.appendChild(link);
    } else {
      canonical.setAttribute(
        "href",
        `${window.location.origin}/privacy-policy`,
      );
    }
  }, []);

  useEffect(() => {
    const ids = privacyPolicy.sections.map((section) => section.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el != null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) => a.boundingClientRect.top - b.boundingClientRect.top,
          )[0];
        if (visible?.target && "id" in visible.target)
          setActiveId(visible.target.id as string);
      },
      { rootMargin: "-96px 0px -70% 0px", threshold: [0, 1] },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [privacyPolicy.sections]);

  const toc = useMemo(
    () =>
      [
        ...privacyPolicy.sections.map((section) => ({
          id: section.id,
          label: section.heading,
        })),
        { id: "payment-refund-policy", label: refundPolicy.title },
      ],
    [privacyPolicy.sections, refundPolicy.title],
  );

  const paymentRefundSection = useMemo(
    () =>
      refundPolicy.sections.map((section) => ({
        id: section.id ?? `pr-${section.heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`,
        heading: section.heading,
        body: section.body,
        bullets: section.bullets,
      })),
    [refundPolicy.sections],
  );

  return (
    <>
      <header className="pp-hero">
        <div className="hero-inner">
          <p className="eyebrow">Legal</p>
          <h1>Privacy Policy</h1>
          <p className="updated">Last updated {privacyPolicy.lastUpdated}</p>
        </div>
      </header>

      <main className="pp-body">
        <aside className="pp-toc" aria-label="Table of contents">
          <ol>
            {toc.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  aria-current={activeId === item.id ? "true" : undefined}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ol>
        </aside>

        <article className="pp-article">
          {privacyPolicy.sections.map((section) => (
            <section key={section.id} id={section.id} className="pp-section">
              <h2 className="pp-section-title">{section.heading}</h2>
              {section.blocks.map((block, i) => {
                if (typeof block === "string") {
                  return (
                    <p key={i} className="pp-paragraph">
                      {block}
                    </p>
                  );
                }
                if (
                  "lead" in block &&
                  typeof block === "object" &&
                  block !== null
                ) {
                  const b = block as { lead: string; text: string };
                  return (
                    <p key={i} className="pp-paragraph">
                      <strong>{b.lead}.</strong> {b.text}
                    </p>
                  );
                }
                if ("kind" in block && block.kind === "list") {
                  const list = block as { kind: "list"; items: unknown[] };
                  return (
                    <ul key={i} className="pp-list">
                      {(list.items ?? []).map((item, j) =>
                        typeof item === "string" ? (
                          <li key={j} className="pp-list-item">
                            {item}
                          </li>
                        ) : (
                          <>
                            {(item as { lead?: string; text?: string })
                              .lead && (
                              <strong>
                                {
                                  (item as { lead?: string; text?: string })
                                    .lead
                                }
                                .
                              </strong>
                            )}
                            {(item as { lead?: string; text?: string }).text}
                          </>
                        ),
                      )}
                    </ul>
                  );
                }
                if ("kind" in block && block.kind === "table") {
                  const table = block as {
                    kind: "table";
                    headers: string[];
                    rows: string[][];
                  };
                  return (
                    <div key={i} className="pp-table">
                      <table className="pp-table-el">
                        <thead>
                          <tr>
                            {table.headers.map((h, hi) => (
                              <th key={hi} className="pp-table-th">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {table.rows.map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci} className="pp-table-td">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return null;
              })}
            </section>
          ))}

          <hr className="pp-divider" />

          <section
            id="payment-refund-policy"
            className="pp-section"
            aria-labelledby="payment-refund-title"
          >
            <h2 id="payment-refund-title" className="pp-section-title">
              {refundPolicy.title}
            </h2>
            <p className="pp-subhead-note">
              Included here for convenience from the app&apos;s Payment and refund policy.
            </p>
            {paymentRefundSection.map((section) => (
              <section key={section.id} className="pp-section">
                <h2 className="pp-section-title">{section.heading}</h2>
                {section.body.map((block, i) => {
                  if (typeof block === "string") {
                    return (
                      <p key={i} className="pp-paragraph">
                        {block}
                      </p>
                    );
                  }
                  if (
                    "lead" in block &&
                    typeof block === "object" &&
                    block !== null
                  ) {
                    const b = block as { lead: string; text: string };
                    return (
                      <p key={i} className="pp-paragraph">
                        <strong>{b.lead}.</strong> {b.text}
                      </p>
                    );
                  }
                  return null;
                })}
                {section.bullets && (
                  <ul className="pp-list">
                    {section.bullets.map((item, j) => (
                      <li key={j} className="pp-list-item">{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </section>

          <footer className="pp-footer">
            <div className="pp-footer-inner">
              <p>This privacy policy applies to the Gabfix Home Solutions app.</p>
              <div className="pp-footer-links">
                <a href={`/privacy-policy#delete-your-account`}>Delete your account</a>
                <a href={`#payment-refund-policy`}>Payment and refund policy</a>
              </div>
            </div>
          </footer>
        </article>
      </main>
    </>
  );
}

