/**
 * [INPUT]: Uses the localized TOC heading and current-page section anchors.
 * [OUTPUT]: Exports FeatureSidebar: the sticky right-hand on-this-page directory shared by /features/* and /compare/[slug]/ pages.
 * [POS]: Shared right-hand table of contents for long-form feature and comparison pages.
 * [PROTOCOL]: Update this header when making changes.
 */

export function FeatureSidebar({
  label,
  sections,
}: {
  label: string;
  sections: { id: string; label: string }[];
}) {
  if (sections.length === 0) return null;

  return (
    <aside className="feature-aside">
      <div className="feature-aside-inner">
        <nav className="feature-toc" aria-label={label}>
          <p className="mono feature-aside-label">{label}</p>
          <ul className="feature-toc-list">
            {sections.map((section) => (
              <li key={section.id}>
                <a href={`#${section.id}`}>{section.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </aside>
  );
}
