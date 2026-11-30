import { useEffect, useMemo, useRef, useState } from "react";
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

const renderPolicyBlock = (block: unknown, key: number): React.ReactNode => {
  if (typeof block === "string") {
    return (
      <p key={key} className="pp-paragraph">
        {block}
      </p>
    );
  }
  if (block && typeof block === "object") {
    const typed = block as {
      lead?: string;
      text?: string;
      kind?: string;
      items?: unknown[];
      headers?: string[];
      rows?: string[][];
    };
    
    if (typed.kind === "list" && Array.isArray(typed.items)) {
      return (
        <ul key={key} className="pp-list">
          {typed.items.map((item, ii) => (
            <li key={ii} className="pp-list-item">
              {typeof item === "string" ? (
                item
              ) : (
                <>
                  <strong>{(item as { lead?: string }).lead}</strong>{" "}
                  {(item as { text?: string }).text}
                </>
              )}
            </li>
          ))}
        </ul>
      );
    }
    if (typeof typed.lead === "string" && typeof typed.text === "string") {
      return (
        <p key={key} className="pp-paragraph">
          <strong>{typed.lead}</strong> {typed.text}
        </p>
      );
    }
    if (typeof typed.text === "string") {
      return (
        <p key={key} className="pp-paragraph">
          {typed.text}
        </p>
      );
    }
    if (typed.kind === "table" && Array.isArray(typed.headers) && Array.isArray(typed.rows)) {
      return (
        <div key={key} className="pp-table-wrap">
          <table className="pp-table">
            <thead>
              <tr>
                {typed.headers.map((h, hi) => (
                  <th key={hi} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {typed.rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>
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
  }
  return null;
};

export default function PrivacyPolicyPage() {
            const [activeId, setActiveId] = useState<string>(
    privacyPolicy.sections[0]?.id ?? "",
  );
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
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
  const [visibleOnMobile, setVisibleOnMobile] = useState(false);
  const [openAtHash, setOpenAtHash] = useState<string | null>(null);
  const mobileDetailsRef = useRef<HTMLDetailsElement | null>(null);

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
    const ids = [
      ...privacyPolicy.sections.map((section) => section.id),
      "payment-refund-policy",
    ];
    const elements = ids
      .map((id) => sectionRefs.current[id] ?? document.getElementById(id))
      .filter((el): el is HTMLElement => el != null);

    if (elements.length === 0) return;

    // A section is current once its top edge reaches the line just below the
    // header, which is also where scroll-margin-top parks a clicked section.
    const activationLine = 88;
    let frame = 0;

    const update = () => {
      frame = 0;
      let current = elements[0].id;
      for (const el of elements) {
        if (el.getBoundingClientRect().top <= activationLine) {
          current = el.id;
        }
      }
      setActiveId(current);
    };

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [privacyPolicy.sections]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1023px)");
    const mobile = () => {
      const mobileView = mediaQuery.matches;
      setVisibleOnMobile(mobileView);
      if (mobileView && window.location.hash && window.location.hash.startsWith("#")) {
        const id = window.location.hash.slice(1);
        if (privacyPolicy.sections.some((s) => s.id === id) || id === "payment-refund-policy") {
          setOpenAtHash(id);
        }
      } else {
        setOpenAtHash(null);
      }
    };
    mobile();
    mediaQuery.addEventListener("change", mobile);
    return () => mediaQuery.removeEventListener("change", mobile);
  }, []);

  useEffect(() => {
    if (!visibleOnMobile || !mobileDetailsRef.current) return;
    if (openAtHash && mobileDetailsRef.current.open !== true) {
      mobileDetailsRef.current.open = true;
    }
  }, [openAtHash, visibleOnMobile]);


  return (
    <div className="pp-page">
      <a href="#main-content" className="pp-skip">
        Skip to policy
      </a>

      <header className="pp-header">
        <div className="pp-header-inner">
                      <div className="pp-brand">
            <img
              src="/gabfix-logo.png"
              alt=""
              className="pp-logo"
              width={32}
              height={32}
            />
            <span className="pp-brand-name">Gabfix Home Solutions</span>
          </div>

          <a href="#contact" className="pp-contact-link">
            Contact us
          </a>
        </div>
      </header>

      <header className="pp-hero">
                <div className="pp-hero-inner">
          <p className="eyebrow">Legal</p>
          <h1>Privacy Policy</h1>
          <p className="pp-hero-location">Gabfix Home Solutions · Uganda</p>
          <p className="updated">Last updated {privacyPolicy.lastUpdated}</p>
        </div>
      </header>

      <main id="main-content" className="pp-body">
        <div className="pp-layout">
          <nav className="pp-toc" aria-label="On this page">
            <p className="pp-toc-title">On this page</p>
            <ul className="pp-toc-list">
              {toc.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className={activeId === item.id ? "is-active" : undefined}
                    aria-current={activeId === item.id ? "true" : undefined}
                  >
                    <span>{item.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="pp-main">
            {visibleOnMobile && (
              <details className="pp-toc-mobile" ref={mobileDetailsRef}>
                <summary>On this page</summary>
                <ul className="pp-toc-list">
                  {toc.map((item) => (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        className={activeId === item.id ? "is-active" : undefined}
                        aria-current={activeId === item.id ? "true" : undefined}
                      >
                        <span>{item.label}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <article className="pp-article">
            <div className="pp-short">
              <h2>The short version</h2>
              <ul>
                {privacyPolicy.shortVersion.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>

            {privacyPolicy.sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="pp-section"
                aria-labelledby={`${section.id}-title`}
              >
                <h2 id={`${section.id}-title`} className="pp-section-title">
                  {section.number}. {section.heading}
                </h2>
                {section.blocks.map((block, i) => renderPolicyBlock(block, i))}
                {section.id === "contact" && (
                  <>
                    <div className="pp-contact-card">
                      <div
                        className="pp-contact-group"
                        role="group"
                        aria-label="Contact options"
                      >
                        <a
                          href={privacyPolicy.contact.phoneHref ?? "#"}
                          className="pp-contact-row-inner"
                          aria-label={`Call ${privacyPolicy.contact.phone}`}
                        >
                          <span className="pp-contact-label">Call</span>
                          <span className="pp-contact-value">
                            {privacyPolicy.contact.phone ?? ""}
                          </span>
                        </a>
                        <a
                          href={privacyPolicy.contact.whatsappHref ?? "#"}
                          className="pp-contact-row-inner"
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`WhatsApp ${privacyPolicy.contact.whatsapp}`}
                        >
                          <span className="pp-contact-label">WhatsApp</span>
                          <span className="pp-contact-value">
                            {privacyPolicy.contact.whatsapp ?? ""}
                          </span>
                        </a>
                        <a
                          href={`mailto:${privacyPolicy.contact.email ?? ""}`}
                          className="pp-contact-row-inner"
                          aria-label={`Email ${privacyPolicy.contact.email}`}
                        >
                          <span className="pp-contact-label">Email</span>
                          <span className="pp-contact-value">
                            {privacyPolicy.contact.email ?? ""}
                          </span>
                        </a>
                      </div>
                      <div className="pp-contact-meta">
                        <p className="pp-contact-hours">
                          {privacyPolicy.contact.hours ?? ""}
                        </p>
                      </div>
                    </div>
                    <div className="pp-callout" aria-label="Important information">
                      <p>This privacy policy applies to the Gabfix Home Solutions app.</p>
                    </div>
                  </>
                )}
              </section>
            ))}

            <hr className="pp-divider" />

            <div className="pp-doc-card" id="payment-refund-policy">
              <p className="pp-subhead-note">
                Included here for convenience from the app&apos;s Payment and refund policy.
              </p>
              {paymentRefundSection.map((section, si) => (
                <section
                  key={section.id}
                  id={section.id}
                  className="pp-section"
                  aria-labelledby={`${section.id}-title`}
                >
                  <h2 id={`${section.id}-title`} className="pp-section-title">
                    {section.heading}
                  </h2>
                  {section.body.map((block, i) => renderPolicyBlock(block, i))}
                  {section.bullets && (
                    <ul className="pp-list">
                      {section.bullets.map((item, j) => (
                        <li key={j} className="pp-list-item">
                          {item}
                        </li>
                      ))}
                    </ul>
                  )}
                  {si === 0 && (
                    <div className="pp-callout">
                      <p>
                        Cancel within 24 hours: 5% booking fee deducted. Between 24 and 48 hours:
                        50% booking fee deducted. After 48 hours: full booking fee deducted —
                        non-refundable.
                      </p>
                    </div>
                  )}
                </section>
              ))}
            </div>

            <footer className="pp-footer">
              <div className="pp-footer-inner">
                <p>© Gabfix Home Solutions</p>
                <div className="pp-footer-links">
                  <a href="#main-content">Back to top</a>
                  <a href="#contact">Contact us</a>
                  <a href="#payment-refund-policy">Payment and refund policy</a>
                  <a href="/privacy-policy#delete-your-account">Delete your account</a>
                </div>
              </div>
            </footer>
            </article>
          </div>
        </div>
      </main>
    </div>
  );
}
