// Where a visit came from, shared by the browser and the server.
export const SOURCE_KEY = "chatfold:source";
const SOURCE = /^[a-z0-9-]{1,32}$/;

export function normaliseSource(value) {
  if (value === null || value === undefined || value === "") return "direct";
  const source = typeof value === "string" ? value.trim().toLowerCase() : "";
  return SOURCE.test(source) ? source : "other";
}

// utm_source or ref, remembered for this tab so checkout and unlock carry it.
export function currentSource() {
  const query = new URLSearchParams(location.search);
  const given = query.get("utm_source") ?? query.get("ref");
  try {
    const source = given === null ? normaliseSource(sessionStorage.getItem(SOURCE_KEY)) : normaliseSource(given);
    sessionStorage.setItem(SOURCE_KEY, source);
    return source;
  } catch {
    return normaliseSource(given);
  }
}
