import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import {
  Avatar,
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
  loadSkillCatalogue,
  setTechnicianSkills as saveTechnicianSkills,
  type SkillOption,
} from '../lib/skills';
import { loadTechnicianPhotos, setStaffName } from '../lib/staff-profile';
import { technicianPhotoUrl, uploadTechnicianPhoto } from '../lib/technician-photo';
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

/** The skills a job can be dispatched for, as ticked on a technician's profile. */
function SkillPicker({
  skills,
  selected,
  onToggle,
}: {
  skills: SkillOption[];
  selected: string[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  if (skills.length === 0) {
    return <p className="field-note">The skill catalogue is empty. Add skills in the catalogue first.</p>;
  }
  return (
    <div className="skill-picker">
      {skills.map((skill) => (
        <label className="skill-picker-option" key={skill.id}>
          <input
            type="checkbox"
            checked={selected.includes(skill.id)}
            onChange={(event) => onToggle(skill.id, event.target.checked)}
          />
          <span className="skill-picker-name">{skill.name}</span>
        </label>
      ))}
    </div>
  );
}

/** Owner-only: the staff list, who can sign in, and the codes that let them. */
export function TeamPage({ user }: { user: AdminUser }) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [codes, setCodes] = useState<AccessCode[]>([]);
  const [skills, setSkills] = useState<SkillOption[]>([]);
  const [technicianSkills, setTechnicianSkills] = useState<Record<string, string[]>>({});
  const [technicianPhotos, setTechnicianPhotos] = useState<Record<string, string | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [kind, setKind] = useState<'invite' | 'recovery'>('invite');
  const [role, setRole] = useState<string>('technician');
  const [inviteeName, setInviteeName] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [profileId, setProfileId] = useState('');
  const [inviteSkillIds, setInviteSkillIds] = useState<string[]>([]);
  const [invitePhotoPath, setInvitePhotoPath] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [issuing, setIssuing] = useState(false);

  // The profile dialog: one member, with a draft of the fields it can edit.
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftSkillIds, setDraftSkillIds] = useState<string[]>([]);
  const [draftPhotoPath, setDraftPhotoPath] = useState<string | null>(null);
  const [uploadingProfilePhoto, setUploadingProfilePhoto] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [revealed, setRevealed] = useState<CreatedCode | null>(null);
  const [copied, setCopied] = useState(false);
  const [resetting, setResetting] = useState<string | null>(null);

  const isOwner = user.role === 'admin';

  const load = async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [memberResult, codeResult, skillCatalogue, photos] = await Promise.all([
        staffApi.members(),
        staffApi.codes(),
        loadSkillCatalogue(),
        loadTechnicianPhotos(),
      ]);
      setMembers(memberResult.members);
      setCodes(codeResult.codes);
      setSkills(skillCatalogue.skills);
      setTechnicianSkills(
        Object.fromEntries(skillCatalogue.technicians.map((row) => [row.technicianId, row.skillIds])),
      );
      setTechnicianPhotos(photos);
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

  const toggleSkill = (list: string[], id: string, checked: boolean) =>
    checked ? [...list, id] : list.filter((value) => value !== id);

  const openProfile = (member: TeamMember) => {
    setEditingMember(member);
    setDraftName(member.fullName);
    setDraftSkillIds(technicianSkills[member.id] ?? []);
    setDraftPhotoPath(technicianPhotos[member.id] ?? null);
  };

  const closeProfile = () => {
    setEditingMember(null);
    setDraftName('');
    setDraftSkillIds([]);
    setDraftPhotoPath(null);
  };

  const saveProfile = async () => {
    if (!editingMember) return;
    const name = draftName.trim();
    if (name.length < 2) {
      setError('Enter a name with at least two characters.');
      return;
    }
    setError(null);
    setNotice(null);
    setSavingProfile(true);
    try {
      const savedName = await setStaffName(editingMember.id, name);
      if (editingMember.role === 'technician') {
        await saveTechnicianSkills(editingMember.id, draftSkillIds);
        setTechnicianSkills((current) => ({ ...current, [editingMember.id]: draftSkillIds }));
        setTechnicianPhotos((current) => ({ ...current, [editingMember.id]: draftPhotoPath }));
      }
      setMembers((current) =>
        current.map((member) => (member.id === editingMember.id ? { ...member, fullName: savedName } : member)),
      );
      setNotice(`Saved ${savedName}.`);
      closeProfile();
    } catch (err) {
      setError(message(err, 'Could not save that profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  /**
   * Clear a member's number and show a one-time recovery code. Nobody can set a number
   * here: the code + the OTP to the new number are what prove ownership.
   */
  const resetPhone = async (member: TeamMember) => {
    const confirmed = window.confirm(
      `Reset the phone number for ${member.fullName}? Their current number stops working for sign-in and recovery until they recover the account with the new code and a new number.`,
    );
    if (!confirmed) return;
    setResetting(member.id);
    setError(null);
    try {
      const created = await staffApi.resetMemberPhone(member.id);
      setRevealed({ id: null, code: created.code, kind: 'recovery', role: member.role, expiresAt: created.expiresAt });
      closeProfile();
      await load();
    } catch (err) {
      setError(message(err, 'Could not reset that number.'));
    } finally {
      setResetting(null);
    }
  };

  const pickPhoto = (file: File) => {
    setError(null);
    setUploadingPhoto(true);
    void uploadTechnicianPhoto(file)
      .then((path) => setInvitePhotoPath(path))
      .catch((error: unknown) => setError(message(error, 'Could not upload that photo.')))
      .finally(() => setUploadingPhoto(false));
  };

  const pickProfilePhoto = (file: File) => {
    setError(null);
    setUploadingProfilePhoto(true);
    void uploadTechnicianPhoto(file)
      .then((path) => setDraftPhotoPath(path))
      .catch((error: unknown) => setError(message(error, 'Could not upload that photo.')))
      .finally(() => setUploadingProfilePhoto(false));
  };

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
              skillIds: role === 'technician' ? inviteSkillIds : undefined,
              photoPath: role === 'technician' ? (invitePhotoPath ?? undefined) : undefined,
            })
          : await staffApi.createRecovery({ profileId });
      setRevealed(created);
      setCopied(false);
      setInviteeName('');
      setInviteePhone('');
      setInviteSkillIds([]);
      setInvitePhotoPath(null);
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
                    onChange={(event) => {
                      setRole(event.target.value);
                      setInviteSkillIds([]);
                      setInvitePhotoPath(null);
                    }}>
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
                {role === 'technician' ? (
                  <Field
                    label="Skills"
                    hint={`${inviteSkillIds.length} selected; jobs are matched on the skills their services require`}>
                    <SkillPicker
                      skills={skills}
                      selected={inviteSkillIds}
                      onToggle={(id, checked) =>
                        setInviteSkillIds((current) => toggleSkill(current, id, checked))
                      }
                    />
                  </Field>
                ) : null}
                {role === 'technician' ? (
                  <Field label="Photo" hint="The customer sees this on their booking">
                    <div className="invite-photo">
                      <Avatar
                        name={inviteeName.trim() || 'New technician'}
                        size="md"
                        src={technicianPhotoUrl(invitePhotoPath)}
                      />
                      <label className="text-btn photo-upload">
                        {uploadingPhoto
                          ? 'Uploading…'
                          : invitePhotoPath
                            ? 'Change photo'
                            : 'Add photo'}
                        <input
                          type="file"
                          className="sr-only"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={uploadingPhoto}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) pickPhoto(file);
                          }}
                        />
                      </label>
                    </div>
                  </Field>
                ) : null}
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
                  <th aria-label="Actions" />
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
                      <button type="button" className="text-btn" onClick={() => openProfile(member)}>
                        View
                      </button>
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
                    {row.skillNames?.length ? <small>Skills: {row.skillNames.join(', ')}</small> : null}
                    {row.hasPhoto ? <small>Photo attached</small> : null}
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
        open={!!editingMember}
        title={editingMember ? `${editingMember.fullName} · ${roleLabel(editingMember.role)}` : 'Team member'}
        description="The list shows only the name and role. Everything else is here."
        onClose={closeProfile}
        footer={
          <>
            <Button onClick={closeProfile}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              disabled={savingProfile || uploadingProfilePhoto}
              onClick={() => void saveProfile()}>
              {savingProfile ? 'Saving…' : 'Save changes'}
            </Button>
          </>
        }>
        {editingMember ? (
          <div className="member-profile">
            <section className="member-profile-block">
              <h3 className="member-profile-title">Account</h3>
              <div className="member-profile-line">
                <span className="member-profile-label">Email</span>
                <span>{editingMember.email ?? '—'}</span>
              </div>
              <div className="member-profile-line">
                <span className="member-profile-label">Phone</span>
                <span className="member-profile-value">
                  {editingMember.phoneMasked ?? '—'}
                  {editingMember.phoneMasked ? (
                    editingMember.phoneVerified ? (
                      <StatusChip label="Verified" tone="success" />
                    ) : (
                      <StatusChip label="Unverified" tone="warning" />
                    )
                  ) : (
                    <StatusChip label="No phone" tone="warning" />
                  )}
                </span>
              </div>
              <div className="member-profile-line">
                <span className="member-profile-label">Status</span>
                <span className="member-profile-value">
                  <StatusChip
                    label={editingMember.status === 'active' ? 'Active' : 'Deactivated'}
                    tone={editingMember.status === 'active' ? 'success' : 'neutral'}
                  />
                </span>
              </div>
              {editingMember.role !== 'admin' && editingMember.status === 'active' ? (
                <div className="member-profile-line">
                  <span className="member-profile-label">Sign-in</span>
                  <span className="member-profile-value">
                    <Button
                      variant="secondary"
                      disabled={resetting === editingMember.id}
                      onClick={() => void resetPhone(editingMember)}>
                      {resetting === editingMember.id ? 'Resetting…' : 'Reset phone'}
                    </Button>
                  </span>
                </div>
              ) : null}
            </section>

            <section className="member-profile-block">
              <h3 className="member-profile-title">Edit</h3>
              <Field label="Name" htmlFor="member-name">
                <input
                  id="member-name"
                  className="text-input"
                  value={draftName}
                  maxLength={80}
                  onChange={(event) => setDraftName(event.target.value)}
                />
              </Field>

              {editingMember.role === 'technician' ? (
                <>
                  <Field label="Photo" hint="The customer sees this on their booking">
                    <div className="invite-photo">
                      <Avatar
                        name={draftName.trim() || editingMember.fullName}
                        size="md"
                        src={technicianPhotoUrl(draftPhotoPath)}
                      />
                      <label className="text-btn photo-upload">
                        {uploadingProfilePhoto
                          ? 'Uploading…'
                          : draftPhotoPath
                            ? 'Change photo'
                            : 'Add photo'}
                        <input
                          type="file"
                          className="sr-only"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={uploadingProfilePhoto}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) pickProfilePhoto(file);
                          }}
                        />
                      </label>
                      {draftPhotoPath ? (
                        <button type="button" className="text-btn" onClick={() => setDraftPhotoPath(null)}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </Field>

                  <Field
                    label="Skills"
                    hint={`${draftSkillIds.length} selected; jobs are matched on the skills their services require`}>
                    <SkillPicker
                      skills={skills}
                      selected={draftSkillIds}
                      onToggle={(id, checked) =>
                        setDraftSkillIds((current) => toggleSkill(current, id, checked))
                      }
                    />
                  </Field>
                  <p className="field-note">
                    Removing a skill does not cancel jobs already assigned, but it stops new ones that need it.
                  </p>
                </>
              ) : null}
            </section>
          </div>
        ) : null}
      </Modal>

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
