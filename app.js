"use strict";

const STORAGE_KEY = "habit-tracker.v1";
const THEME_KEY = "habit-tracker.theme";

const $ = sel => document.querySelector(sel);

const HABIT_EMOJIS = ["💧", "🏃", "📚", "🧘", "🥗", "💤", "✍️", "🎸", "🚶", "💪", "🎯", "🍎", "🧹", "💻", "💊", "🙏", "🪥", "☀️", "🧠", "💶"];
const HABIT_COLORS = ["#e11d48", "#4f6df5", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
const WD_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const PRESETS = [
  { emoji: "💧", color: "#4f6df5", name: "Пить воду", sched: "daily" },
  { emoji: "🏃", color: "#10b981", name: "Зарядка", sched: "daily" },
  { emoji: "📚", color: "#f59e0b", name: "Читать 20 минут", sched: "daily" },
  { emoji: "🚶", color: "#8b5cf6", name: "Прогулка", sched: "times", times: 3 },
];

let state = { habits: [], checks: {} };
let histRange = "week";
let editor = null;
let noteCtx = null;

/* ---------- даты ---------- */

function pad2(n) { return String(n).padStart(2, "0"); }
function dISO(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function todayISO() { return dISO(new Date()); }
function parseISO(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return dISO(d); }
function weekdayMon(iso) { const wd = parseISO(iso).getDay(); return wd === 0 ? 7 : wd; }
function mondayOf(iso) { return addDays(iso, 1 - weekdayMon(iso)); }
function humanDate(iso) {
  const d = parseISO(iso);
  const months = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const wdNames = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  return wdNames[d.getDay()] + ", " + d.getDate() + " " + months[d.getMonth()];
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- хранилище ---------- */

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Array.isArray(p.habits)) {
        state.habits = p.habits;
        state.checks = p.checks && typeof p.checks === "object" ? p.checks : {};
      }
    }
  } catch (e) { /* ignore */ }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) { toast("Не удалось сохранить данные"); }
}

/* ---------- тема ---------- */

function initTheme() {
  let t = null;
  try { t = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
  if (!t) t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = t;
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
}

/* ---------- расписания и стрики ---------- */

function habitById(id) { return state.habits.find(h => h.id === id); }

function isScheduled(h, iso) {
  if (h.sched === "days") return Array.isArray(h.days) && h.days.includes(weekdayMon(iso));
  return true;
}

function isDone(h, iso) {
  const rec = state.checks[h.id] && state.checks[h.id][iso];
  return !!(rec && rec.done);
}

function toggleCheck(h, iso) {
  if (!state.checks[h.id]) state.checks[h.id] = {};
  const rec = state.checks[h.id][iso];
  if (rec && rec.done) {
    rec.done = false;
  } else if (rec) {
    rec.done = true;
  } else {
    state.checks[h.id][iso] = { done: true, note: "" };
  }
  save();
}

function weekCount(h, mondayIso) {
  let n = 0;
  for (let i = 0; i < 7; i++) if (isDone(h, addDays(mondayIso, i))) n++;
  return n;
}

function weekMet(h, mondayIso) {
  if (h.sched !== "times") return null;
  return weekCount(h, mondayIso) >= (h.times || 1);
}

function currentStreak(h, today) {
  if (h.sched === "times") {
    let streak = 0;
    let mon = mondayOf(today);
    if (!weekMet(h, mon)) mon = addDays(mon, -7);
    while (weekMet(h, mon)) {
      streak++;
      mon = addDays(mon, -7);
      if (streak > 520) break;
    }
    return streak;
  }
  let streak = 0;
  let iso = today;
  if (isScheduled(h, iso) && !isDone(h, iso)) iso = addDays(iso, -1);
  while (streak < 730) {
    if (!isScheduled(h, iso)) { iso = addDays(iso, -1); continue; }
    if (isDone(h, iso)) { streak++; iso = addDays(iso, -1); } else break;
  }
  return streak;
}

function bestStreak(h) {
  const today = todayISO();
  let best = 0, cur = 0;
  let iso = h.createdAt || today;
  if (h.sched === "times") {
    let mon = mondayOf(iso);
    const lastMon = mondayOf(today);
    while (mon <= lastMon) {
      if (weekMet(h, mon)) { cur++; best = Math.max(best, cur); } else cur = 0;
      mon = addDays(mon, 7);
    }
    return best;
  }
  while (iso <= today && best < 730) {
    if (isScheduled(h, iso)) {
      if (isDone(h, iso)) { cur++; best = Math.max(best, cur); } else cur = 0;
    }
    iso = addDays(iso, 1);
  }
  return best;
}

function schedLabel(h) {
  if (h.sched === "daily") return "каждый день";
  if (h.sched === "days") return (h.days || []).map(d => WD_SHORT[d - 1]).join(", ") || "дни не выбраны";
  return (h.times || 1) + " раз в неделю";
}

function done30(h) {
  const today = todayISO();
  let sched = 0, done = 0;
  for (let i = 0; i < 30; i++) {
    const iso = addDays(today, -i);
    if (h.sched === "times") {
      sched = (h.times || 1) / 7 * 30;
      if (isDone(h, iso)) done++;
    } else if (isScheduled(h, iso)) {
      sched++;
      if (isDone(h, iso)) done++;
    }
  }
  return sched > 0 ? Math.min(100, Math.round(done / sched * 100)) : 0;
}

/* ---------- сегодня ---------- */

function activeHabits() { return state.habits.filter(h => !h.archived); }

function renderToday() {
  const list = $("#todayList");
  const habits = activeHabits();
  const today = todayISO();

  let due = 0, done = 0;
  const rows = [];
  for (const h of habits) {
    const scheduled = h.sched === "times" ? true : isScheduled(h, today);
    const doneToday = isDone(h, today);
    if (scheduled) due++;
    if (doneToday) done++;
    rows.push({ h, scheduled, doneToday });
  }

  const pct = due ? Math.round(done / due * 100) : 0;
  $("#dayRing").style.setProperty("--p", pct);
  $("#ringNum").textContent = done + "/" + due;

  $("#summaryText").innerHTML = !habits.length
    ? "Добавьте первую привычку — кнопка <b>+</b> внизу справа. Начните с одной: лучше одна, но каждый день."
    : due === 0
      ? "Сегодня по расписанию ничего нет — день передышки. Восстанавливайтесь."
      : done === due
        ? "<b>Все привычки на сегодня закрыты.</b> Серия держится — так формируется автоматизм."
        : done === 0
          ? "Осталось <b>" + (due - done) + "</b> из " + due + ". Начните с самой лёгкой — первый тап самый трудный."
          : "Выполнено <b>" + done + "</b> из " + due + ". До полного дня — " + (due - done) + ".";

  if (!habits.length) {
    list.innerHTML = `
      <div class="card">
        <div class="empty">
          <div class="empty__icon">🌱</div>
          <p class="empty__title">Начните с малого</p>
          <p class="empty__text">Привычка закрепляется в среднем за 66 дней регулярных повторений. Один тап в день — и цепочка растёт.</p>
        </div>
        ${PRESETS.map((p, i) => `
          <button type="button" class="preset" data-preset="${i}">
            <span>${p.emoji}</span>
            <span>${escapeHtml(p.name)}<small>${p.sched === "times" ? p.times + " раза в неделю" : "каждый день"}</small></span>
          </button>
        `).join("")}
      </div>
    `;
    list.querySelectorAll(".preset").forEach(btn => {
      btn.addEventListener("click", () => {
        const p = PRESETS[Number(btn.dataset.preset)];
        addHabit(p);
        toast("Добавлено: " + p.name);
      });
    });
    return;
  }

  list.innerHTML = rows.map(({ h, scheduled, doneToday }) => {
    const streak = currentStreak(h, today);
    const note = state.checks[h.id] && state.checks[h.id][today] && state.checks[h.id][today].note;
    return `
      <div class="habit-row${doneToday ? " is-done" : ""}${scheduled ? "" : " is-rest"}" data-id="${h.id}">
        <div class="habit-row__emoji">${h.emoji}</div>
        <div class="habit-row__body">
          <div class="habit-row__name">${escapeHtml(h.name)}</div>
          <div class="habit-row__meta">
            ${streak > 0 ? `<span class="flame">🔥 ${streak}</span>` : `<span>${schedLabel(h)}</span>`}
            ${streak > 0 ? `<span>${schedLabel(h)}</span>` : ""}
            ${h.sched === "times" ? `<span>на неделе ${weekCount(h, mondayOf(today))}/${h.times || 1}</span>` : ""}
            ${!scheduled ? "<span>сегодня не по плану</span>" : ""}
          </div>
          ${note ? `<div class="habit-row__note">📝 ${escapeHtml(note)}</div>` : ""}
        </div>
        <button type="button" class="note-btn${note ? " has-note" : ""}" data-note="${h.id}" aria-label="Заметка">📝</button>
        <button type="button" class="check-btn${doneToday ? " is-done" : ""}" data-check="${h.id}" aria-label="Отметить">${doneToday ? "✓" : ""}</button>
      </div>
    `;
  }).join("");

  list.querySelectorAll("[data-check]").forEach(btn => {
    btn.addEventListener("click", () => {
      const h = habitById(btn.dataset.check);
      if (!h) return;
      toggleCheck(h, today);
      renderToday();
      if (isDone(h, today)) {
        const s = currentStreak(h, today);
        toast(s > 1 ? "🔥 Серия: " + s + " дней" : "Отмечено — день закрыт");
      }
    });
  });
  list.querySelectorAll("[data-note]").forEach(btn => {
    btn.addEventListener("click", () => openNote(btn.dataset.note, today));
  });
}

/* ---------- управление привычками ---------- */

function renderHabits() {
  const list = $("#habitsList");
  const habits = activeHabits();
  const archived = state.habits.filter(h => h.archived);
  const today = todayISO();

  if (!habits.length && !archived.length) {
    list.innerHTML = `
      <div class="card">
        <div class="empty">
          <div class="empty__icon">🎯</div>
          <p class="empty__title">Привычек пока нет</p>
          <p class="empty__text">Нажмите «+», чтобы добавить первую. Расписание настраивается: каждый день, выбранные дни или N раз в неделю.</p>
        </div>
      </div>
    `;
  } else {
    list.innerHTML = habits.map(h => `
      <div class="card habit-manage" data-id="${h.id}">
        <div class="habit-row__emoji" style="background:${h.color}22">${h.emoji}</div>
        <div class="habit-manage__body">
          <div class="habit-row__name"><span class="habit-color-dot" style="background:${h.color}"></span>${escapeHtml(h.name)}</div>
          <div class="habit-row__meta">
            <span>${schedLabel(h)}</span>
            <span class="flame">🔥 ${currentStreak(h, today)}</span>
            <span>рекорд ${bestStreak(h)}</span>
            <span>30 дней: ${done30(h)}%</span>
          </div>
        </div>
        <div class="manage-btns">
          <button type="button" class="mini-btn" data-edit="${h.id}" aria-label="Изменить">✏️</button>
          <button type="button" class="mini-btn" data-archive="${h.id}" aria-label="В архив">📦</button>
        </div>
      </div>
    `).join("");

    list.querySelectorAll("[data-edit]").forEach(btn => {
      btn.addEventListener("click", () => openEditor(habitById(btn.dataset.edit)));
    });
    list.querySelectorAll("[data-archive]").forEach(btn => {
      btn.addEventListener("click", () => {
        const h = habitById(btn.dataset.archive);
        h.archived = true;
        save();
        renderHabits();
        renderToday();
        toast("В архиве: " + h.name);
      });
    });
  }

  $("#archivedBlock").classList.toggle("hidden", !archived.length);
  if (archived.length) {
    $("#archivedList").innerHTML = archived.map(h => `
      <div class="habit-manage" data-id="${h.id}" style="padding:10px 0;border-bottom:1px solid var(--border)">
        <div class="habit-row__emoji">${h.emoji}</div>
        <div class="habit-manage__body">
          <div class="habit-row__name">${escapeHtml(h.name)}</div>
          <div class="habit-row__meta"><span>в архиве</span></div>
        </div>
        <div class="manage-btns">
          <button type="button" class="mini-btn" data-restore="${h.id}" aria-label="Вернуть">↩️</button>
        </div>
      </div>
    `).join("");
    $("#archivedList").querySelectorAll("[data-restore]").forEach(btn => {
      btn.addEventListener("click", () => {
        const h = habitById(btn.dataset.restore);
        h.archived = false;
        save();
        renderHabits();
        renderToday();
        toast("Вернули: " + h.name);
      });
    });
  }
}

/* ---------- история ---------- */

function renderHistory() {
  const body = $("#histBody");
  const habits = activeHabits();
  const today = todayISO();

  document.querySelectorAll("#histRange .chip").forEach(ch =>
    ch.classList.toggle("is-active", ch.dataset.range === histRange));

  if (!habits.length) {
    body.innerHTML = `
      <div class="card">
        <div class="empty">
          <div class="empty__icon">📅</div>
          <p class="empty__title">История появится здесь</p>
          <p class="empty__text">Добавьте привычки и отмечайте дни — сетка заполнится зеленым.</p>
        </div>
      </div>
    `;
    return;
  }

  const days = histRange === "week"
    ? (() => { const mon = mondayOf(today); return Array.from({ length: 7 }, (_, i) => addDays(mon, i)); })()
    : (() => {
        const d = parseISO(today);
        const first = dISO(new Date(d.getFullYear(), d.getMonth(), 1));
        const last = dISO(new Date(d.getFullYear(), d.getMonth() + 1, 0));
        const out = [];
        for (let iso = first; iso <= last; iso = addDays(iso, 1)) out.push(iso);
        return out;
      })();

  body.innerHTML = habits.map(h => {
    const cells = days.map(iso => {
      const cls = ["day-cell"];
      if (isDone(h, iso)) cls.push("is-done");
      else if (iso < today && h.sched !== "times" && isScheduled(h, iso)) cls.push("is-miss");
      if (iso === today) cls.push("is-today");
      return `<div class="${cls.join(" ")}" title="${iso}">${parseISO(iso).getDate()}</div>`;
    }).join("");
    const wdRow = histRange === "week"
      ? `<div class="weekdays">${WD_SHORT.map(w => `<div class="wd">${w}</div>`).join("")}</div>`
      : `<div class="weekdays">${Array.from({ length: parseISO(days[0]).getDay() === 0 ? 7 : parseISO(days[0]).getDay() - 1 }, () => `<div class="wd"></div>`).join("")}</div>`;
    const stats = `
      <div class="stat-row">
        <span class="stat-pill">🔥 серия <b>${currentStreak(h, today)}</b></span>
        <span class="stat-pill">рекорд <b>${bestStreak(h)}</b></span>
        <span class="stat-pill">30 дней <b>${done30(h)}%</b></span>
        <span class="stat-pill">всего <b>${totalDone(h)}</b></span>
      </div>
    `;
    return `
      <div class="card">
        <h2 class="card__title">${h.emoji} ${escapeHtml(h.name)}</h2>
        <p class="card__sub">${schedLabel(h)}</p>
        <div class="weekdays-wrap">
          ${wdRow}
          <div class="weekdays" style="margin-top:2px">${cells}</div>
        </div>
        ${stats}
      </div>
    `;
  }).join("");
}

function totalDone(h) {
  const recs = state.checks[h.id] || {};
  return Object.values(recs).filter(r => r.done).length;
}

/* ---------- редактор привычки ---------- */

function openEditor(h) {
  editor = h ? JSON.parse(JSON.stringify(h)) : {
    id: "h" + Date.now(),
    name: "", emoji: HABIT_EMOJIS[0], color: HABIT_COLORS[0],
    sched: "daily", days: [], times: 3,
    archived: false, createdAt: todayISO(),
  };
  $("#habitSheetTitle").textContent = h ? "Изменить привычку" : "Новая привычка";
  $("#habitName").value = editor.name;
  renderEmojiGrid();
  renderColorRow();
  syncEditorChips();
  $("#habitDelete").classList.toggle("hidden", !h);
  $("#sheetBack").classList.remove("hidden");
  $("#habitSheet").classList.remove("hidden");
  setTimeout(() => $("#habitName").focus(), 200);
}

function closeEditor() {
  editor = null;
  $("#sheetBack").classList.add("hidden");
  $("#habitSheet").classList.add("hidden");
}

function renderEmojiGrid() {
  $("#emojiGrid").innerHTML = HABIT_EMOJIS.map(e => `
    <button type="button" class="emoji-cell${e === editor.emoji ? " is-active" : ""}" data-emoji="${e}">${e}</button>
  `).join("");
  $("#emojiGrid").querySelectorAll(".emoji-cell").forEach(btn => {
    btn.addEventListener("click", () => {
      editor.emoji = btn.dataset.emoji;
      renderEmojiGrid();
    });
  });
}

function renderColorRow() {
  $("#colorRow").innerHTML = HABIT_COLORS.map(c => `
    <button type="button" class="color-dot${c === editor.color ? " is-active" : ""}" data-color="${c}" style="background:${c}" aria-label="${c}"></button>
  `).join("");
  $("#colorRow").querySelectorAll(".color-dot").forEach(btn => {
    btn.addEventListener("click", () => {
      editor.color = btn.dataset.color;
      renderColorRow();
    });
  });
}

function syncEditorChips() {
  document.querySelectorAll("#schedChips .chip").forEach(ch =>
    ch.classList.toggle("is-active", ch.dataset.sched === editor.sched));
  $("#daysField").classList.toggle("hidden", editor.sched !== "days");
  $("#timesField").classList.toggle("hidden", editor.sched !== "times");
  document.querySelectorAll("#daysChips .chip").forEach(ch =>
    ch.classList.toggle("is-active", (editor.days || []).includes(Number(ch.dataset.day))));
  document.querySelectorAll("#timesChips .chip").forEach(ch =>
    ch.classList.toggle("is-active", Number(ch.dataset.times) === editor.times));
}

function saveEditor() {
  const name = $("#habitName").value.trim();
  if (!name) { toast("Введите название"); return; }
  if (editor.sched === "days" && !(editor.days || []).length) { toast("Выберите хотя бы один день"); return; }
  editor.name = name;
  editor.createdAt = editor.createdAt || todayISO();
  const idx = state.habits.findIndex(x => x.id === editor.id);
  if (idx >= 0) state.habits[idx] = editor;
  else state.habits.push(editor);
  save();
  closeEditor();
  renderAll();
  toast(idx >= 0 ? "Обновлено" : "Добавлено: " + name);
}

function addHabit(preset) {
  state.habits.push({
    id: "h" + Date.now(),
    name: preset.name,
    emoji: preset.emoji,
    color: preset.color,
    sched: preset.sched,
    days: [],
    times: preset.times || 3,
    archived: false,
    createdAt: todayISO(),
  });
  save();
  renderAll();
}

/* ---------- заметки ---------- */

function openNote(habitId, iso) {
  const h = habitById(habitId);
  if (!h) return;
  noteCtx = { habitId, iso };
  const rec = state.checks[habitId] && state.checks[habitId][iso];
  $("#noteContext").textContent = h.emoji + " " + h.name + " · " + humanDate(iso);
  $("#noteText").value = rec && rec.note ? rec.note : "";
  $("#sheetBack").classList.remove("hidden");
  $("#noteSheet").classList.remove("hidden");
  setTimeout(() => $("#noteText").focus(), 200);
}

function closeNote() {
  noteCtx = null;
  $("#sheetBack").classList.add("hidden");
  $("#noteSheet").classList.add("hidden");
}

function saveNote() {
  if (!noteCtx) return;
  if (!state.checks[noteCtx.habitId]) state.checks[noteCtx.habitId] = {};
  if (!state.checks[noteCtx.habitId][noteCtx.iso]) state.checks[noteCtx.habitId][noteCtx.iso] = { done: false, note: "" };
  state.checks[noteCtx.habitId][noteCtx.iso].note = $("#noteText").value.trim();
  save();
  closeNote();
  renderToday();
  toast("Заметка сохранена");
}

/* ---------- экспорт / импорт ---------- */

function exportData() {
  const blob = new Blob([JSON.stringify({ app: "habit-tracker", version: 1, exported: todayISO(), ...state }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "privychki-backup-" + todayISO() + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Файл сохранён");
}

function runImport() {
  try {
    const p = JSON.parse($("#importText").value);
    if (!p || !Array.isArray(p.habits)) throw new Error("bad format");
    state.habits = p.habits;
    state.checks = p.checks && typeof p.checks === "object" ? p.checks : {};
    save();
    closeImport();
    renderAll();
    toast("Импортировано: " + state.habits.length + " привычек");
  } catch (e) {
    toast("Не удалось прочитать файл");
  }
}

function closeImport() {
  $("#importText").value = "";
  $("#sheetBack").classList.add("hidden");
  $("#importSheet").classList.add("hidden");
}

/* ---------- тост ---------- */

let toastTimer = null;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("is-show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("is-show"), 2200);
}

/* ---------- события ---------- */

function initEvents() {
  $("#themeToggle").addEventListener("click", toggleTheme);
  $("#addBtn").addEventListener("click", () => openEditor(null));

  document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(t => t.classList.toggle("is-active", t === tab));
      document.querySelectorAll(".screen").forEach(s => s.classList.remove("is-visible"));
      $("#screen-" + tab.dataset.screen).classList.add("is-visible");
      $("#addBtn").classList.toggle("hidden", tab.dataset.screen === "history");
    });
  });

  document.querySelectorAll("#histRange .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      histRange = chip.dataset.range;
      renderHistory();
    });
  });

  $("#sheetBack").addEventListener("click", () => {
    closeEditor();
    closeNote();
    closeImport();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { closeEditor(); closeNote(); closeImport(); }
  });

  document.querySelectorAll("#schedChips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      editor.sched = chip.dataset.sched;
      syncEditorChips();
    });
  });
  document.querySelectorAll("#daysChips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const d = Number(chip.dataset.day);
      editor.days = editor.days || [];
      const i = editor.days.indexOf(d);
      if (i >= 0) editor.days.splice(i, 1);
      else editor.days.push(d);
      syncEditorChips();
    });
  });
  document.querySelectorAll("#timesChips .chip").forEach(chip => {
    chip.addEventListener("click", () => {
      editor.times = Number(chip.dataset.times);
      syncEditorChips();
    });
  });

  $("#habitCancel").addEventListener("click", closeEditor);
  $("#habitSave").addEventListener("click", saveEditor);
  $("#habitDelete").addEventListener("click", () => {
    if (!editor || !confirm("Удалить привычку и всю её историю?")) return;
    state.habits = state.habits.filter(x => x.id !== editor.id);
    delete state.checks[editor.id];
    save();
    closeEditor();
    renderAll();
    toast("Удалено");
  });

  $("#noteCancel").addEventListener("click", closeNote);
  $("#noteSave").addEventListener("click", saveNote);

  $("#exportBtn").addEventListener("click", exportData);
  $("#importBtn").addEventListener("click", () => {
    $("#sheetBack").classList.remove("hidden");
    $("#importSheet").classList.remove("hidden");
  });
  $("#importCancel").addEventListener("click", closeImport);
  $("#importRun").addEventListener("click", runImport);

  $("#resetBtn").addEventListener("click", () => {
    if (confirm("Удалить все привычки и историю? Действие необратимо.")) {
      state = { habits: [], checks: {} };
      save();
      renderAll();
      toast("Все данные удалены");
    }
  });
}

/* ---------- старт ---------- */

function renderAll() {
  renderToday();
  renderHabits();
  renderHistory();
}

function safeStart(name, fn) {
  try { fn(); } catch (e) { try { console.error("init failed: " + name, e); } catch (e2) { /* ignore */ } }
}

safeStart("theme", initTheme);
safeStart("load", load);
safeStart("events", initEvents);
safeStart("render", renderAll);
$("#todayDate").textContent = humanDate(todayISO());

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
