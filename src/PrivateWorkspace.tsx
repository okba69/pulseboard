import { FormEvent, useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Users } from 'lucide-react';
import {
  createWorkspaceInvitation,
  fetchWorkspaceMembers,
  type WorkspaceInvitationResult,
  type WorkspaceMember,
  type WorkspaceRole,
} from './workspace';

type PrivateWorkspaceProps = {
  workspaceId: string | null;
};

type InviteableRole = Exclude<WorkspaceRole, 'owner'>;
const inviteableRoles: InviteableRole[] = ['member', 'viewer', 'admin'];

function roleLabel(role: WorkspaceRole): string {
  return { owner: 'Propriétaire', admin: 'Administrateur', member: 'Membre', viewer: 'Lecteur' }[role];
}

function statusLabel(status: WorkspaceMember['status']): string {
  return { active: 'actif', invited: 'invité', revoked: 'révoqué' }[status];
}

function invitationSuccessMessage(result: WorkspaceInvitationResult): string {
  if (result.delivery === 'not_configured') {
    return 'Invitation créée. Livraison non configurée (not_configured) : aucun email n’a été envoyé.';
  }
  return 'Invitation créée.';
}

export function PrivateWorkspace({ workspaceId }: PrivateWorkspaceProps) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [membersState, setMembersState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [membersMessage, setMembersMessage] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteableRole>('member');
  const [expiresAt, setExpiresAt] = useState('');
  const [inviteState, setInviteState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [inviteMessage, setInviteMessage] = useState('');

  useEffect(() => {
    if (!open || workspaceId === null) return;
    const controller = new AbortController();
    setMembersState('loading');
    setMembersMessage('');
    fetchWorkspaceMembers(workspaceId, fetch, controller.signal)
      .then((nextMembers) => {
        setMembers(nextMembers);
        setMembersState('ready');
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setMembers([]);
        setMembersState('unavailable');
        setMembersMessage('Espace privé indisponible ici.');
      });
    return () => controller.abort();
  }, [open, workspaceId]);

  const toggle = () => {
    setOpen((current) => !current);
    if (open) {
      setInviteState('idle');
      setInviteMessage('');
    }
  };

  const submitInvitation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (workspaceId === null) return;
    const normalizedEmail = email.trim();
    const parsedExpiration = expiresAt ? new Date(expiresAt) : null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        parsedExpiration === null || Number.isNaN(parsedExpiration.getTime()) || parsedExpiration.getTime() <= Date.now()) {
      setInviteState('error');
      setInviteMessage('Saisissez une adresse email valide et une expiration future.');
      return;
    }
    setInviteState('loading');
    setInviteMessage('Création de l’invitation…');
    try {
      const result = await createWorkspaceInvitation({
        workspaceId,
        email: normalizedEmail,
        role,
        expiresAt: parsedExpiration.toISOString(),
      }, fetch);
      setInviteState('success');
      setInviteMessage(invitationSuccessMessage(result));
      setEmail('');
      setExpiresAt('');
    } catch {
      setInviteState('error');
      setInviteMessage('Espace privé indisponible ici.');
    }
  };

  if (workspaceId === null) {
    return (
      <section className="private-panel private-panel-unavailable" aria-labelledby="private-workspace-title">
        <div className="private-panel-icon" aria-hidden="true"><Users size={18} /></div>
        <div>
          <p className="private-kicker">ESPACE PRIVÉ</p>
          <h3 id="private-workspace-title">Espace privé</h3>
          <p>Espace privé indisponible ici.</p>
          <span>Cette démonstration locale ne contient aucun workspace, membre ou invitation.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="private-panel" aria-labelledby="private-workspace-title">
      <div className="private-panel-head">
        <div className="private-panel-heading">
          <div className="private-panel-icon" aria-hidden="true"><Users size={18} /></div>
          <div>
            <p className="private-kicker">ESPACE PRIVÉ</p>
            <h3 id="private-workspace-title">Espace privé</h3><span className="private-panel-caption">Membres et invitations</span>
          </div>
        </div>
        <button type="button" className="secondary private-toggle" onClick={toggle} aria-expanded={open} aria-controls="private-workspace-content">
          {open ? 'Fermer' : 'Ouvrir'} {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>
      {open && <div id="private-workspace-content" className="private-workspace-content">
        <div className="private-members" aria-live="polite">
          <div className="private-subhead"><h4>Membres</h4><span>{membersState === 'ready' ? `${members.length} membre${members.length === 1 ? '' : 's'}` : ''}</span></div>
          {membersState === 'loading' && <p className="private-muted">Chargement des membres…</p>}
          {membersState === 'unavailable' && <p className="private-error" role="alert">{membersMessage || 'Espace privé indisponible ici.'}</p>}
          {membersState === 'ready' && (members.length === 0 ? <p className="private-muted">Aucun membre retourné par l’API.</p> : <ul className="member-list">{members.map((member) => <li key={`${member.userId}-${member.createdAt}`}><strong>{member.userId}</strong><span>{roleLabel(member.role)} · {statusLabel(member.status)}</span></li>)}</ul>)}
        </div>
        <form className="invite-form" onSubmit={submitInvitation} noValidate>
          <div className="private-subhead"><h4>Inviter une personne</h4></div>
          <label htmlFor="workspace-invite-email">Email<input id="workspace-invite-email" type="email" autoComplete="off" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label htmlFor="workspace-invite-role">Rôle<select id="workspace-invite-role" value={role} onChange={(event) => setRole(event.target.value as InviteableRole)}>{inviteableRoles.map((option) => <option key={option} value={option}>{roleLabel(option)}</option>)}</select></label>
          <label htmlFor="workspace-invite-expiration">Expiration<input id="workspace-invite-expiration" type="datetime-local" required value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
          {inviteMessage && <p className={`private-message ${inviteState === 'error' ? 'error' : inviteState === 'success' ? 'success' : ''}`} role={inviteState === 'error' ? 'alert' : 'status'}>{inviteMessage}</p>}
          <button type="submit" className="primary private-submit" disabled={inviteState === 'loading'}>{inviteState === 'loading' ? 'Création…' : 'Créer l’invitation'} <Check size={15} /></button>
        </form>
      </div>}
    </section>
  );
}
