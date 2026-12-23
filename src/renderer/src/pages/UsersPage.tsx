import { useEffect, useState } from 'react'
import { KeyRound, Plus } from 'lucide-react'
import { USER_ROLES, type UserAdminView, type UserSaveInput } from '@shared/ipc-contract'
import { PIN_PATTERN, ROLE_LABEL, ROLE_SUMMARY, type Role } from '@shared/roles'
import { api } from '../lib/api'
import { useApp, useCan } from '../state/app-state'
import { DataTable } from '../components/DataTable'
import { Badge, BeginnerNote, Field, Modal, PageHeader } from '../components/ui'
import { ReportTable } from '../books/ui'

const YES = '✓'

/** What each role may do, shown as a table on the Users screen. */
const ACCESS: [string, Role[]][] = [
  ['View screens and run reports', ['ADMINISTRATOR', 'ACCOUNTANT', 'BOOKKEEPER', 'READ_ONLY']],
  ['Customers, suppliers, products, invoices, bills, payments', ['ADMINISTRATOR', 'ACCOUNTANT', 'BOOKKEEPER']],
  ['Bank entries, reconciliation, journals, accruals, stock journals', ['ADMINISTRATOR', 'ACCOUNTANT', 'BOOKKEEPER']],
  ['Company details, settings, departments, invoice layout, currencies', ['ADMINISTRATOR', 'ACCOUNTANT']],
  ['Period locking, year end, restoring a backup', ['ADMINISTRATOR', 'ACCOUNTANT']],
  ['Users and access rights', ['ADMINISTRATOR']]
]

export function UsersPage() {
  const { settings, run, refresh } = useApp()
  const isAdmin = useCan('admin')
  const [users, setUsers] = useState<UserAdminView[]>([])
  const [selected, setSelected] = useState<UserAdminView | null>(null)
  const [editing, setEditing] = useState<UserAdminView | 'new' | null>(null)
  const load = async () => {
    if (!isAdmin) return
    const list = await run(() => api('users:listAll'))
    if (list) setUsers(list)
  }
  useEffect(() => {
    void load()
  }, [isAdmin, settings?.currentUser.id])
  const current = selected ? users.find((u) => u.id === selected.id) ?? null : null
  const me = settings?.currentUser.id

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Users & Access" info="userRole" subtitle="Who can use LedgerDesk and what each person may do" />
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <BeginnerNote title="Users and access rights">
          Real accounting systems give each person their own login and a <b>role</b> that limits what they can do, so that, for example, a bookkeeper can enter invoices but cannot lock periods or change settings, and every posting in the Audit Trail shows who made it. This training app keeps it simple: switch user from the menu at the top right, and give a user an optional 4–6 digit <b>PIN</b> if you want switching to that user to need it. Screens hide or disable the actions the current role cannot do.
        </BeginnerNote>
        {!isAdmin ? (
          <div className="panel p-3 text-[12.5px]">Only an Administrator can manage users. Switch to an Administrator (top right) to add, edit or deactivate users.</div>
        ) : (
          <>
            <div className="flex gap-1.5">
              <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={13} /> New user</button>
              <button className="btn" disabled={!current} onClick={() => current && setEditing(current)}>Edit</button>
              <button
                className="btn"
                disabled={!current || current.id === me}
                onClick={async () => {
                  if (!current) return
                  if (await run(() => api('users:setActive', { userId: current.id, active: !current.active }), current.active ? `${current.displayName} deactivated` : `${current.displayName} re-activated`)) await load()
                }}
              >
                {current && !current.active ? 'Re-activate' : 'Deactivate'}
              </button>
            </div>
            <div className="h-64 border border-slate-300 bg-white">
              <DataTable
                rows={users}
                rowKey={(u) => u.id}
                onSelect={setSelected}
                onOpen={(u) => setEditing(u)}
                emptyText="No users."
                columns={[
                  { key: 'name', header: 'Name', width: 260, value: (u) => u.displayName, render: (u) => <span className={u.active ? '' : 'text-slate-400 line-through'}>{u.displayName}{u.id === me ? ' (you)' : ''}</span> },
                  { key: 'username', header: 'Username', width: 140, value: (u) => u.username },
                  { key: 'role', header: 'Role', width: 130, value: (u) => ROLE_LABEL[u.role] },
                  { key: 'pin', header: 'PIN', width: 70, value: (u) => (u.hasPin ? 1 : 0), render: (u) => (u.hasPin ? <KeyRound size={12} className="text-slate-500" aria-label="Has a PIN" /> : null) },
                  { key: 'st', header: 'Status', width: 100, value: (u) => (u.active ? 1 : 0), render: (u) => (u.active ? <Badge tone="green">Active</Badge> : <Badge tone="slate">Inactive</Badge>) }
                ]}
              />
            </div>
          </>
        )}
        <div className="panel">
          <div className="panel-title">What each role can do</div>
          <ReportTable
            head={['', ...USER_ROLES.map((r) => ROLE_LABEL[r])]}
            align={['l', 'l', 'l', 'l', 'l']}
            rows={[...ACCESS.map(([what, roles]) => [what, ...USER_ROLES.map((r) => (roles.includes(r) ? YES : '–'))]), ['Summary', ...USER_ROLES.map((r) => <span key={r} className="text-[11.5px] text-slate-600">{ROLE_SUMMARY[r]}</span>)]]}
          />
        </div>
      </div>
      {editing && (
        <UserForm
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const saved = await run(() => api('users:save', input), editing === 'new' ? 'User added' : 'User saved')
            if (saved) {
              setEditing(null)
              await load()
              if (saved.id === me) await refresh()
            }
          }}
        />
      )}
    </div>
  )
}

function UserForm({ initial, onClose, onSave }: { initial: UserAdminView | null; onClose: () => void; onSave: (u: UserSaveInput) => void }) {
  const [username, setUsername] = useState(initial?.username ?? '')
  const [displayName, setDisplayName] = useState(initial?.displayName ?? '')
  const [role, setRole] = useState<Role>(initial?.role ?? 'BOOKKEEPER')
  const [pin, setPin] = useState('')
  const [removePin, setRemovePin] = useState(false)
  const pinError = pin && !PIN_PATTERN.test(pin) ? 'The PIN must be 4 to 6 digits' : undefined
  const submit = () => onSave({ ...(initial ? { id: initial.id } : {}), username: username.trim().toLowerCase(), displayName: displayName.trim(), role, ...(pin ? { pin } : removePin ? { pin: null } : {}) })
  return (
    <Modal
      title={initial ? `Edit user ${initial.displayName}` : 'New user'}
      width={460}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!username.trim() || !displayName.trim() || !!pinError} onClick={submit}>Save</button>
        </>
      }
    >
      <div className="space-y-3 p-3">
        <Field label="Name shown in the app and Audit Trail" required>
          <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Sam Taylor (Bookkeeper)" autoFocus />
        </Field>
        <Field label="Username" required hint="Lower-case letters, digits, dots, dashes or underscores">
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. sam.taylor" />
        </Field>
        <Field label="Role" info="userRole" hint={ROLE_SUMMARY[role]}>
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {USER_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label={initial?.hasPin ? 'New PIN (leave blank to keep the current PIN)' : 'PIN (optional, 4–6 digits)'} error={pinError}>
          <input className="input w-32 tracking-widest" type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setRemovePin(false) }} />
        </Field>
        {initial?.hasPin && (
          <label className="flex items-center gap-2 text-[12.5px]">
            <input type="checkbox" checked={removePin} disabled={!!pin} onChange={(e) => setRemovePin(e.target.checked)} /> Remove the PIN
          </label>
        )}
        <p className="text-[11.5px] text-slate-500">Training application: a PIN only stops casual switching between users on a shared computer. Do not use a real password or bank PIN.</p>
      </div>
    </Modal>
  )
}
