import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import { SkeletonRow } from '../components/Skeleton.jsx'
import UserForm from './UserForm.jsx'
import { useToast } from '../context/ToastContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { asArray, fmtDate, serverError } from '../lib/helpers.js'
import list from './ListPage.module.css'
import styles from './Admin.module.css'

export default function Users() {
  const qc = useQueryClient()
  const addToast = useToast()
  const { user: me } = useAuth()
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [drawer, setDrawer] = useState(null) // null | {user: object|null}

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => client.get('/api/admin/users').then(r => asArray(r.data)),
    retry: false,
  })
  const users = data || []
  const show2fa = users.some(u => 'totp_enabled' in u)

  const deleteMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/users/${id}`),
    onSuccess: (_res, _id) => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      addToast(`User deleted: ${deleteTarget?.name || deleteTarget?.email || 'user'}`, 'success')
      setDeleteTarget(null)
    },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const isSelf = u => me && (u.id === me.id || u.email === me.email)
  const displayName = u => u.name || u.email || 'user'

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Users</h1>
        <button type="button" className={styles.addBtn} onClick={() => setDrawer({ user: null })}>+ Add User</button>
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load users.')}</span>
          <button type="button" onClick={() => refetch()} disabled={isFetching}>
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.skeletonBox} role="status" aria-busy="true" aria-label="Loading users">
          {Array.from({ length: 4 }).map((_, i) => <SkeletonRow key={i} cols={show2fa ? 7 : 6} />)}
          <span className="visually-hidden">Loading users…</span>
        </div>
      ) : (
        <div className={list.table} role="table" aria-label="Users">
          <div className={`${list.row} ${list.thead}`} role="row">
            <span className={list.title} role="columnheader">Name</span>
            <span role="columnheader">Email</span><span role="columnheader">Role</span>
            {show2fa && <span role="columnheader">Two-Factor</span>}
            <span role="columnheader">Status</span><span role="columnheader">Added</span>
            <span className={list.actions} role="columnheader">Actions</span>
          </div>
          {users.map(u => (
            <div key={u.id} className={list.row} role="row">
              <span className={`${list.title} ${styles.wrapAnywhere}`} title={displayName(u)}>
                {u.name || '—'}{isSelf(u) ? ' (you)' : ''}
              </span>
              <span className={`${list.muted} ${styles.wrapAnywhere}`} data-label="Email" title={u.email}>{u.email}</span>
              <span data-label="Role"><StatusBadge value={u.role || 'editor'} /></span>
              {show2fa && (
                <span data-label="Two-Factor">
                  <StatusBadge value={u.totp_enabled ? 'On' : 'Off'} />
                  <span className="visually-hidden">{u.totp_enabled ? 'Two-factor on' : 'Two-factor off'}</span>
                </span>
              )}
              <span data-label="Status"><StatusBadge value={u.is_active === false ? 'inactive' : 'active'} /></span>
              <span className={list.muted} data-label="Added">{fmtDate(u.created_at)}</span>
              <span className={list.actions}>
                <button type="button" className={list.edit}
                  aria-label={`Edit ${displayName(u)}`} title={`Edit ${displayName(u)}`}
                  onClick={() => setDrawer({ user: u })}>Edit</button>
                {!isSelf(u) && (
                  <button type="button" className={list.del}
                    aria-label={`Delete ${displayName(u)}`} title={`Delete ${displayName(u)}`}
                    disabled={deleteMutation.isPending}
                    onClick={() => setDeleteTarget(u)}>Delete</button>
                )}
              </span>
            </div>
          ))}
          {users.length === 0 && !error && (
            <div className={list.empty}>
              <p>No users yet.</p>
              <p className={styles.emptyAction}>
                <button type="button" className={styles.addBtn} onClick={() => setDrawer({ user: null })}>
                  + Add User
                </button>
              </p>
            </div>
          )}
        </div>
      )}

      {drawer && <UserForm user={drawer.user} onClose={() => setDrawer(null)} />}

      {deleteTarget && (
        <ConfirmModal
          title={`Delete ${displayName(deleteTarget)}?`}
          message={`Delete user "${displayName(deleteTarget)}" (${deleteTarget.email}) permanently? They will no longer be able to sign in, and this cannot be undone.`}
          confirmLabel="Delete User"
          tone="danger"
          busy={deleteMutation.isPending}
          busyLabel="Deleting…"
          onConfirm={() => { if (!deleteMutation.isPending) deleteMutation.mutate(deleteTarget.id) }}
          onCancel={() => { if (!deleteMutation.isPending) setDeleteTarget(null) }}
        />
      )}
    </div>
  )
}
