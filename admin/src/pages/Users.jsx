import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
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

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => client.get('/api/admin/users').then(r => asArray(r.data)),
    retry: false,
  })
  const users = data || []

  const deleteMutation = useMutation({
    mutationFn: id => client.delete(`/api/admin/users/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      addToast('User deleted', 'success')
    },
    onError: err => addToast(serverError(err, 'Delete failed'), 'error'),
  })

  const isSelf = u => me && (u.id === me.id || u.email === me.email)

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Users</h1>
        <button className={styles.addBtn} onClick={() => setDrawer({ user: null })}>+ Add User</button>
      </div>

      {error && (
        <div className={styles.errorBox} role="alert">
          <span>{serverError(error, 'Could not load users.')}</span>
          <button onClick={() => refetch()}>Retry</button>
        </div>
      )}

      {isLoading ? <p className={styles.empty}>Loading…</p> : (
        <div className={list.table} role="table" aria-label="Users">
          <div className={`${list.row} ${list.thead}`} role="row">
            <span className={list.title} role="columnheader">Name</span>
            <span role="columnheader">Email</span><span role="columnheader">Role</span>
            <span role="columnheader">Status</span><span role="columnheader">Added</span>
            <span className={list.actions} role="columnheader">Actions</span>
          </div>
          {users.map(u => (
            <div key={u.id} className={list.row}>
              <span className={list.title}>{u.name || '—'}{isSelf(u) ? ' (you)' : ''}</span>
              <span className={list.muted} data-label="Email">{u.email}</span>
              <span><StatusBadge value={u.role || 'editor'} /></span>
              <span><StatusBadge value={u.is_active === false ? 'inactive' : 'active'} /></span>
              <span className={list.muted} data-label="Added">{fmtDate(u.created_at)}</span>
              <span className={list.actions}>
                <button className={list.edit} onClick={() => setDrawer({ user: u })}>Edit</button>
                {!isSelf(u) && (
                  <button className={list.del} onClick={() => setDeleteTarget(u)}>Delete</button>
                )}
              </span>
            </div>
          ))}
          {users.length === 0 && !error && <p className={list.empty}>No users yet.</p>}
        </div>
      )}

      {drawer && <UserForm user={drawer.user} onClose={() => setDrawer(null)} />}

      {deleteTarget && (
        <ConfirmModal
          message={`Delete user "${deleteTarget.name || deleteTarget.email}"? They will no longer be able to sign in.`}
          onConfirm={() => { deleteMutation.mutate(deleteTarget.id); setDeleteTarget(null) }}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
    </div>
  )
}
