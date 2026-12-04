import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import {
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SectionCard,
  StatusChip,
} from '../components/ui';
import type { AdminUser } from '../lib/auth';
import { formatDate } from '../lib/format';
import {
  staffApi,
  StaffApiError,
  type AccessCode,
  type CreatedCode,
  type TeamMember,
} from '../lib/staff-api';

const INVITE_ROLES = [
  { value: 'manager', label: 'Manager' },
  { value: 'customer_relations', label: 'Customer relations' },
  { value: 'sales_operator', label: 'Sales operator' },
  { value: 'technician', label: 'Technician' },
  { value: 'laundry_operator', label: 'Laundry operator' },
] as const;

const roleLabel = (role: string) =>
  role === 'admin'
    ? 'Owner'
    : role === 'customer'
      ? 'Customer'
      : (INVITE_ROLES.find((item) => item.value === role)?.label ?? role);

const statusTone = (status: AccessCode['status']) =>
  status === 'active' ? 'success' : status === 'used' ? 'neutral' : status === 'revoked' ? 'danger' : 'warning';

const message = (error: unknown, fallback: string) =>
  error instanceof StaffApiError || error instanceof Error ? error.message : fallback;

/** Owner-only: the staff list, who can sign in, and the codes that let them. */
export function TeamPage({ user }: { user: AdminUser }) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [kind, setKind] = useState<'invite' | 'recovery'>('invite');
  const [role, setRole] = useState<string>('technician');
  const [inviteeName, setInviteeName] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [profileId, setProfileId] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [revealed, setRevealed] = useState<CreatedCode | null>(null);
  const [copied, setCopied] = useState(false);

  const isOwner = user.role === 'admin';

  const load = async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [memberResult, codeResult] = await Promise.all([staffApi.members(), staffApi.codes()]);
      setMembers(memberResult.members);
      setCodes(codeResult.codes);
    } catch (err) {
      setError(message(err, 'Could not load the team.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner]);

  const recoverable = useMemo(
    () => members.filter((member) => member.role !== 'admin' && member.role !== 'customer' && member.status === 'active'),
    [members],
  );

  if (!isOwner) {
    return (
      <section className="card">
        <EmptyState
          title="Owners only"
          detail="Team access is limited to the owner account. Ask an owner if you need a code."
        />
      </section>
    );
  }

  const issue = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setIssuing(true);
    try {
      const created =
        kind === 'invite'
          ? await staffApi.createInvite({
              role,
              inviteeName: inviteeName.trim() || undefined,
              inviteePhone: inviteePhone.trim() || undefined,
            })
          : await staffApi.createRecovery({ profileId });
      setRevealed(created);
      setCopied(false);
      setInviteeName('');
      setInviteePhone('');
      await load();
    } catch (err) {
      setError(message(err, 'Could not issue that code.'));
    } finally {
      setIssuing(false);
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    try {
      await staffApi.revokeCode(id);
      setNotice('Code revoked.');
      await load();
    } catch (err) {
      setError(message(err, 'Could not revoke that code.'));
    }
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="People"
        title="Team access"
        subtitle="Issue sign-in codes, watch who is active, and revoke a code before it is used."
        actions={
          <Button variant="secondary" onClick={() => void load()}>
            Reload
          </Button>
        }
      />

      {error ? (
        <p className="auth-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className="auth-note">{notice}</p> : null}

      <div className="team-grid">
        <SectionCard title="Issue a code" meta="The plain code is shown once.">
          <form className="auth-form" onSubmit={issue}>
            <div className="segmented" role="group" aria-label="Code type">
              <button
                type="button"
                className={kind === 'invite' ? 'segmented-btn segmented-btn-on' : 'segmented-btn'}
                aria-pressed={kind === 'invite'}
                onClick={() => setKind('invite')}>
                Invite
              </button>
              <button
                type="button"
                className={kind === 'recovery' ? 'segmented-btn segmented-btn-on' : 'segmented-btn'}
                aria-pressed={kind === 'recovery'}
                onClick={() => setKind('recovery')}>
                Recovery
              </button>
            </div>

            {kind === 'invite' ? (
              <>
                <Field label="Role" htmlFor="invite-role">
                  <select
                    id="invite-role"
                    className="text-input"
                    value={role}
                    onChange={(event) => setRole(event.target.value)}>
                    {INVITE_ROLES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Name (optional)" htmlFor="invite-name">
                  <input
                    id="invite-name"
                    className="text-input"
                    placeholder="Who is this for?"
                    value={inviteeName}
                    onChange={(event) => setInviteeName(event.target.value)}
                  />
                </Field>
                <Field label="Phone (optional)" htmlFor="invite-phone">
                  <input
                    id="invite-phone"
                    className="text-input"
                    type="tel"
                    inputMode="tel"
                    placeholder="07XX XXX XXX"
                    value={inviteePhone}
                    onChange={(event) => setInviteePhone(event.target.value)}
                  />
                </Field>
              </>
            ) : (
              <Field label="Who is recovering" htmlFor="recover-target">
                <select
                  id="recover-target"
                  className="text-input"
                  value={profileId}
                  onChange={(event) => setProfileId(event.target.value)}
                  required>
                  <option value="">Choose a person…</option>
                  {recoverable.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName} · {roleLabel(member.role)}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <Button type="submit" variant="primary" disabled={issuing}>
              {issuing ? 'Issuing…' : 'Issue code'}
            </Button>
          </form>
        </SectionCard>

        <SectionCard title="Team" meta={`${members.length} staff accounts`}>
          {loading ? (
            <p className="auth-note">Loading the team…</p>
          ) : members.length === 0 ? (
            <EmptyState title="No staff yet" detail="Issue an invite code to add the first person." />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Phone</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <td className="cell-person">
                      <strong>{member.fullName}</strong>
                    </td>
                    <td>{roleLabel(member.role)}</td>
                    <td>
                      {member.phoneMasked ?? '—'}
                      {member.secured ? null : <StatusChip label="No phone" tone="warning" />}
                    </td>
                    <td>
                      <StatusChip
                        label={member.status === 'active' ? 'Active' : 'Deactivated'}
                        tone={member.status === 'active' ? 'success' : 'neutral'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
      </div>

      <SectionCard title="Issued codes" meta="Last 100. Plain codes are never stored or listed.">
        {loading ? (
          <p className="auth-note">Loading codes…</p>
        ) : codes.length === 0 ? (
          <EmptyState title="No codes issued" detail="Codes you issue appear here." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Kind</th>
                <th>For</th>
                <th>Ends</th>
                <th>Expires</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {codes.map((row) => (
                <tr key={row.id}>
                  <td>{row.kind === 'invite' ? `Invite · ${roleLabel(row.role)}` : `Recovery · ${roleLabel(row.role)}`}</td>
                  <td className="cell-person">
                    <strong>{row.inviteeName ?? '—'}</strong>
                    <small>
                      …{row.hint}
                      {row.inviteePhoneMasked ? ` · ${row.inviteePhoneMasked}` : ''}
                    </small>
                  </td>
                  <td>{formatDate(row.createdAt)}</td>
                  <td>{formatDate(row.expiresAt)}</td>
                  <td>
                    <StatusChip label={row.status} tone={statusTone(row.status)} />
                  </td>
                  <td>
                    {row.status === 'active' ? (
                      <button type="button" className="text-btn" onClick={() => void revoke(row.id)}>
                        Revoke
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </SectionCard>

      <Modal
        open={!!revealed}
        title="Copy this code now"
        description="It is not shown again. Give it to the person who needs it."
        onClose={() => setRevealed(null)}
        footer={
          <Button variant="primary" onClick={() => setRevealed(null)}>
            Done
          </Button>
        }>
        {revealed ? (
          <div className="code-reveal-panel">
            <p className="code-reveal">{revealed.code}</p>
            <div className="code-reveal-actions">
              <Button variant="secondary" onClick={() => void copy(revealed.code)}>
                <Icon name="copy" size={14} /> {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="code-reveal-note">
              {revealed.kind === 'invite' ? 'Invite' : 'Recovery'} for {roleLabel(revealed.role)} · expires{' '}
              {formatDate(revealed.expiresAt)}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
