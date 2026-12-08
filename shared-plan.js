const dayMs = 86_400_000;
const maxDays = 93;

function dateAt(start, offset) {
  return new Date(start.valueOf() + offset * dayMs);
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function labels(entries, length, size) {
  if (!Array.isArray(entries)) throw new Error("Invalid calendar labels");
  const result = new Map();
  for (const entry of entries) {
    if (!Array.isArray(entry) || entry.length !== size) throw new Error("Invalid calendar entry");
    const [offset, label, time] = entry;
    if (!Number.isInteger(offset) || offset < 0 || offset >= length
      || typeof label !== "string" || !label.trim() || label.length > 100
      || (size === 3 && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) {
      throw new Error("Invalid calendar label");
    }
    result.set(offset, { label, time });
  }
  return result;
}

function isPlan(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readStoredRows(storageKey) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return isPlan(stored) ? stored : {};
  } catch {
    return {};
  }
}

export async function openSharedPlan(encoded) {
  if (!/^[A-Za-z0-9_-]{1,12000}$/.test(encoded)) throw new Error("Invalid share link");
  const bytes = Uint8Array.from(atob(encoded.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint = Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const storageKey = "vacation-planner-copy-" + fingerprint;
  const config = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (config?.version !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(config.start)
    || !Number.isInteger(config.length) || config.length < 1 || config.length > maxDays
    || !Array.isArray(config.leave) || !config.leave.every((day) => Number.isInteger(day) && day >= 0 && day < config.length)) {
    throw new Error("Invalid calendar dates");
  }
  const start = new Date(config.start + "T00:00:00Z");
  if (dateKey(start) !== config.start) throw new Error("Invalid start date");
  const leave = new Set(config.leave);
  const holidays = labels(config.holidays, config.length, 2);
  const flights = labels(config.flights, config.length, 3);
  const initialPlans = isPlan(config.plans) ? config.plans : {};
  const stored = readStoredRows(storageKey);
  const rows = Array.from({ length: config.length }, (_, index) => {
    const date = dateAt(start, index);
    const day = dateKey(date);
    const holiday = holidays.get(index);
    const flight = flights.get(index);
    let kind = "weekday";
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) kind = "weekend";
    if (leave.has(index)) kind = "leave";
    if (holiday) kind = "holiday";
    return {
      day,
      kind,
      occasion: flight?.label || holiday?.label || null,
      flight_time: flight ? flight.time + ":00" : null,
      plan: stored[day]?.plan || initialPlans[day] || {},
      revision: stored[day]?.revision || 0,
    };
  });

  return {
    rows,
    save(row, plan) {
      const latest = readStoredRows(storageKey);
      const revision = latest[row.day]?.revision || 0;
      if (revision !== row.revision) return null;
      const saved = { ...row, plan, revision: revision + 1 };
      latest[row.day] = { plan, revision: saved.revision };
      localStorage.setItem(storageKey, JSON.stringify(latest));
      return saved;
    },
    reload(row) {
      const storedRow = readStoredRows(storageKey)[row.day];
      return { ...row, plan: storedRow?.plan || initialPlans[row.day] || {}, revision: storedRow?.revision || 0 };
    },
    link(savedRows) {
      const plans = Object.fromEntries([...savedRows].filter((row) => Object.keys(row.plan).length).map((row) => [row.day, row.plan]));
      const bytes = new TextEncoder().encode(JSON.stringify({ ...config, plans }));
      const encoded = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
        .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
      if (encoded.length > 12000) throw new Error("Share link is too long");
      const url = new URL(location.href);
      url.hash = "plan=" + encoded;
      return url.href;
    },
  };
}
