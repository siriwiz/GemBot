import { PixelBanner } from "./pixel-banner";
import { useState } from "react";
import { Camera, Pencil, Save, UserRound } from "lucide-react";
import { prepareAvatar } from "../lib/avatar";
import { Button, Dialog, Status } from "./visuals";

export function UserAvatar({ profile, className = "" }) {
  return <span className={"user-avatar " + (profile.avatar ? "has-picture " : "") + className} aria-hidden="true">
    {profile.avatar ? <img src={profile.avatar} alt="" /> : profile.name === "You" ? <UserRound size={17} /> : Array.from(profile.name)[0]?.toLocaleUpperCase()}
  </span>;
}

export function UserProfileDialog({ profile, close, save }) {
  const [draft, setDraft] = useState(profile);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const patch = values => setDraft(current => ({ ...current, ...values }));

  async function upload(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    setNotice(null);
    setBusy(true);
    try { patch({ avatar: await prepareAvatar(file) }); }
    catch (error) { setNotice({ error: true, text: error.message }); }
    finally { setBusy(false); }
  }

  return <Dialog title="Edit your profile" close={close} className="user-editor-dialog">
    <form className="dialog-form" onSubmit={event => { event.preventDefault(); if (!busy && draft.name.trim()) save(draft); }}>
      <div className="user-profile-hero">
        <PixelBanner color="blue" />
        <div className="user-profile-identity">
          <UserAvatar profile={draft} className="user-avatar-large" />
          <div>
            <h2>{draft.name.trim() || "Your name"}</h2>
            {draft.handle && <p>@{draft.handle.replace(/^@/, "")}</p>}
          </div>
        </div>
        <div className="action-row user-profile-photo-actions">
          <label className="button secondary profile-upload-button"><Camera size={16} />{busy ? "Preparing…" : draft.avatar ? "Change photo" : "Upload photo"}
            <input type="file" aria-label="Upload profile photo" disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={upload} />
          </label>
          {draft.avatar && <Button disabled={busy} onClick={() => patch({ avatar: "" })}>Remove</Button>}
        </div>
      </div>
      <div className="user-profile-fields">
        <label>Display name<input required autoFocus maxLength={60} value={draft.name} onChange={event => patch({ name: event.target.value })} /></label>
        <label>Username<input placeholder="your-handle" maxLength={32} value={draft.handle} onChange={event => patch({ handle: event.target.value })} /></label>
        <label className="user-profile-bio">Bio<textarea aria-label="Bio" maxLength={240} rows={3} placeholder="A little about you" value={draft.bio} onChange={event => patch({ bio: event.target.value })} /></label>
      </div>
      <Status message={notice} />
      <div className="dialog-actions"><div className="push" /><Button onClick={close}>Cancel</Button><Button type="submit" variant="primary" disabled={busy || !draft.name.trim()}><Save size={16} /> Save profile</Button></div>
    </form>
  </Dialog>;
}

export function ProfileSettingsRow({ profile, edit }) {
  return <div className="setting-row user-profile-settings">
    <UserAvatar profile={profile} />
    <div><h2>{profile.name}</h2>{profile.handle && <p>@{profile.handle}</p>}{profile.bio && <p>{profile.bio}</p>}</div>
    <Button onClick={edit}><Pencil size={15} /> Edit profile</Button>
  </div>;
}
