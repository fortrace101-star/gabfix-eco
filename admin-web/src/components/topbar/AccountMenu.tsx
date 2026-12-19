import { useEffect, useRef, useState } from 'react';
import { canViewPage, roleLabel, type AdminUser } from '../../lib/auth';
import { Icon } from '../Icon';
import { Avatar } from '../ui';
import type { PageId } from '../../types';

export function AccountMenu({
  user,
  onSignOut,
  onNavigate,
}: {
  user: AdminUser;
  onSignOut: () => void;
  onNavigate: (page: PageId) => void;
}) {
  const [identityOpen, setIdentityOpen] = useState(false);
  const identityRef = useRef<HTMLDivElement>(null);
  const identityButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!identityOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!identityRef.current?.contains(event.target as Node)) setIdentityOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIdentityOpen(false);
        identityButtonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [identityOpen]);

  return (
    <div className="identity-menu" ref={identityRef}>
      <button
        type="button"
        ref={identityButtonRef}
        className="identity-button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-controls="identity-popover"
        aria-expanded={identityOpen}
        onClick={() => setIdentityOpen((open) => !open)}
      >
        <Avatar name={user.name} tone="#C5E8D3" size="sm" />
        <span className="identity-copy">
          <strong>{user.name}</strong>
          <small>{roleLabel(user.role)}</small>
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {identityOpen ? (
        <div
          className="identity-popover"
          id="identity-popover"
          role="menu"
          onKeyDown={(event) => {
            const items = Array.from(
              identityRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
            );
            const current = items.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === 'Escape') {
              event.preventDefault();
              setIdentityOpen(false);
              identityButtonRef.current?.focus();
              return;
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              const next = current < 0 ? 0 : Math.min(current + 1, items.length - 1);
              items[next]?.focus();
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              const prev = current <= 0 ? items.length - 1 : current - 1;
              items[prev]?.focus();
              return;
            }
            if (event.key === 'Home') {
              event.preventDefault();
              items[0]?.focus();
              return;
            }
            if (event.key === 'End') {
              event.preventDefault();
              items[items.length - 1]?.focus();
              return;
            }
          }}
        >
          <div className="identity-popover-head">
            <strong>{user.name}</strong>
            <span>{user.email}</span>
          </div>
          {canViewPage('settings', user.role) ? (
            <button
              type="button"
              className="identity-action"
              role="menuitem"
              onClick={() => {
                setIdentityOpen(false);
                onNavigate('settings');
              }}
            >
              <Icon name="settings" size={16} /> Settings
            </button>
          ) : null}
          <button
            type="button"
            className="identity-action"
            role="menuitem"
            onClick={() => {
              setIdentityOpen(false);
              onNavigate('settings');
            }}
          >
            <Icon name="bell" size={16} /> Notification settings
          </button>
          <button
            type="button"
            className="identity-action"
            role="menuitem"
            onClick={() => {
              setIdentityOpen(false);
              onSignOut();
            }}
          >
            <Icon name="logout" size={16} /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}