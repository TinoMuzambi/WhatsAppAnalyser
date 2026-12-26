// Tells an already open Chatfold tab that a purchase was just confirmed.
// Only a timestamp is stored: no chat, email or payment reference.
export const UNLOCK_KEY = "chatfold:unlocked";

export function announceUnlock() {
  try { localStorage.setItem(UNLOCK_KEY, String(Date.now())); } catch { /* Storage can be blocked; focus still picks it up. */ }
}

export function watchUnlock(check) {
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  window.addEventListener("storage", event => { if (event.key === UNLOCK_KEY) check(); });
}
