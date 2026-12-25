import React, { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import type { CurrentUser } from "../components/AuthGate";

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "That didn't work. Try again.");

export const TeamView: React.FC<{ user: CurrentUser; onChanged: (msg?: string) => void }> = ({ user, onChanged }) => {
  const isAdmin = user.role === "admin";
  const [users, setUsers] = useState<CurrentUser[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [addError, setAddError] = useState<string | null>(null);
  const [outboxId, setOutboxId] = useState<number | null>(null);

  function load() {
    if (isAdmin) api("/api/users").then(setUsers);
  }
  useEffect(load, [isAdmin]);

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);
    setOutboxId(null);
    try {
      const res = await api("/api/users", { method: "POST", body: JSON.stringify({ name, email, role }) });
      if (res?.outbox_id) setOutboxId(res.outbox_id);
      onChanged(res?.email_sent ? `Added ${name} and emailed them a sign-in link.` : `Added ${name}. Open the sign-in link below to share with them.`);
      setName("");
      setEmail("");
      setRole("member");
      load();
    } catch (err) {
      setAddError(errorText(err));
    }
  }

  async function removeUser(target: CurrentUser) {
    await api(`/api/users/${target.id}`, { method: "DELETE" });
    onChanged(`Removed ${target.name}.`);
    load();
  }


  return (
    <div className="tm-page">
      {isAdmin && (
        <>
          <div className="kd-card tm-card">
            <div className="kd-head">
              <div className="kd-title">Team</div>
              <div className="kd-sub">Admins can also reopen locked periods and manage this list.</div>
            </div>
            <table className="st-aging">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="strong">{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.role === "admin" ? "Admin" : "Member"}</td>
                    <td className="num">
                      {u.id !== user.id && (
                        <button type="button" className="tm-remove" onClick={() => removeUser(u)}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form className="kd-card tm-card au-form" onSubmit={addUser}>
            <div className="kd-head">
              <div className="kd-title">Add Team Member</div>
              <div className="kd-sub">Add a teammate to this entity. Kira will generate a passwordless sign-in link for them.</div>
            </div>
            <div className="tm-fields">
              <label>
                Name
                <input required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Email
                <input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label>
                Role
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
            </div>
            {addError && <div className="au-error" role="alert">{addError}</div>}
            {outboxId && (
              <div className="kd-sub" style={{ marginBottom: 10 }}>
                Demo Outbox sign-in link ready:{" "}
                <a href={`/api/auth/outbox/${outboxId}`} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
                  Open sign-in email
                </a>
              </div>
            )}
            <button type="submit" className="au-primary tm-submit">
              Add Team Member
            </button>
          </form>
        </>
      )}

      {!isAdmin && (
        <div className="kd-card tm-card">
          <div className="kd-head">
            <div className="kd-title">Team</div>
            <div className="kd-sub">Only an admin can add or remove team members.</div>
          </div>
        </div>
      )}

    </div>
  );
};
