import { supabaseUrl, supabasePublishableKey } from "./config.js";
import { openSharedPlan } from "./shared-plan.js";

const get = (id) => document.getElementById(id);
const loginPanel = get("login-panel");
const loginForm = get("login-form");
const loginStatus = get("login-status");
const planner = get("planner");
const calendar = get("calendar-days");
const flights = get("flights");
const editor = get("day-editor");
const editorForm = get("editor-form");
const editorHeading = get("selected-date");
const editorContext = get("selected-context");
const activities = get("activities");
const hotel = get("hotel");
const booking = get("booking");
const notes = get("notes");
const availability = get("availability");
const saveButton = get("save-day");
const reloadButton = get("reload-day");
const storageStatus = get("storage-status");
const signOutButton = get("sign-out");
const shareButton = get("share-planner");
const shareDialog = get("share-dialog");
const shareLink = get("share-link");
const kindLabels = { weekday: "Other weekday", leave: "Work leave", weekend: "Weekend", holiday: "Holiday" };
const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const monthYearFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDateFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const fields = "day,kind,occasion,flight_time,plan,revision";
const dates = new Map();
const cells = new Map();
const drafts = new Map();
const conflicts = new Set();
const messages = new Map();
let supabase;
let sharedPlan;
let ownerId;
let selectedDate;
let saving = false;

function dateFromKey(day) {
  return new Date(day + "T00:00:00Z");
}

function flightTime(row) {
  return timeFormat.format(new Date(row.day + "T" + row.flight_time + "Z")).replace("AM", "a.m.").replace("PM", "p.m.");
}

function setStatus(element, text, error = false) {
  element.textContent = text;
  element.dataset.error = String(error);
}

function readPlan(plan) {
  return {
    availability: Object.hasOwn(kindLabels, plan?.availability) ? plan.availability : "",
    hotel: typeof plan?.hotel === "string" ? plan.hotel : "",
    booking: ["Booked", "To book"].includes(plan?.booking) ? plan.booking : "",
    notes: typeof plan?.notes === "string" ? plan.notes : "",
    activities: Array.isArray(plan?.activities) ? plan.activities.filter((activity) => activity && typeof activity.name === "string").map((activity) => ({
      time: typeof activity.time === "string" ? activity.time : "",
      name: activity.name,
    })) : [],
  };
}

function planFor(row) {
  return drafts.get(row.day) || readPlan(row.plan);
}

function describeDay(row, plan) {
  const kind = plan.availability || row.kind;
  const label = kind === "holiday" && !row.flight_time ? row.occasion || kindLabels[kind] : kindLabels[kind];
  return row.flight_time ? `${row.occasion} at ${flightTime(row)} · ${label}` : label;
}

function updateCell(day) {
  const row = dates.get(day);
  const cell = cells.get(day);
  const plan = planFor(row);
  const kind = plan.availability || row.kind;
  const summary = plan.activities.find((activity) => activity.name.trim())?.name.trim()
    || plan.hotel.trim() || plan.notes.trim() || plan.booking;
  cell.button.dataset.kind = row.flight_time ? "flight" : kind;
  cell.button.setAttribute("aria-pressed", String(day === selectedDate));
  cell.button.setAttribute("aria-label", [dayFormat.format(dateFromKey(day)), describeDay(row, plan), summary].filter(Boolean).join(", "));
  cell.status.textContent = row.flight_time ? "Flight" : kind === "weekday" ? "" : kindLabels[kind];
  cell.summary.textContent = summary;
  cell.dot.hidden = !summary;
}

function appendActivity(activity = { time: "", name: "" }) {
  const row = get("activity-row").content.firstElementChild.cloneNode(true);
  row.querySelector(".activity-time").value = activity.time;
  const name = row.querySelector(".activity-name");
  name.value = activity.name;
  activities.append(row);
  return name;
}

function showSaveStatus() {
  const conflicted = conflicts.has(selectedDate);
  const message = messages.get(selectedDate);
  saveButton.disabled = saving || conflicted || !drafts.has(selectedDate);
  signOutButton.disabled = saving;
  reloadButton.hidden = !conflicted;
  reloadButton.disabled = saving;
  const savedMessage = sharedPlan ? "Plans save in this browser." : "Plans are stored in Supabase.";
  setStatus(storageStatus, message?.text || (drafts.has(selectedDate) ? "Unsaved changes" : savedMessage), message?.error);
}

function selectDay(day, focusEditor = false) {
  const previous = selectedDate;
  selectedDate = day;
  const row = dates.get(day);
  const plan = planFor(row);
  editorHeading.textContent = dayFormat.format(dateFromKey(day));
  editorContext.textContent = describeDay(row, plan);
  hotel.value = plan.hotel;
  booking.value = plan.booking;
  notes.value = plan.notes;
  availability.value = plan.availability;
  activities.replaceChildren();
  if (plan.activities.length) {
    plan.activities.forEach(appendActivity);
  } else {
    appendActivity();
  }
  if (previous) updateCell(previous);
  updateCell(day);
  showSaveStatus();
  if (focusEditor) {
    editor.scrollIntoView({ block: "start" });
    editorHeading.focus({ preventScroll: true });
  }
}

function buildCalendar(rows) {
  dates.clear();
  cells.clear();
  calendar.replaceChildren();
  flights.replaceChildren();
  selectedDate = undefined;
  const first = dateFromKey(rows[0].day);
  const last = dateFromKey(rows.at(-1).day);
  const firstMonth = monthYearFormat.format(first);
  const lastMonth = monthYearFormat.format(last);
  get("trip-dates").textContent = firstMonth === lastMonth ? firstMonth : `${firstMonth} · ${lastMonth}`;
  const leading = (first.getUTCDay() + 6) % 7;
  for (let column = 0; column < leading; column += 1) {
    const gap = document.createElement("span");
    gap.setAttribute("aria-hidden", "true");
    calendar.append(gap);
  }
  for (const row of rows) {
    dates.set(row.day, row);
    const date = dateFromKey(row.day);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day";
    button.dataset.date = row.day;
    const time = document.createElement("time");
    time.dateTime = row.day;
    time.textContent = date.getUTCDate();
    if (date.getUTCMonth() !== first.getUTCMonth()) {
      const month = document.createElement("span");
      month.className = "month";
      month.textContent = " " + monthFormat.format(date);
      time.append(month);
    }
    const [status, summary, dot] = ["cell-status", "cell-plan", "cell-mark"].map((className) => {
      const span = document.createElement("span");
      span.className = className;
      span.setAttribute("aria-hidden", "true");
      return span;
    });
    button.append(time, status, summary, dot);
    cells.set(row.day, { button, status, summary, dot });
    calendar.append(button);
    updateCell(row.day);
    if (row.flight_time) {
      const flight = document.createElement("button");
      flight.type = "button";
      flight.className = "flight-card";
      flight.dataset.date = row.day;
      const label = document.createElement("strong");
      label.textContent = row.occasion;
      const flightDate = document.createElement("time");
      flightDate.dateTime = row.day + "T" + row.flight_time;
      flightDate.textContent = shortDateFormat.format(date) + " · " + flightTime(row);
      const text = document.createElement("span");
      text.append(label, flightDate);
      flight.append(text);
      flights.append(flight);
    }
  }
  flights.hidden = !flights.children.length;
}

function cacheDraft() {
  const plan = {
    availability: availability.value,
    hotel: hotel.value,
    booking: booking.value,
    notes: notes.value,
    activities: Array.from(activities.children, (row) => ({
      time: row.querySelector(".activity-time").value,
      name: row.querySelector(".activity-name").value,
    })).filter((entry) => entry.time || entry.name.trim()),
  };
  const current = dates.get(selectedDate);
  if (JSON.stringify(plan) === JSON.stringify(readPlan(current.plan))) {
    drafts.delete(selectedDate);
    conflicts.delete(selectedDate);
  } else {
    drafts.set(selectedDate, plan);
  }
  messages.delete(selectedDate);
  editorContext.textContent = describeDay(current, plan);
  updateCell(selectedDate);
  showSaveStatus();
}

async function saveDay(event) {
  event.preventDefault();
  const day = selectedDate;
  const draft = drafts.get(day);
  if (saving || conflicts.has(day) || !draft) return;
  saving = true;
  messages.set(day, { text: "Saving…" });
  showSaveStatus();
  try {
    const row = dates.get(day);
    const data = sharedPlan ? sharedPlan.save(row, draft) : await saveCloudDay(row, draft);
    if (!data) {
      conflicts.add(day);
      const change = sharedPlan ? "This day changed in another tab." : "This day changed on another device.";
      messages.set(day, { text: change + " Keep a copy of your draft before loading the saved version.", error: true });
      return;
    }
    dates.set(day, data);
    if (drafts.get(day) === draft) drafts.delete(day);
    const savedMessage = sharedPlan ? "Saved in this browser." : "Saved to Supabase.";
    messages.set(day, { text: drafts.has(day) ? "New changes still need to be saved." : savedMessage });
    updateCell(day);
  } catch {
    messages.set(day, { text: "Could not save. Your draft is still here. Try again.", error: true });
  } finally {
    saving = false;
    showSaveStatus();
  }
}

async function saveCloudDay(row, draft) {
  const { data, error } = await supabase.from("vacation_planner_days")
    .update({ plan: draft })
    .eq("owner_id", ownerId)
    .eq("day", row.day)
    .eq("revision", row.revision)
    .select(fields)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function loadCloudDay(day) {
  const { data, error } = await supabase.from("vacation_planner_days")
    .select(fields).eq("owner_id", ownerId).eq("day", day).single();
  if (error) throw error;
  return data;
}

async function reloadDay() {
  const day = selectedDate;
  if (saving || !conflicts.has(day) || !window.confirm("Discard this draft and load the saved version?")) return;
  saving = true;
  showSaveStatus();
  try {
    const data = sharedPlan ? sharedPlan.reload(dates.get(day)) : await loadCloudDay(day);
    dates.set(day, data);
    drafts.delete(day);
    conflicts.delete(day);
    messages.delete(day);
    updateCell(day);
    if (selectedDate === day) selectDay(day);
  } catch {
    messages.set(day, { text: "Could not load the saved version. Try again.", error: true });
  } finally {
    saving = false;
    showSaveStatus();
  }
}

function clearSession() {
  ownerId = undefined;
  selectedDate = undefined;
  dates.clear();
  cells.clear();
  drafts.clear();
  conflicts.clear();
  messages.clear();
  calendar.replaceChildren();
  flights.replaceChildren();
  activities.replaceChildren();
  editorForm.reset();
  planner.hidden = true;
  loginPanel.hidden = false;
}

async function openCalendar(user) {
  const { data, error } = await supabase.from("vacation_planner_days")
    .select(fields).eq("owner_id", user.id).order("day");
  if (error || !data?.length) {
    setStatus(loginStatus, error ? "Could not load your calendar. Try signing in again." : "Your calendar has not been set up yet.", true);
    return;
  }
  ownerId = user.id;
  displayCalendar(data);
}

function displayCalendar(rows) {
  buildCalendar(rows);
  selectDay(rows.find((row) => row.flight_time)?.day || rows[0].day);
  loginPanel.hidden = true;
  planner.hidden = false;
}

for (const container of [calendar, flights]) {
  container.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (button) selectDay(button.dataset.date, event.detail === 0 || matchMedia("(max-width: 900px)").matches);
  });
}
editorForm.addEventListener("submit", saveDay);
editorForm.addEventListener("input", cacheDraft);
reloadButton.addEventListener("click", reloadDay);
get("add-activity").addEventListener("click", () => appendActivity().focus());
activities.addEventListener("click", (event) => {
  const button = event.target.closest(".remove-activity");
  if (!button) return;
  const row = button.closest(".activity");
  const next = row.nextElementSibling || row.previousElementSibling;
  row.remove();
  const focusTarget = next ? next.querySelector(".activity-name") : appendActivity();
  focusTarget.focus();
  cacheDraft();
});
signOutButton.addEventListener("click", async () => {
  if (drafts.size && !window.confirm("Sign out and discard unsaved changes?")) return;
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    setStatus(storageStatus, "Could not sign out. Try again.", true);
  } else {
    clearSession();
    setStatus(loginStatus, "Signed out.");
  }
});
shareButton.addEventListener("click", () => {
  setStatus(get("share-status"), "");
  try {
    shareLink.value = sharedPlan.link(dates.values());
    shareLink.hidden = false;
    get("copy-link").disabled = false;
  } catch {
    shareLink.value = "";
    shareLink.hidden = true;
    get("copy-link").disabled = true;
    setStatus(get("share-status"), "Your saved plans are too large for one link.", true);
  }
  shareDialog.showModal();
});
get("copy-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shareLink.value);
    setStatus(get("share-status"), "Link copied.");
  } catch {
    shareLink.select();
    setStatus(get("share-status"), "Copy the selected link.");
  }
});
window.addEventListener("beforeunload", (event) => {
  if (!drafts.size) return;
  event.preventDefault();
  event.returnValue = "";
});

async function start() {
  const shareParams = new URLSearchParams(location.hash.slice(1));
  if (shareParams.has("plan")) {
    loginForm.hidden = true;
    try {
      sharedPlan = await openSharedPlan(shareParams.get("plan"));
      signOutButton.hidden = true;
      shareButton.hidden = false;
      displayCalendar(sharedPlan.rows);
    } catch {
      loginPanel.querySelector("p").textContent = "This calendar could not be opened.";
      setStatus(loginStatus, "Check that you have the full share link.", true);
    }
    return;
  }
  if (!supabaseUrl || !supabasePublishableKey) {
    loginForm.hidden = true;
    setStatus(loginStatus, "Supabase setup is pending.");
    return;
  }
  const signIn = loginForm.querySelector("button");
  signIn.disabled = true;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.93.0/+esm");
    supabase = createClient(supabaseUrl, supabasePublishableKey, {
      auth: { detectSessionInUrl: false, persistSession: false },
    });
    supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && ownerId) clearSession();
    });
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      signIn.disabled = true;
      setStatus(loginStatus, "Signing in…");
      const password = get("password");
      try {
        const result = await supabase.auth.signInWithPassword({ email: get("email").value.trim(), password: password.value });
        if (result.error) {
          setStatus(loginStatus, "Sign-in failed. Check your email and password and try again.", true);
          return;
        }
        password.value = "";
        await openCalendar(result.data.user);
      } catch {
        setStatus(loginStatus, "Could not connect to Supabase. Try again.", true);
      } finally {
        signIn.disabled = false;
      }
    });
  } catch {
    setStatus(loginStatus, "Could not connect to Supabase. Reload to try again.", true);
  } finally {
    signIn.disabled = !supabase;
  }
}

start();
