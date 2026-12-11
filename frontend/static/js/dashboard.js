// Dashboard page logic: data loading, permission gating, actions.
const state = { user: null, units: [] };

// Receipts / releases: one line per unit (batch_form); corrections: tx_form.
const BATCH_PREFIXES = ["rc", "rl"];
const TX_PREFIXES = ["co"];

// Searchable comboboxes (server-side search) — both for the transaction form
// fields and the masterdata management lists.
const COMBO_LIMIT = 8;
const FIELD_KINDS = { area: "areas", supplier: "suppliers", unit: "units" };
const BATCH_FIELDS = ["area", "supplier"];

// Names of the units that have their own line (filled in from the template).
function standardUnitNames() {
  const line = document.querySelector("fieldset[data-batch]");
  if (!line) return new Set();
  return new Set(
    [...line.querySelectorAll(".unit-line[data-unit-name]")].map((el) =>
      el.dataset.unitName.toLowerCase()
    )
  );
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function can(module) {
  return state.user && state.user.permissions.includes(module);
}

function logout() {
  localStorage.removeItem("token");
  location.href = "/";
}

function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

function applyPermissions() {
  document.querySelectorAll("fieldset[data-module]").forEach((fs) => {
    const locked = !can(fs.dataset.module);
    fs.classList.toggle("locked", locked);
    fs.querySelectorAll("input, select, textarea, button").forEach((el) => {
      el.disabled = locked;
    });
  });
}

// ---------- Generic combobox ----------
async function fetchMd(kind, search) {
  const url = `/${kind}?search=${encodeURIComponent(search)}&limit=${COMBO_LIMIT}&offset=0`;
  const headers = {};
  if (token()) headers["Authorization"] = "Bearer " + token();

  const res = await fetch(url, { headers });
  if (res.status === 401) {
    logout();
    throw new Error("401");
  }
  const items = await res.json();
  const total = parseInt(res.headers.get("X-Total-Count") || "0", 10);
  return { items, total };
}

function renderOptions(menu, items, onPick) {
  if (!items.length) {
    menu.innerHTML = `<div class="combo-empty">Brak wyników</div>`;
  } else {
    menu.innerHTML = items
      .map(
        (i) =>
          `<div class="combo-option" data-uuid="${i.uuid}" data-name="${esc(i.name)}">${esc(i.name)}</div>`
      )
      .join("");
    menu.querySelectorAll(".combo-option").forEach((opt) => {
      // mousedown fires before the input's blur hides the menu.
      opt.onmousedown = (e) => {
        e.preventDefault();
        onPick(opt.dataset.uuid, opt.dataset.name);
      };
    });
  }
  menu.classList.remove("hidden");
}

// ---------- Transaction form field combos ----------
function setupFieldCombos() {
  for (const prefix of TX_PREFIXES) {
    for (const field of Object.keys(FIELD_KINDS)) {
      setupFieldCombo(prefix, field);
    }
  }
  for (const prefix of BATCH_PREFIXES) {
    for (const field of BATCH_FIELDS) {
      setupFieldCombo(prefix, field);
    }
    setupOtherCombo(prefix, 0);
  }
}

// ---------- "Inne" lines (any number, added with "+") ----------
const otherCounter = {};

function otherLines(prefix) {
  return [...document.querySelectorAll(`fieldset[data-batch="${prefix}"] .unit-line[data-unit-other]`)];
}

// "Inne": every unit except the ones with their own line or picked on another "Inne" line.
function setupOtherCombo(prefix, n) {
  const standard = standardUnitNames();
  const own = document.getElementById(`${prefix}-other-${n}`);
  const keep = (i) => {
    if (standard.has(i.name.toLowerCase())) return false;
    return !otherLines(prefix).some((line) => {
      const hidden = line.querySelector(".other-unit");
      return hidden !== own && hidden.value === i.uuid;
    });
  };
  setupFieldCombo(prefix, `other-${n}`, "units", keep);
}

// "+" is always shown but only active once every "Inne" line has a unit and a quantity.
function updateAddOther(prefix) {
  const btn = document.querySelector(`button.add-other[data-prefix="${prefix}"]`);
  const fieldset = btn.closest("fieldset");
  const filled = otherLines(prefix).every((line) => {
    const qty = Number(line.querySelector(".line-qty").value);
    return line.querySelector(".other-unit").value && Number.isInteger(qty) && qty > 0;
  });
  btn.disabled = fieldset.classList.contains("locked") || !filled;
  btn.title = filled
    ? "Dodaj kolejną jednostkę"
    : "Wybierz jednostkę i podaj liczbę sztuk, aby dodać kolejną";
}

function setupAddOther(prefix) {
  const fieldset = document.querySelector(`fieldset[data-batch="${prefix}"]`);
  // "change" also comes from the hidden unit field when a combo picks or clears it.
  for (const type of ["input", "change"]) {
    fieldset.addEventListener(type, () => updateAddOther(prefix));
  }
  updateAddOther(prefix);
}

function addOtherLine(prefix) {
  const lines = otherLines(prefix);
  const n = (otherCounter[prefix] = (otherCounter[prefix] || 0) + 1);
  const line = lines[0].cloneNode(true);
  line.dataset.unitOther = String(n);
  for (const suffix of ["-input", "", "-menu"]) {
    const el = line.querySelector(`[id="${prefix}-other-0${suffix}"]`);
    el.id = `${prefix}-other-${n}${suffix}`;
  }
  line.querySelectorAll("input").forEach((el) => {
    el.value = "";
  });
  line.querySelector(".combo-menu").classList.add("hidden");
  const btn = line.querySelector(".line-btn");
  btn.className = "line-btn remove-other";
  btn.textContent = "×";
  btn.title = "Usuń linię";
  btn.onclick = () => {
    line.remove();
    updateAddOther(prefix);
  };
  lines[lines.length - 1].after(line);
  setupOtherCombo(prefix, n);
  updateAddOther(prefix);
  line.querySelector(".combo-input").focus();
}

function setupReportCombos() {
  for (const field of Object.keys(FIELD_KINDS)) {
    setupFieldCombo("rp", field);
  }
}

function setupFieldCombo(prefix, field, kind = FIELD_KINDS[field], keep = null) {
  const input = document.getElementById(`${prefix}-${field}-input`);
  const hidden = document.getElementById(`${prefix}-${field}`);
  const menu = document.getElementById(`${prefix}-${field}-menu`);

  const search = debounce(async () => {
    if (hidden.value) {
      hidden.value = ""; // typing invalidates the previous selection
      hidden.dispatchEvent(new Event("change", { bubbles: true }));
    }
    let items;
    if (keep) {
      // Filter locally from the full list so excluded units do not eat the limit;
      // re-read it so units just added in Masterdata show up.
      state.units = await api("/units");
      const q = input.value.trim().toLowerCase();
      items = state.units
        .filter((i) => keep(i) && i.name.toLowerCase().includes(q))
        .slice(0, COMBO_LIMIT);
    } else {
      ({ items } = await fetchMd(kind, input.value.trim()));
    }
    renderOptions(menu, items, (uuid, name) => {
      hidden.value = uuid;
      input.value = name;
      menu.classList.add("hidden");
      hidden.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }, 200);

  input.addEventListener("focus", search);
  input.addEventListener("input", search);
  input.addEventListener("blur", () => setTimeout(() => menu.classList.add("hidden"), 150));
}

// ---------- Masterdata (Typ + searchable name + add/delete) ----------
function mdKind() {
  return document.getElementById("md-type").value;
}

function clearMdName() {
  document.getElementById("md-name").value = "";
  document.getElementById("md-name-input").value = "";
  document.getElementById("md-name-menu").classList.add("hidden");
}

function setupMasterdataCombo() {
  const input = document.getElementById("md-name-input");
  const hidden = document.getElementById("md-name");
  const menu = document.getElementById("md-name-menu");

  const search = debounce(async () => {
    hidden.value = "";
    const { items } = await fetchMd(mdKind(), input.value.trim());
    renderOptions(menu, items, (uuid, name) => {
      hidden.value = uuid;
      input.value = name;
      menu.classList.add("hidden");
    });
  }, 200);

  input.addEventListener("focus", search);
  input.addEventListener("input", search);
  input.addEventListener("blur", () => setTimeout(() => menu.classList.add("hidden"), 150));
  document.getElementById("md-type").addEventListener("change", clearMdName);
}

// ---------- Actions ----------
async function submitTx(prefix, type) {
  const msg = document.getElementById(prefix + "-msg");
  msg.className = "msg";
  msg.textContent = "";

  const date = document.getElementById(prefix + "-date").value;
  const area = document.getElementById(prefix + "-area").value;
  const supplier = document.getElementById(prefix + "-supplier").value;
  const unit = document.getElementById(prefix + "-unit").value;
  const qtyRaw = document.getElementById(prefix + "-qty").value;
  const comment = document.getElementById(prefix + "-comment").value.trim();
  const quantity = parseInt(qtyRaw, 10);

  const missing = [];
  if (!date) missing.push("Data");
  if (!area) missing.push("Obszar");
  if (!supplier) missing.push("Dostawca");
  if (!unit) missing.push("Jednostka");
  if (qtyRaw === "" || Number.isNaN(quantity)) missing.push("Liczba sztuk");
  if (type === "CORRECTION" && !comment) missing.push("Komentarz");

  if (missing.length) {
    msg.classList.add("error");
    msg.textContent = "Uzupełnij pola: " + missing.join(", ");
    return;
  }

  if (type !== "CORRECTION" && quantity <= 0) {
    msg.classList.add("error");
    msg.textContent = "Liczba sztuk musi być większa od 0";
    return;
  }

  try {
    await api("/transactions", {
      method: "POST",
      body: {
        type,
        area_uuid: area,
        supplier_uuid: supplier,
        unit_uuid: unit,
        quantity,
        comment: comment || null,
        date,
      },
    });
    msg.classList.add("ok");
    msg.textContent = "✓ Zapisano";
    resetTxForm(prefix);
  } catch (e) {
    msg.classList.add("error");
    msg.textContent = e.message;
  }
}

// Receipt / release form: shared date, area and supplier, one line per unit.
// Filled lines are saved together; if one fails, none is saved.
async function submitBatch(prefix, type) {
  const msg = document.getElementById(prefix + "-msg");
  msg.className = "msg";
  msg.textContent = "";

  const date = document.getElementById(prefix + "-date").value;
  const area = document.getElementById(prefix + "-area").value;
  const supplier = document.getElementById(prefix + "-supplier").value;
  const fieldset = document.querySelector(`fieldset[data-batch="${prefix}"]`);

  const errors = [];
  const missing = [];
  if (!date) missing.push("Data");
  if (!area) missing.push("Obszar");
  if (!supplier) missing.push("Dostawca");

  const lines = [];
  fieldset.querySelectorAll(".unit-line").forEach((line) => {
    const qtyRaw = line.querySelector(".line-qty").value;
    const comment = line.querySelector(".line-comment").value.trim();
    let unit;
    let label;
    if (line.dataset.unitOther) {
      unit = line.querySelector(".other-unit").value;
      label = line.querySelector(".combo-input").value.trim() || "Inne";
    } else {
      unit = line.dataset.unitUuid;
      label = line.dataset.unitName;
    }
    if (qtyRaw === "") {
      if (line.dataset.unitOther && (unit || comment)) {
        errors.push(`${label}: podaj liczbę sztuk`);
      }
      return; // empty line — skipped
    }
    const quantity = Number(qtyRaw);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      errors.push(`${label}: liczba sztuk musi być większa od 0`);
      return;
    }
    if (!unit) {
      errors.push(
        line.dataset.unitOther
          ? "Inne: wybierz jednostkę z listy"
          : `${label}: brak jednostki w masterdata`
      );
      return;
    }
    lines.push({ unit_uuid: unit, quantity, comment: comment || null });
  });

  if (missing.length) errors.unshift("Uzupełnij pola: " + missing.join(", "));
  if (!errors.length && !lines.length) errors.push("Podaj liczbę sztuk w co najmniej jednej linii");
  if (errors.length) {
    msg.classList.add("error");
    msg.textContent = errors.join("; ");
    return;
  }

  try {
    await api("/transactions/batch", {
      method: "POST",
      body: { type, area_uuid: area, supplier_uuid: supplier, date, lines },
    });
    msg.classList.add("ok");
    msg.textContent = `✓ Zapisano (${lines.length})`;
    resetBatchForm(prefix);
    updateAddOther(prefix);
  } catch (e) {
    msg.classList.add("error");
    msg.textContent = e.message;
  }
}

function resetBatchForm(prefix) {
  // Clear the lines and the area / supplier / "Inne" comboboxes (keep the date).
  const fieldset = document.querySelector(`fieldset[data-batch="${prefix}"]`);
  fieldset.querySelectorAll(".line-qty, .line-comment").forEach((el) => {
    el.value = "";
  });
  otherLines(prefix)
    .slice(1)
    .forEach((line) => line.remove());
  for (const field of [...BATCH_FIELDS, "other-0"]) {
    document.getElementById(`${prefix}-${field}`).value = "";
    document.getElementById(`${prefix}-${field}-input`).value = "";
  }
}

// Map each fixed unit line to its uuid; a unit missing from masterdata disables its line.
async function loadUnits() {
  state.units = await api("/units");
  const byName = new Map(state.units.map((u) => [u.name.toLowerCase(), u.uuid]));
  document.querySelectorAll(".unit-line[data-unit-name]").forEach((line) => {
    const uuid = byName.get(line.dataset.unitName.toLowerCase());
    line.dataset.unitUuid = uuid || "";
    line.classList.toggle("missing", !uuid);
    if (!uuid) {
      line.title = "Brak jednostki w masterdata";
      line.querySelectorAll(".line-qty, .line-comment").forEach((el) => {
        el.disabled = true;
      });
    }
  });
}

function resetTxForm(prefix) {
  // Clear quantity, comment and the three search comboboxes (keep the date).
  document.getElementById(prefix + "-qty").value = "";
  document.getElementById(prefix + "-comment").value = "";
  for (const field of Object.keys(FIELD_KINDS)) {
    document.getElementById(`${prefix}-${field}`).value = "";        // hidden uuid
    document.getElementById(`${prefix}-${field}-input`).value = "";  // visible text
  }
}

async function downloadReport(type, useSupplier, useRange) {
  const msg = document.getElementById("rp-msg");
  msg.className = "msg";
  msg.textContent = "";

  const supplier = document.getElementById("rp-supplier").value;
  const unit = document.getElementById("rp-unit").value;
  const area = document.getElementById("rp-area").value;
  const start = document.getElementById("rp-start").value;
  const end = document.getElementById("rp-end").value;

  if (useSupplier && !supplier) {
    msg.classList.add("error");
    msg.textContent = "Wybierz dostawcę";
    return;
  }
  if (useRange && (!start || !end)) {
    msg.classList.add("error");
    msg.textContent = "Podaj zakres dat (Start i Koniec)";
    return;
  }

  const params = new URLSearchParams();
  if (useSupplier && supplier) params.set("supplier_uuid", supplier);
  if (unit) params.set("unit_uuid", unit);
  if (area) params.set("area_uuid", area);
  if (type === "ksiegowania" || useRange) {
    if (start) params.set("start", start);
    if (end) params.set("end", end);
  }

  const buttons = document.querySelectorAll("button[data-report]");
  buttons.forEach((b) => (b.disabled = true));
  msg.innerHTML = '<span class="spinner"></span> Generowanie raportu… (może potrwać do minuty)';

  try {
    const res = await fetch(`/reports/${type}?${params.toString()}`, {
      headers: { Authorization: "Bearer " + token() },
    });
    if (res.status === 401) return logout();
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error((data && data.message) || "Błąd generowania raportu");
    }

    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="?([^"]+)"?/);
    const filename = match ? match[1] : `${type}.xlsx`;

    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);

    msg.classList.add("ok");
    msg.textContent = "Raport pobrany";
  } catch (e) {
    msg.classList.add("error");
    msg.textContent = e.message;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

async function addMasterdata() {
  const msg = document.getElementById("md-msg");
  msg.className = "msg";
  msg.textContent = "";
  const name = document.getElementById("md-name-input").value.trim();
  if (!name) {
    msg.classList.add("error");
    msg.textContent = "Podaj nazwę";
    return;
  }
  try {
    await api("/" + mdKind(), { method: "POST", body: { name } });
    clearMdName();
    msg.classList.add("ok");
    msg.textContent = "Dodano";
  } catch (e) {
    msg.classList.add("error");
    msg.textContent = e.message;
  }
}

async function deleteMasterdata() {
  const msg = document.getElementById("md-msg");
  msg.className = "msg";
  msg.textContent = "";
  const uuid = document.getElementById("md-name").value;
  const name = document.getElementById("md-name-input").value.trim();
  if (!uuid) {
    msg.classList.add("error");
    msg.textContent = "Wybierz istniejącą pozycję z listy";
    return;
  }
  if (!confirm(`Usunąć "${name}"?`)) return;
  try {
    await api(`/${mdKind()}/${uuid}`, { method: "DELETE" });
    clearMdName();
    msg.classList.add("ok");
    msg.textContent = "Usunięto";
  } catch (e) {
    msg.classList.add("error");
    msg.textContent = e.message;
  }
}

function wireEvents() {
  document.getElementById("logout-btn").onclick = logout;
  document.querySelectorAll("button[data-tx]").forEach((b) => {
    b.onclick = () => submitTx(b.dataset.prefix, b.dataset.tx);
  });
  document.querySelectorAll("button.add-other").forEach((b) => {
    b.onclick = () => addOtherLine(b.dataset.prefix);
  });
  document.querySelectorAll("button[data-batch-tx]").forEach((b) => {
    b.onclick = () => submitBatch(b.dataset.prefix, b.dataset.batchTx);
  });
  document.getElementById("md-add-btn").onclick = addMasterdata;
  document.getElementById("md-del-btn").onclick = deleteMasterdata;
  document.querySelectorAll("button[data-report]").forEach((b) => {
    b.onclick = () =>
      downloadReport(b.dataset.report, b.dataset.supplier === "1", b.dataset.range === "1");
  });
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fillTodayDates() {
  const today = todayISO();
  document.querySelectorAll(".tx-date").forEach((el) => {
    el.value = today;
  });
}

// ---------- Boot ----------
async function boot() {
  if (!token()) {
    location.href = "/";
    return;
  }
  try {
    state.user = await api("/auth/me");
    if (state.user.must_change_password) {
      location.href = "/change-password";
      return;
    }
    document.getElementById("user-info").textContent =
      `${state.user.username} (${state.user.role})`;
    if (can("users")) {
      document.getElementById("users-link").classList.remove("hidden");
    }
    fillTodayDates();
    setupFieldCombos();
    setupReportCombos();
    setupMasterdataCombo();
    wireEvents();
    applyPermissions();
    BATCH_PREFIXES.forEach(setupAddOther);
    await loadUnits();
  } catch (e) {
    logout();
  }
}

boot();
