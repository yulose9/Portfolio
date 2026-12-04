"use client";
import React, { useState } from "react";
import Sheet from "@/components/seneca/Sheet";
import { removeSenecaFromDevice } from "@/lib/seneca/services/deviceData";
import { unsyncedDocumentCount } from "@/lib/seneca/services/dataLogger";

/** Sign out of Seneca on this browser and remove its saved copy. */
export default function DeviceSignOut() {
  const [open, setOpen] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ask = () => { setUnsynced(unsyncedDocumentCount()); setError(""); setOpen(true); };
  const confirm = async () => {
    setBusy(true);
    try {
      await removeSenecaFromDevice();
      window.location.reload();
    } catch {
      setBusy(false);
      setError("Couldn't finish signing out. Close other Seneca tabs, then try again.");
    }
  };

  return (
    <>
      <button type="button" className="sn-btn sn-btn-outline" data-sound="select" onClick={ask}>Sign out of this device</button>
      <Sheet open={open} onClose={() => !busy && setOpen(false)} label="Sign out of this device" className="sn-sheet" zIndex={80}>
        <div className="sn-sheet-head"><h2>Sign out of this device?</h2></div>
        <div className="sn-sheet-body">
          <p>Seneca signs out here and removes the copy this browser keeps for offline use. Everything already saved stays in your account.</p>
          {unsynced > 0 && <p role="alert" className="mt-2 text-ink">{unsynced === 1 ? "One record has" : `${unsynced} records have`} changes this device hasn&apos;t saved yet. Seneca tries to save them first; anything it can&apos;t save is lost.</p>}
          {error && <p role="alert" className="mt-2 text-ink">{error}</p>}
        </div>
        <div className="sn-sheet-foot">
          <button className="sn-btn sn-btn-outline" disabled={busy} onClick={() => setOpen(false)}>Stay signed in</button>
          <button className="sn-btn sn-btn-primary" data-sound="none" disabled={busy} onClick={confirm}>{busy ? "Signing out…" : "Sign out and remove"}</button>
        </div>
      </Sheet>
    </>
  );
}
