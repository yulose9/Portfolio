/**
 * Sign out of Seneca and remove what this browser keeps: the Firestore offline
 * copy (IndexedDB), the private working cache and per-account archives in
 * localStorage, and the remembered account. Signing out alone leaves all of
 * that readable to anyone with this browser profile.
 */
import { signOut } from "firebase/auth";
import { clearIndexedDbPersistence, terminate } from "firebase/firestore";
import { auth, db } from "./firebase";
import { flushPendingWrites, unsyncedDocumentCount } from "./dataLogger";
import { clearPrivateCache } from "../utils/privateCache";
import { forgetAccount } from "./rememberedAccount";

const within = <T,>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);

/** Saves what it can first. Returns how many documents still had unsaved edits. */
export async function removeSenecaFromDevice(): Promise<number> {
  await within(flushPendingWrites().catch(() => {}), 8000);
  const unsaved = unsyncedDocumentCount();
  await signOut(auth).catch(() => {});
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // Another open tab still holds the offline copy; it is cleared the next
    // time Seneca starts with no tab using it. The localStorage copy goes now.
  }
  clearPrivateCache(localStorage);
  forgetAccount();
  return unsaved;
}
