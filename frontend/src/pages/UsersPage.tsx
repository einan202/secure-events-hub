import { useEffect, useState } from "react";
import { createUser, deleteUser, getUsers, resetPassword, updateUser } from "../services/api";
import Avatar from "../components/Avatar";
import { KeyIcon, PlusIcon, TrashIcon } from "../components/Icons";
import { User } from "../types";
import { useAuth } from "../hooks/useAuth";

export default function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");
  // The user whose deletion is waiting for a second click. Only one at a time.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const reload = () => getUsers().then(setUsers).catch((err: Error) => setError(err.message));

  useEffect(() => {
    reload();
  }, []);

  // The user whose reset is waiting for a second click. Only one row asks for something at a time.
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const askReset = (id: string | null) => {
    setResettingId(id);
    setConfirmingId(null);
    setError("");
    setNotice("");
  };

  const handleReset = async (target: User) => {
    askReset(null);
    try {
      await resetPassword(target.id);
      setNotice(`${target.email} will be asked to choose a new password at the next sign-in.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const [showForm, setShowForm] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("analyst");

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await createUser({ email: newEmail, password: newPassword, role: newRole });
      setNewEmail("");
      setNewPassword("");
      setNewRole("analyst");
      setShowForm(false);
    } catch (err) {
      setError((err as Error).message);
    }
    // Re-read in every case: after a timeout the user may or may not exist.
    await reload();
  };

  const handleUpdate = async (id: string, changes: { role?: string; status?: string }) => {
    setError("");
    try {
      await updateUser(id, changes);
    } catch (err) {
      setError((err as Error).message);
    }
    await reload();
  };

  const handleDelete = async (id: string) => {
    setConfirmingId(null);
    setError("");
    try {
      await deleteUser(id);
    } catch (err) {
      setError((err as Error).message);
    }
    await reload();
  };

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">User Management</h1>
          <p className="page-subtitle">Add people, choose their role and control who can sign in.</p>
        </div>
        <button className={showForm ? "btn" : "btn btn-primary"} onClick={() => setShowForm(!showForm)}>
          {!showForm && <PlusIcon />}
          {showForm ? "Cancel" : "Add User"}
        </button>
      </header>

      {error && <p role="alert" className="alert">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}

      {showForm && (
        <section className="panel form-panel">
          <h2 className="form-panel-title">New user</h2>
          <form className="form-grid" onSubmit={handleAddUser}>
            <label className="field">
              <span className="field-label">Email</span>
              <input
                className="input"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="user@penguwave.io"
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Temporary password</span>
              <input
                className="input"
                type="password"
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="password"
                required
              />
              <small className="field-hint">
                At least 8 characters with lowercase, uppercase, number and special character.
              </small>
            </label>
            <label className="field">
              <span className="field-label">Role</span>
              <select className="input" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
                <option value="admin">Admin</option>
                <option value="analyst">Analyst</option>
                <option value="viewer">Viewer</option>
              </select>
            </label>
            <button type="submit" className="btn btn-primary">
              Create User
            </button>
          </form>
        </section>
      )}

      <section className="panel">
        {users.length === 0 ? (
          <div className="empty">No users.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th className="cell-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="user-cell">
                        <Avatar email={user.email} role={user.role} />
                        <span className="cell-title">{user.email}</span>
                      </div>
                    </td>
                    <td>
                      <select
                        className="select-sm"
                        aria-label={`Role of ${user.email}`}
                        value={user.role}
                        onChange={(e) => handleUpdate(user.id, { role: e.target.value })}
                      >
                        <option value="admin">Admin</option>
                        <option value="analyst">Analyst</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                    <td>
                      <div className="status-cell">
                        <span className={`pill pill-${user.status}`}>
                          {user.status === "active" ? "Active" : "Disabled"}
                        </span>
                        <button
                          className="btn btn-sm"
                          onClick={() =>
                            handleUpdate(user.id, { status: user.status === "active" ? "disabled" : "active" })
                          }
                        >
                          {user.status === "active" ? "Disable" : "Enable"}
                        </button>
                      </div>
                    </td>
                    <td className="cell-actions">
                      {resettingId === user.id ? (
                        <span className="confirm confirm-reset" role="group" aria-label={`Confirm resetting ${user.email}`}>
                          <span>Require a new password?</span>
                          <button className="btn btn-sm btn-primary" onClick={() => handleReset(user)}>
                            Yes, reset
                          </button>
                          <button className="btn btn-sm" onClick={() => askReset(null)} autoFocus>
                            Cancel
                          </button>
                        </span>
                      ) : confirmingId === user.id ? (
                        <span className="confirm" role="group" aria-label={`Confirm deleting ${user.email}`}>
                          <span>Delete this user?</span>
                          <button className="btn btn-sm btn-danger" onClick={() => handleDelete(user.id)}>
                            Yes, delete
                          </button>
                          <button className="btn btn-sm" onClick={() => setConfirmingId(null)} autoFocus>
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <span className="row-actions">
                          {/* Not for yourself: it would only sign you out. */}
                          {user.id !== me?.id && (
                            <button
                              className="btn btn-sm btn-quiet"
                              title="Sign the user out and require a new password at the next sign-in"
                              aria-label={`Reset password of ${user.email}`}
                              onClick={() => askReset(user.id)}
                            >
                              <KeyIcon />
                              Reset password
                            </button>
                          )}
                          <button
                            className="btn btn-sm btn-quiet-danger"
                            aria-label={`Delete ${user.email}`}
                            onClick={() => {
                              askReset(null);
                              setConfirmingId(user.id);
                            }}
                          >
                            <TrashIcon />
                            Delete
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
