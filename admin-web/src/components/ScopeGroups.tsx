import type { BookingScopeGroup } from '../types';

/**
 * Renders the frozen booking groups (Stage 1 details, extras, Stage 2 answers) with the
 * same markup the booking drawer uses, so the desk, the drawer and the job card agree.
 */
export function ScopeGroups({
  groups,
  empty = null,
}: {
  groups: BookingScopeGroup[] | undefined;
  /** Shown instead of the groups when the booking has none. */
  empty?: React.ReactNode;
}) {
  if (!groups?.length) return <>{empty}</>;
  return (
    <div className="detail-groups">
      {groups.map((group) => (
        <div key={group.id} className="detail-group">
          <span className="detail-group-title">{group.title}</span>
          <dl className="detail-facts">
            {group.facts.map((fact, index) => (
              <div key={`${fact.label}-${index}`} className="detail-fact">
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
