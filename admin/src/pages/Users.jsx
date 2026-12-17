import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import client from '../api/client.js'
import StatusBadge from '../components/StatusBadge.jsx'
import ConfirmModal from '../components/ConfirmModal.jsx'
import RowMenu from '../components/RowMenu.jsx'
import BulkBar from '../components/BulkBar.jsx'
import { useBulkSelection } from '../hooks/useBulkSelection.js'
import { useTable, SortLabel, TableBar, Pagination, ariaSort } from '../components/TableTools.jsx'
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
  const [search, setSearch] = useState('')
  const [bulkConfirm, setBulkConfirm] = useState(null)
  const table = useTable('users', { key: 'name', dir: 'asc' })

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
  const q = search.trim().toLowerCase()
  const filtered = users.filter(u => !q
    || [u.name, u.email, u.role].some(v => v?.toLowerCase().includes(q)))
  const sorted = table.sortRows(filtered, {
    name: u => u.name || u.email, email: u => u.email, role: u => u.role,
    status: u => (u.is_active === false ? 'inactive' : 'active'),
    added: u => u.created_at,
  })
  const { pageRows, pageCount, safePage } = table.paginate(sorted)
  const selection = useBulkSelection(pageRows.filter(u => !isSelf(u)).map(u => u.id))
  const bulkMutation = useMutation({
    mutationFn: async ({ action, ids }) => {
      for (const id of ids) {
        if (action === 'delete') await client.delete(`/api/admin/users/${id}`)
        else await client.patch(`/api/admin/users/${id}`, { is_active: action === 'activate' })
      }
    },
    onSuccess: (_res, vars) => {
      qc.invalidateQueries({ queryKey: ['admin-users'] })
      addToast(vars.action === 'delete'
        ? `${vars.ids.length} user${vars.ids.length === 1 ? '' : 's'} deleted`
        : `${vars.ids.length} user${vars.ids.length === 1 ? '' : 's'} ${vars.action === 'activate' ? 'activated' : 'deactivated'}`, 'success')
      selection.clear()
      setBulkConfirm(null)
    },
    onError: err => { addToast(serverError(err, 'Bulk action failed'), 'error'); setBulkConfirm(null) },
  })
  const displayName = u => u.name || u.email || 'user'

  return (
    <div>
      <div className={styles.headRow}>
        <h1 className={styles.heading}>Users</h1>
        <button type="button" className={styles.addBtn} onClick={() => setDrawer({ user: null })}>+ Add User</button>
      </div>

      <div className={list.toolbar}>
        <span className={list.searchWrap}>
          <input className={list.search} type="search" placeholder="Search name, email or role…"
            value={search} onChange={e => { setSearch(e.target.value); table.setPage(1) }}
            onKeyDown={e => { if (e.key === 'Escape' && search) setSearch('') }}
            aria-label="Search users" />
          {search && (
            <button type="button" className={list.searchClear} aria-label="Clear search"
              onClick={() => setSearch('')}>×</button>
          )}
        </span>
        {search && (
          <span className={list.searchCount} aria-live="polite">
            {filtered.length} result{filtered.length !== 1 ? 's' : ''}
          </span>
        )}
        <TableBar table={table} columns={[
          { key: 'email', label: 'Email', hideable: true },
          { key: 'role', label: 'Role', hideable: true },
          ...(show2fa ? [{ key: 'twofa', label: 'Two-Factor', hideable: true }] : []),
          { key: 'added', label: 'Added', hideable: true },
          ]} />
      </div>

      <BulkBar count={selection.count} noun="user" pending={bulkMutation.isPending}
        onClear={selection.clear}
        actions={[
          { key: 'activate', label: 'Activate selected', pendingLabel: 'Activating…', onClick: () => bulkMutation.mutate({ action: 'activate', ids: selection.selectedIds }) },
          { key: 'deactivate', label: 'Deactivate selected', pendingLabel: 'Deactivating…', onClick: () => bulkMutation.mutate({ action: 'deactivate', ids: selection.selectedIds }) },
          { key: 'delete', label: 'Delete selected', pendingLabel: 'Deleting…', tone: 'danger', onClick: () => setBulkConfirm(selection.selectedIds) },
        ]} />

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
        <>
        <div className={list.table} data-density={table.density} role="table" aria-label="Users">
          <div className={`${list.row} ${list.thead}`} role="row">
            <span className={list.checkCell}>
              <label className={list.checkLabel}>
                <input type="checkbox" className={list.checkbox}
                  checked={selection.allVisibleSelected}
                  disabled={pageRows.filter(u => !isSelf(u)).length === 0}
                  onChange={selection.toggleAllVisible}
                  aria-label="Select all shown users" />
              </label>
            </span>
            <span className={list.title} role="columnheader" aria-sort={ariaSort(table, 'name')}><SortLabel table={table} col="name" label="Name" /></span>
            {table.isVisible('email') && <span role="columnheader" aria-sort={ariaSort(table, 'email')}><SortLabel table={table} col="email" label="Email" /></span>}
            {table.isVisible('role') && <span role="columnheader" aria-sort={ariaSort(table, 'role')}><SortLabel table={table} col="role" label="Role" /></span>}
            {show2fa && table.isVisible('twofa') && <span role="columnheader">Two-Factor</span>}
            <span role="columnheader" aria-sort={ariaSort(table, 'status')}><SortLabel table={table} col="status" label="Status" /></span>
            {table.isVisible('added') && <span role="columnheader" aria-sort={ariaSort(table, 'added')}><SortLabel table={table} col="added" label="Added" /></span>}
            <span className={list.actions} role="columnheader">Actions</span>
          </div>
          {pageRows.map(u => (
            <div key={u.id} className={`${list.row} ${selection.isSelected(u.id) ? list.rowSelected : ''}`} role="row">
              <span className={list.checkCell}>
                {!isSelf(u) && (
                  <label className={list.checkLabel}>
                    <input type="checkbox" className={list.checkbox}
                      checked={selection.isSelected(u.id)}
                      onChange={() => selection.toggle(u.id)}
                      aria-label={`Select ${displayName(u)}`} />
                  </label>
                )}
              </span>
              <span className={`${list.title} ${styles.wrapAnywhere}`} title={displayName(u)}>
                {u.name || '—'}{isSelf(u) ? ' (you)' : ''}
              </span>
              {table.isVisible('email') && <span className={`${list.muted} ${styles.wrapAnywhere}`} data-label="Email" title={u.email}>{u.email}</span>}
              {table.isVisible('role') && <span data-label="Role"><StatusBadge value={u.role || 'editor'} /></span>}
              {show2fa && table.isVisible('twofa') && (
                <span data-label="Two-Factor">
                  <StatusBadge value={u.totp_enabled ? 'On' : 'Off'} />
                  <span className="visually-hidden">{u.totp_enabled ? 'Two-factor on' : 'Two-factor off'}</span>
                </span>
              )}
              <span data-label="Status"><StatusBadge value={u.is_active === false ? 'inactive' : 'active'} /></span>
              {table.isVisible('added') && <span className={list.muted} data-label="Added">{fmtDate(u.created_at)}</span>}
              <span className={list.actions}>
                <button type="button" className={list.edit}
                  aria-label={`Edit ${displayName(u)}`} title={`Edit ${displayName(u)}`}
                  onClick={() => setDrawer({ user: u })}>Edit</button>
                {!isSelf(u) && (
                  <RowMenu label={`More actions for ${displayName(u)}`} items={[
                    { label: 'Delete', danger: true, disabled: deleteMutation.isPending, onClick: () => setDeleteTarget(u) },
                  ]} />
                )}
              </span>
            </div>
          ))}
          {filtered.length === 0 && !error && (
            <div className={list.empty}>
              <p>{search ? `No users match "${search.trim()}".` : 'No users yet.'}</p>
              <p className={styles.emptyAction}>
                <button type="button" className={styles.addBtn} onClick={() => setDrawer({ user: null })}>
                  + Add User
                </button>
              </p>
            </div>
          )}
        </div>
        <Pagination table={table} total={filtered.length} pageCount={pageCount} safePage={safePage} noun="users" />
        </>
      )}

      {bulkConfirm && (
        <ConfirmModal
          title={`Delete ${bulkConfirm.length} user${bulkConfirm.length === 1 ? '' : 's'}?`}
          message="They will no longer be able to sign in, and this cannot be undone."
          confirmLabel="Delete Users"
          tone="danger"
          busy={bulkMutation.isPending}
          busyLabel="Deleting…"
          onConfirm={() => { if (!bulkMutation.isPending) bulkMutation.mutate({ action: 'delete', ids: bulkConfirm }) }}
          onCancel={() => { if (!bulkMutation.isPending) setBulkConfirm(null) }}
        />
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
