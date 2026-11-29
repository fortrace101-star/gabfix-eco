import { Fragment, useEffect, useMemo, useState } from 'react';
import logoUrl from '../assets/gabfix-logo.png';
import { privacyPolicy, type PolicyBlock, type PolicyParagraph } from '../content/privacy-policy';
import '../styles/privacy.css';

function setMeta(name: string, content: string, attr: 'name' | 'property' = 'name') {
  let el = document.head.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.content = content;
}

function Paragraph({ value }: { value: PolicyParagraph }) {
  if (typeof value === 'string') return <p>{value}</p>;
  return (
    <p>
      <strong>{value.lead}</strong>
      {value.text ? ` ${value.text}` : ''}
    </p>
  );
}

function Block({ block }: { block: PolicyBlock }) {
  if (typeof block === 'string') return <Paragraph value={block} />;
  if ('kind' in block) {
    if (block.kind === 'list') {
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>
              {typeof item === 'string' ? (
                item
              ) : (
                <>
                  <strong>{item.lead}</strong>
                  {item.text ? ` ${item.text}` : ''}
                </>
              )}
            </li>
          ))}
        </ul>
      );
    }
    return (
      <div className="pp-table-wrap" role="region" aria-label="Policy table" tabIndex={0}>
        <table className="pp-table">
          <thead>
            <tr>
              {block.headers.map((header) => (
                <th key={header} scope="col">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <Paragraph value={block} />;
}

export default function PrivacyPolicyPage() {
  const [activeId, setActiveId] = useState(privacyPolicy.sections[0]?.id ?? '');
  const sections = privacyPolicy.sections;

  useEffect(() => {
    document.title = 'Privacy Policy · Gabfix Home Solutions';
    setMeta('description', privacyPolicy.metaDescription);
    setMeta('robots', 'index, follow');
    let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}/privacy-policy`;
  }, []);

  useEffect(() => {
    const ids = sections.map((section) => section.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible?.target.id) setActiveId(visible.target.id);
      },
      { rootMargin: '-96px 0px -70% 0px', threshold: [0, 1] },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [sections]);

  const toc = useMemo(
    () =>
      sections.map((section) => ({
        id: section.id,
        label: `${section.number}. ${section.heading}`,
      })),
    [sections],
  );

  const handleTocClick = (id: string) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    window.history.replaceState(null, '', `#${id}`);
    setActiveId(id);
  };

  return (
    <div className="pp-page">
      <a className="pp-skip" href="#policy-main">
        Skip to policy
      </a>

      <header className="pp-header">
        <div className="pp-header-inner">
          <div className="pp-brand" aria-label="Gabfix Home Solutions">
            <img className="pp-logo" src={logoUrl} alt="" />
            <span className="pp-brand-name">Gabfix Home Solutions</span>
          </div>
          <a className="pp-header-link" href="#contact">
            Contact us
          </a>
        </div>
      </header>

      <section className="pp-hero" aria-labelledby="pp-title">
        <div className="pp-hero-inner">
          <p className="pp-eyebrow">{privacyPolicy.eyebrow}</p>
          <h1 id="pp-title">{privacyPolicy.title}</h1>
          <p className="pp-updated">Last updated {privacyPolicy.lastUpdated}</p>
        </div>
      </section>

      <div className="pp-body">
        <div className="pp-layout">
          <nav className="pp-toc" aria-label="On this page">
            <p className="pp-toc-title">On this page</p>
            <ol className="pp-toc-list">
              {toc.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className={activeId === item.id ? 'is-active' : undefined}
                    aria-current={activeId === item.id ? 'location' : undefined}
                    onClick={handleTocClick(item.id)}
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <main id="policy-main" className="pp-main" tabIndex={-1}>
            <details className="pp-toc-mobile">
              <summary>On this page</summary>
              <ol className="pp-toc-list">
                {toc.map((item) => (
                  <li key={item.id}>
                    <a href={`#${item.id}`} onClick={handleTocClick(item.id)}>
                      {item.label}
                    </a>
                  </li>
                ))}
              </ol>
            </details>

            <article className="pp-article">
              <section className="pp-short" aria-labelledby="short-version">
                <h2 id="short-version">The short version</h2>
                <ul>
                  {privacyPolicy.shortVersion.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>

              {sections.map((section) => (
                <section key={section.id} id={section.id} className="pp-section">
                  <h2>
                    {section.number}. {section.heading}
                  </h2>
                  {section.blocks.map((block, index) => (
                    <Fragment key={index}>
                      <Block block={block} />
                    </Fragment>
                  ))}
                  {section.id === 'contact' ? (
                    <div className="pp-contact-card" aria-label="Contact details">
                      <a className="pp-contact-row" href={`tel:${privacyPolicy.contact.phone}`}>
                        <span className="pp-contact-label">Phone</span>
                        <span className="pp-contact-value">{privacyPolicy.contact.phone}</span>
                      </a>
                      <a
                        className="pp-contact-row"
                        href={privacyPolicy.contact.whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <span className="pp-contact-label">WhatsApp</span>
                        <span className="pp-contact-value">{privacyPolicy.contact.whatsapp}</span>
                      </a>
                      <a
                        className="pp-contact-row"
                        href={`mailto:${privacyPolicy.contact.email}`}
                      >
                        <span className="pp-contact-label">Email</span>
                        <span className="pp-contact-value">{privacyPolicy.contact.email}</span>
                      </a>
                      <div className="pp-contact-row pp-contact-row-static">
                        <span className="pp-contact-label">Company</span>
                        <span className="pp-contact-value">{privacyPolicy.contact.company}</span>
                      </div>
                      <div className="pp-contact-row pp-contact-row-static">
                        <span className="pp-contact-label">Hours</span>
                        <span className="pp-contact-value">{privacyPolicy.contact.hours}</span>
                      </div>
                    </div>
                  ) : null}
                </section>
              ))}
            </article>
          </main>
        </div>
      </div>

      <footer className="pp-footer">
        <div className="pp-footer-inner">
          <p>© Gabfix Home Solutions</p>
          <div className="pp-footer-links">
            <a href="#pp-title" onClick={handleTocClick(sections[0]?.id ?? 'who-we-are')}>
              Back to top
            </a>
            <a href="#contact" onClick={handleTocClick('contact')}>
              Contact us
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
