(function () {
  "use strict";

  var STORAGE_KEY = "sawt-desk-workspace-v1";
  var MONTHS = [
    ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
    ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
    ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"]
  ];
  var VALID_FORMS = ["1700", "1701Q", "1701", "1702Q", "1702", "2550M", "2551Q", "2553"];
  var ENTRY_FIELDS = [
    "reference", "certificatePeriod", "natureOfIncome",
    "agentTin", "agentBranch", "agentRegisteredName",
    "agentLastName", "agentFirstName", "agentMiddleName",
    "atcCode", "taxRate", "incomePayment", "actualWithheld"
  ];
  var FIELD_LABELS = {
    reference: "Certificate number",
    certificatePeriod: "Certificate period",
    natureOfIncome: "Nature of income",
    agentTin: "Withholding agent TIN",
    agentBranch: "Withholding agent branch code",
    agentRegisteredName: "Withholding agent registered name",
    agentLastName: "Withholding agent last name",
    agentFirstName: "Withholding agent first name",
    agentMiddleName: "Withholding agent middle name",
    atcCode: "ATC code",
    taxRate: "Tax rate",
    incomePayment: "Income payment / tax base",
    actualWithheld: "Actual amount withheld"
  };
  var DEFAULT_PERIOD_MONTH = String(new Date().getMonth() + 1).padStart(2, "0");
  var DEFAULT_STATE = {
    version: 1,
    formCode: "1701",
    periodMonth: DEFAULT_PERIOD_MONTH,
    periodYear: String(new Date().getFullYear()),
    taxpayerTin: "",
    taxpayerBranch: "",
    taxpayerRdo: "",
    taxpayerRegisteredName: "",
    taxpayerLastName: "",
    taxpayerFirstName: "",
    taxpayerMiddleName: "",
    entries: []
  };
  var state = loadState();
  var editingId = null;
  var toastTimer = null;
  var atcEntries = window.BIR_ATC_CATALOG && Array.isArray(window.BIR_ATC_CATALOG.entries)
    ? window.BIR_ATC_CATALOG.entries : [];
  var atcByCode = {};
  atcEntries.forEach(function (item) { atcByCode[item.code] = item; });

  function el(id) { return document.getElementById(id); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function pad(value, size) { return String(value).padStart(size, "0"); }
  function clean(value) { return value == null ? "" : String(value).trim(); }

  function loadState() {
    try {
      var stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) return copy(DEFAULT_STATE);
      var parsed = JSON.parse(stored);
      var candidate = parsed && parsed.state ? parsed.state : parsed;
      if (!candidate || !Array.isArray(candidate.entries)) return copy(DEFAULT_STATE);
      var restored = copy(DEFAULT_STATE);
      Object.keys(restored).forEach(function (key) {
        if (key !== "entries" && candidate[key] !== undefined) restored[key] = candidate[key];
      });
      restored.entries = candidate.entries.map(function (entry) {
        var row = { id: entry && entry.id ? String(entry.id) : makeId() };
        ENTRY_FIELDS.forEach(function (key) { row[key] = clean(entry && entry[key]); });
        return row;
      });
      return restored;
    } catch (e) {
      return copy(DEFAULT_STATE);
    }
  }

  function makeId() {
    return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function saveState() {
    readProfileFromForm();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        app: "SAWT Desk",
        version: 1,
        savedAt: new Date().toISOString(),
        state: state
      }));
      el("savedState").innerHTML = '<span class="status-dot"></span> Saved on this browser';
    } catch (e) {
      el("savedState").textContent = "Browser storage is full";
    }
    renderMetrics();
  }

  function readProfileFromForm() {
    var keys = [
      "formCode", "periodMonth", "periodYear", "taxpayerTin", "taxpayerBranch",
      "taxpayerRdo", "taxpayerRegisteredName", "taxpayerLastName",
      "taxpayerFirstName", "taxpayerMiddleName"
    ];
    keys.forEach(function (key) {
      var input = el(key);
      if (input) state[key] = clean(input.value);
    });
  }

  function syncProfileForm() {
    var monthSelect = el("periodMonth");
    monthSelect.innerHTML = MONTHS.map(function (item) {
      return '<option value="' + item[0] + '">' + item[1] + '</option>';
    }).join("");
    [
      "formCode", "periodMonth", "periodYear", "taxpayerTin", "taxpayerBranch",
      "taxpayerRdo", "taxpayerRegisteredName", "taxpayerLastName",
      "taxpayerFirstName", "taxpayerMiddleName"
    ].forEach(function (key) {
      if (el(key) && state[key] !== undefined) el(key).value = state[key];
    });
  }

  function escapeHtml(value) {
    return clean(value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function numeric(value) {
    var raw = clean(value).replace(/,/g, "");
    if (!raw || !/^\d{1,11}(?:\.\d{1,2})?$/.test(raw)) return null;
    var result = Number(raw);
    return Number.isFinite(result) ? result : null;
  }

  function rateNumeric(value) {
    var raw = clean(value).replace(/,/g, "");
    if (!raw || !/^\d{1,3}(?:\.\d{1,2})?$/.test(raw)) return null;
    var result = Number(raw);
    return Number.isFinite(result) ? result : null;
  }

  function formatMoney(value) {
    var amount = typeof value === "number" ? value : numeric(value);
    if (amount === null || !Number.isFinite(amount)) amount = 0;
    return "₱" + new Intl.NumberFormat("en-PH", {
      minimumFractionDigits: 2, maximumFractionDigits: 2
    }).format(amount);
  }

  function moneyForFile(value) {
    var amount = typeof value === "number" ? value : numeric(value);
    if (amount === null || !Number.isFinite(amount)) return "0.00";
    return amount.toFixed(2);
  }

  function quote(value) {
    var text = safeBIRText(value);
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function safeBIRText(value) {
    return clean(value).replace(/[,"'\r\n]/g, "");
  }

  function quoteIfPresent(value) {
    return clean(value) ? quote(value) : "";
  }

  function renderMetrics() {
    var entries = state.entries || [];
    var agentKeys = {};
    var baseTotal = 0;
    var withheldTotal = 0;
    entries.forEach(function (entry) {
      agentKeys[clean(entry.agentTin) + "|" + clean(entry.agentBranch)] = true;
      var base = numeric(entry.incomePayment);
      var withheld = numeric(entry.actualWithheld);
      if (base !== null) baseTotal += base;
      if (withheld !== null) withheldTotal += withheld;
    });
    el("metricLines").textContent = String(entries.length);
    el("metricAgents").textContent = String(Object.keys(agentKeys).length);
    el("metricIncome").textContent = formatMoney(baseTotal);
    el("metricWithheld").textContent = formatMoney(withheldTotal);
    el("entryCount").textContent = String(entries.length);
    renderEntries();
  }

  function renderEntries() {
    var body = el("entriesBody");
    var query = clean(el("searchInput").value).toLowerCase();
    var sortBy = el("sortSelect").value;
    var filtered = state.entries.filter(function (entry) {
      var haystack = ENTRY_FIELDS.map(function (key) { return clean(entry[key]); }).join(" ").toLowerCase();
      return !query || haystack.indexOf(query) !== -1;
    }).slice();
    filtered.sort(function (a, b) {
      if (sortBy === "atc") return clean(a.atcCode).localeCompare(clean(b.atcCode));
      if (sortBy === "date") return clean(a.certificatePeriod).localeCompare(clean(b.certificatePeriod));
      return clean(a.agentRegisteredName).localeCompare(clean(b.agentRegisteredName));
    });

    if (!filtered.length) {
      body.innerHTML = "";
      el("emptyState").hidden = state.entries.length > 0;
      if (state.entries.length > 0) {
        el("emptyState").hidden = false;
        el("emptyState").innerHTML = '<div class="empty-icon">⌕</div><h3>No matching certificate lines.</h3><p>Try another search, or clear the search field to show all entries.</p><button class="button button-secondary" id="clearSearchBtn" type="button">Clear search</button>';
        el("clearSearchBtn").addEventListener("click", function () {
          el("searchInput").value = "";
          renderEntries();
        });
      } else {
        el("emptyState").innerHTML = '<div class="empty-icon">2307</div><h3>Your certificate lines will appear here.</h3><p>Add the payor, ATC, tax base, and amount withheld from each BIR Form 2307. The app groups matching lines when it builds the DAT file.</p><button class="button button-primary" id="emptyAddBtn" type="button">Add your first line</button>';
        el("emptyAddBtn").addEventListener("click", openNewEntry);
      }
      return;
    }

    el("emptyState").hidden = true;
    body.innerHTML = filtered.map(function (entry) {
      var index = state.entries.findIndex(function (item) { return item.id === entry.id; });
      var agentLabel = clean(entry.agentRegisteredName) || "Unnamed withholding agent";
      var agentId = clean(entry.agentTin) + (clean(entry.agentBranch) ? " · " + clean(entry.agentBranch) : "");
      var certificate = clean(entry.reference) || "No reference";
      var period = clean(entry.certificatePeriod);
      return '<tr>' +
        '<td><div class="agent-cell"><strong title="' + escapeHtml(agentLabel) + '">' + escapeHtml(agentLabel) + '</strong><span>' + escapeHtml(agentId) + '</span></div></td>' +
        '<td><div class="certificate-cell"><strong>' + escapeHtml(certificate) + '</strong><span class="subcell">' + escapeHtml(period || "Period not entered") + '</span></div></td>' +
        '<td><span class="atc-pill">' + escapeHtml(clean(entry.atcCode) || "—") + '</span><span class="atc-rate">' + escapeHtml(clean(entry.taxRate) ? clean(entry.taxRate) + "%" : "Rate missing") + '</span></td>' +
        '<td class="amount-cell">' + escapeHtml(formatMoney(entry.incomePayment)) + '</td>' +
        '<td class="amount-cell withheld-cell">' + escapeHtml(formatMoney(entry.actualWithheld)) + '</td>' +
        '<td class="row-actions"><button class="row-action" type="button" data-action="edit" data-index="' + index + '" aria-label="Edit ' + escapeHtml(agentLabel) + '">✎</button><button class="row-action delete" type="button" data-action="delete" data-index="' + index + '" aria-label="Delete ' + escapeHtml(agentLabel) + '">×</button></td>' +
        '</tr>';
    }).join("");

    body.querySelectorAll("[data-action='edit']").forEach(function (button) {
      button.addEventListener("click", function () { openEditEntry(Number(button.dataset.index)); });
    });
    body.querySelectorAll("[data-action='delete']").forEach(function (button) {
      button.addEventListener("click", function () { deleteEntry(Number(button.dataset.index)); });
    });
  }

  function validateEntry(entry, index) {
    var issues = [];
    var suffix = index == null ? "" : " (line " + (index + 1) + ")";
    if (!/^\d{9}$/.test(clean(entry.agentTin))) issues.push({ level: "error", message: "Withholding agent TIN must contain 9 digits" + suffix + "." });
    else if (["0", "1", "2", "3", "9"].indexOf(clean(entry.agentTin).charAt(0)) === -1 || ["111111111", "999999999"].indexOf(clean(entry.agentTin)) !== -1) {
      issues.push({ level: "error", message: "Withholding agent TIN uses a value rejected by the supplied v7.4 validation routine" + suffix + "." });
    }
    if (!/^\d{4}$/.test(clean(entry.agentBranch))) issues.push({ level: "error", message: "Withholding agent branch code must contain 4 digits" + suffix + "." });
    if (!clean(entry.agentRegisteredName)) issues.push({ level: "error", message: "Withholding agent registered name is required" + suffix + "." });
    if (clean(entry.agentRegisteredName).length > 50) issues.push({ level: "error", message: "Withholding agent registered name exceeds 50 characters" + suffix + "." });
    ["agentLastName", "agentFirstName", "agentMiddleName"].forEach(function (key) {
      if (clean(entry[key]).length > 30) issues.push({ level: "error", message: FIELD_LABELS[key] + " exceeds 30 characters" + suffix + "." });
    });
    if (!/^[A-Z0-9]{5}$/.test(clean(entry.atcCode).toUpperCase())) issues.push({ level: "error", message: "ATC code must contain 5 letters or digits" + suffix + "." });
    else if (!atcByCode[clean(entry.atcCode).toUpperCase()]) issues.push({ level: "warning", message: "ATC " + clean(entry.atcCode).toUpperCase() + " is not in the supplied v7.4 reference list; confirm it against the latest BIR patch and certificate." });
    var rate = rateNumeric(entry.taxRate);
    if (rate === null || rate <= 0 || rate > 99.99) issues.push({ level: "error", message: "Tax rate must be greater than 0 and no more than 99.99, with up to 2 decimal places" + suffix + "." });
    var base = numeric(entry.incomePayment);
    if (base === null || base <= 0) issues.push({ level: "error", message: "Income payment must be greater than 0, with up to 11 whole digits and 2 decimal places" + suffix + "." });
    var tax = numeric(entry.actualWithheld);
    if (tax === null || tax <= 0) issues.push({ level: "error", message: "Actual amount withheld must be greater than 0, with up to 11 whole digits and 2 decimal places" + suffix + "." });
    if (base !== null && tax !== null && rate !== null && Math.abs((base * rate / 100) - tax) > 1.01) {
      issues.push({ level: "warning", message: "Tax withheld differs from base × rate by more than ₱1.00 on line " + (index + 1) + "; compare the figures with Form 2307." });
    }
    if (base !== null && tax !== null && tax > base) {
      issues.push({ level: "warning", message: "Tax withheld exceeds the income payment on line " + (index + 1) + "; confirm the certificate amounts." });
    }
    if ([entry.agentRegisteredName, entry.agentLastName, entry.agentFirstName, entry.agentMiddleName].some(function (value) {
      return /[,"'\r\n]/.test(clean(value));
    })) {
      issues.push({ level: "warning", message: "A name on line " + (index + 1) + " contains a comma, quote, apostrophe, or line break. The v7.4 writer removes these characters in the DAT file; review the exported name." });
    }
    return issues;
  }

  function runChecks() {
    readProfileFromForm();
    var issues = [];
    if (VALID_FORMS.indexOf(clean(state.formCode)) === -1) issues.push({ level: "error", message: "Choose a SAWT form listed in BIR RMC No. 15-2025 Annex A." });
    if (!/^\d{9}$/.test(clean(state.taxpayerTin))) issues.push({ level: "error", message: "Your TIN must contain 9 digits." });
    else if (["0", "1", "2", "3", "9"].indexOf(clean(state.taxpayerTin).charAt(0)) === -1 || ["111111111", "999999999"].indexOf(clean(state.taxpayerTin)) !== -1) {
      issues.push({ level: "error", message: "Your TIN uses a value rejected by the supplied v7.4 validation routine." });
    }
    if (!/^\d{4}$/.test(clean(state.taxpayerBranch))) issues.push({ level: "error", message: "Your branch code must contain 4 digits." });
    if (!/^\d{3}$/.test(clean(state.taxpayerRdo))) issues.push({ level: "error", message: "Your RDO code must contain 3 digits." });
    if (!clean(state.taxpayerRegisteredName)) issues.push({ level: "error", message: "Your registered name is required." });
    if (clean(state.taxpayerRegisteredName).length > 50) issues.push({ level: "error", message: "Your registered name exceeds 50 characters." });
    [["taxpayerLastName", "Last name"], ["taxpayerFirstName", "First name"], ["taxpayerMiddleName", "Middle name"]].forEach(function (item) {
      if (clean(state[item[0]]).length > 30) issues.push({ level: "error", message: "Your " + item[1].toLowerCase() + " exceeds 30 characters." });
    });
    if ([state.taxpayerRegisteredName, state.taxpayerLastName, state.taxpayerFirstName, state.taxpayerMiddleName].some(function (value) { return /[,"'\r\n]/.test(clean(value)); })) {
      issues.push({ level: "warning", message: "A taxpayer name contains a comma, quote, apostrophe, or line break. The v7.4 writer removes these characters in the DAT file; review the exported name." });
    }
    if (!/^\d{4}$/.test(clean(state.periodYear)) || Number(state.periodYear) < 2000 || Number(state.periodYear) > 2099) {
      issues.push({ level: "error", message: "Enter a valid four-digit return year." });
    }
    if (!/^\d{2}$/.test(clean(state.periodMonth)) || Number(state.periodMonth) < 1 || Number(state.periodMonth) > 12) {
      issues.push({ level: "error", message: "Choose a valid return period month." });
    }
    if (/Q$/.test(clean(state.formCode)) && ["03", "06", "09", "12"].indexOf(clean(state.periodMonth)) === -1) {
      issues.push({ level: "warning", message: "For a quarterly return, the period month is usually the last month of a quarter: March, June, September, or December." });
    }
    if (["1700", "1701", "1702"].indexOf(clean(state.formCode)) !== -1 && clean(state.periodMonth) !== "12") {
      issues.push({ level: "warning", message: "For an annual income tax return, confirm the return period month is December." });
    }
    if (!state.entries.length) issues.push({ level: "error", message: "Add at least one certificate line before creating the DAT file." });
    state.entries.forEach(function (entry, index) {
      issues = issues.concat(validateEntry(entry, index));
    });

    var errors = issues.filter(function (item) { return item.level === "error"; }).length;
    var warnings = issues.filter(function (item) { return item.level === "warning"; }).length;
    var card = el("validationCard");
    card.classList.toggle("has-errors", errors > 0);
    card.classList.toggle("has-warnings", errors === 0 && warnings > 0);
    el("validationIcon").textContent = errors > 0 ? "!" : (warnings > 0 ? "!" : "✓");
    el("validationTitle").textContent = errors > 0 ? errors + " item" + (errors === 1 ? "" : "s") + " need attention" : (warnings ? "Review " + warnings + " warning" + (warnings === 1 ? "" : "s") : "Local checks passed");
    el("validationSubtitle").textContent = errors > 0
      ? "Fix the required fields before creating the DAT file."
      : (warnings ? "The file can be generated, but check these details against the source certificates and BIR instructions." : "No missing required fields or basic format issues were found.");
    var list = el("validationList");
    if (issues.length) {
      list.hidden = false;
      list.innerHTML = issues.map(function (item) {
        return '<li class="' + item.level + '">' + escapeHtml(item.message) + '</li>';
      }).join("");
    } else {
      list.hidden = true;
      list.innerHTML = "";
    }
    return { issues: issues, errors: errors, warnings: warnings };
  }

  function showToast(message, isError) {
    var toast = el("toast");
    toast.textContent = message;
    toast.classList.toggle("error-toast", !!isError);
    toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 3200);
  }

  function entryFormValues() {
    var values = {};
    ENTRY_FIELDS.forEach(function (key) {
      var input = el("entryForm").elements.namedItem(key);
      values[key] = clean(input ? input.value : "");
    });
    values.atcCode = clean(values.atcCode).toUpperCase();
    return values;
  }

  function openNewEntry() {
    editingId = null;
    el("entryForm").reset();
    el("modalTitle").textContent = "Add certificate details";
    el("modalStep").textContent = "NEW";
    el("entryModal").hidden = false;
    updateAtcHint();
    window.setTimeout(function () {
      var first = el("entryForm").elements.namedItem("agentTin");
      if (first) first.focus();
    }, 30);
  }

  function openEditEntry(index) {
    var entry = state.entries[index];
    if (!entry) return;
    editingId = entry.id;
    el("entryForm").reset();
    ENTRY_FIELDS.forEach(function (key) {
      var input = el("entryForm").elements.namedItem(key);
      if (input) input.value = clean(entry[key]);
    });
    el("modalTitle").textContent = "Edit certificate details";
    el("modalStep").textContent = "EDIT";
    el("entryModal").hidden = false;
    updateAtcHint();
    window.setTimeout(function () {
      var first = el("entryForm").elements.namedItem("agentTin");
      if (first) first.focus();
    }, 30);
  }

  function closeModal() {
    el("entryModal").hidden = true;
    editingId = null;
  }

  function deleteEntry(index) {
    var entry = state.entries[index];
    if (!entry) return;
    if (!window.confirm("Delete this certificate line?")) return;
    state.entries.splice(index, 1);
    saveState();
    renderMetrics();
    updateCheckSummary();
    showToast("Certificate line deleted.");
  }

  function saveEntry(event) {
    event.preventDefault();
    var values = entryFormValues();
    var problems = validateEntry(values, null).filter(function (item) { return item.level === "error"; });
    if (problems.length) {
      showToast(problems[0].message.replace(/\.$/, ""), true);
      var firstInvalid = findEntryInputForIssue(problems[0].message);
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    var wasEditing = !!editingId;
    if (editingId) {
      var existing = state.entries.findIndex(function (item) { return item.id === editingId; });
      if (existing !== -1) {
        values.id = editingId;
        state.entries[existing] = values;
      }
    } else {
      values.id = makeId();
      state.entries.push(values);
    }
    closeModal();
    saveState();
    renderMetrics();
    updateCheckSummary();
    showToast(wasEditing ? "Certificate line updated." : "Certificate line saved.");
  }

  function findEntryInputForIssue(message) {
    if (/TIN/.test(message)) return el("entryForm").elements.namedItem("agentTin");
    if (/branch code/.test(message)) return el("entryForm").elements.namedItem("agentBranch");
    if (/registered name/.test(message)) return el("entryForm").elements.namedItem("agentRegisteredName");
    if (/ATC/.test(message)) return el("entryForm").elements.namedItem("atcCode");
    if (/rate/.test(message)) return el("entryForm").elements.namedItem("taxRate");
    if (/Income payment/.test(message)) return el("entryForm").elements.namedItem("incomePayment");
    if (/amount withheld/.test(message)) return el("entryForm").elements.namedItem("actualWithheld");
    return null;
  }

  function updateAtcHint() {
    var code = clean(el("atcCodeInput").value).toUpperCase();
    var item = atcByCode[code];
    var hint = el("atcHint");
    if (!code) {
      hint.textContent = atcEntries.length + " codes from the supplied BIR v7.4 reference list are available.";
      return;
    }
    if (!item) {
      hint.textContent = "Code not found in the supplied catalogue. You can still enter it; confirm the code and rate against the current BIR patch and certificate.";
      return;
    }
    hint.textContent = item.description + (item.baseRate ? " · v7.4 base rate " + Number(item.baseRate).toFixed(2) + "%; use the certificate rate." : "");
  }

  function buildDatData() {
    var period = pad(state.periodMonth, 2) + "/" + state.periodYear;
    var header = [
      "HSAWT", "H" + state.formCode, clean(state.taxpayerTin), clean(state.taxpayerBranch),
      quote(state.taxpayerRegisteredName), quote(state.taxpayerLastName),
      quote(state.taxpayerFirstName), quote(state.taxpayerMiddleName),
      period, clean(state.taxpayerRdo)
    ].join(",");

    var grouped = {};
    state.entries.forEach(function (entry) {
      var keyParts = [
        clean(entry.agentTin), clean(entry.agentBranch), safeBIRText(entry.agentRegisteredName),
        safeBIRText(entry.agentLastName), safeBIRText(entry.agentFirstName),
        safeBIRText(entry.agentMiddleName), clean(entry.atcCode).toUpperCase(),
        moneyForFile(entry.taxRate), period
      ];
      var key = keyParts.join("\u001f");
      if (!grouped[key]) {
        grouped[key] = {
          tin: clean(entry.agentTin),
          branch: clean(entry.agentBranch),
          registeredName: safeBIRText(entry.agentRegisteredName),
          lastName: safeBIRText(entry.agentLastName),
          firstName: safeBIRText(entry.agentFirstName),
          middleName: safeBIRText(entry.agentMiddleName),
          atc: clean(entry.atcCode).toUpperCase(),
          rate: rateNumeric(entry.taxRate),
          incomeCents: 0,
          taxCents: 0
        };
      }
      grouped[key].incomeCents += Math.round(numeric(entry.incomePayment) * 100);
      grouped[key].taxCents += Math.round(numeric(entry.actualWithheld) * 100);
    });

    var details = Object.keys(grouped).map(function (key) { return grouped[key]; });
    details.sort(function (a, b) {
      var first = (a.lastName + " " + a.firstName + " " + a.registeredName).toLowerCase();
      var second = (b.lastName + " " + b.firstName + " " + b.registeredName).toLowerCase();
      if (first !== second) return first.localeCompare(second);
      if (a.atc !== b.atc) return a.atc.localeCompare(b.atc);
      return a.rate - b.rate;
    });

    var detailLines = details.map(function (item, index) {
      return [
        "DSAWT", "D" + state.formCode, String(index + 1), item.tin, item.branch,
        quoteIfPresent(item.registeredName), quoteIfPresent(item.lastName), quoteIfPresent(item.firstName), quoteIfPresent(item.middleName),
        period, "", item.atc, moneyForFile(item.rate),
        (item.incomeCents / 100).toFixed(2), (item.taxCents / 100).toFixed(2)
      ].join(",");
    });

    var totalIncomeCents = details.reduce(function (sum, item) { return sum + item.incomeCents; }, 0);
    var totalTaxCents = details.reduce(function (sum, item) { return sum + item.taxCents; }, 0);
    var control = [
      "CSAWT", "C" + state.formCode, clean(state.taxpayerTin), clean(state.taxpayerBranch),
      period, (totalIncomeCents / 100).toFixed(2), (totalTaxCents / 100).toFixed(2)
    ].join(",");

    var filename = clean(state.taxpayerTin) + clean(state.taxpayerBranch) +
      pad(state.periodMonth, 2) + clean(state.periodYear) + clean(state.formCode) + ".DAT";
    return { text: [header].concat(detailLines).concat([control]).join("\r\n") + "\r\n", filename: filename, detailCount: details.length };
  }

  function csvCell(value) {
    var text = value == null ? "" : String(value);
    if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function toCsv(rows) {
    return rows.map(function (row) { return row.map(csvCell).join(","); }).join("\r\n") + "\r\n";
  }

  function parseCsv(text) {
    var rows = [];
    var row = [];
    var cell = "";
    var quoted = false;
    var source = String(text || "").replace(/^\uFEFF/, "");
    for (var i = 0; i < source.length; i++) {
      var char = source[i];
      var next = source[i + 1];
      if (quoted) {
        if (char === '"' && next === '"') { cell += '"'; i++; }
        else if (char === '"') quoted = false;
        else cell += char;
      } else if (char === '"' && cell === "") {
        quoted = true;
      } else if (char === ",") {
        row.push(cell); cell = "";
      } else if (char === "\n" || char === "\r") {
        if (char === "\r" && next === "\n") i++;
        row.push(cell); cell = "";
        if (row.some(function (value) { return clean(value) !== ""; })) rows.push(row);
        row = [];
      } else {
        cell += char;
      }
    }
    row.push(cell);
    if (row.some(function (value) { return clean(value) !== ""; })) rows.push(row);
    return rows;
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
  }

  function exportDat() {
    var result = runChecks();
    if (result.errors) {
      el("validationCard").scrollIntoView({ behavior: "smooth", block: "center" });
      showToast("Fix the required fields before creating the DAT file.", true);
      return;
    }
    var output = buildDatData();
    downloadFile(output.filename, output.text, "text/plain;charset=utf-8");
    showToast("Created " + output.filename + " with " + output.detailCount + " grouped detail line(s).");
  }

  function exportCsv() {
    if (!state.entries.length) {
      showToast("There are no certificate lines to export.", true);
      return;
    }
    var rows = [ENTRY_FIELDS];
    state.entries.forEach(function (entry) {
      rows.push(ENTRY_FIELDS.map(function (key) { return clean(entry[key]); }));
    });
    var filename = clean(state.taxpayerTin) + clean(state.taxpayerBranch) +
      pad(state.periodMonth, 2) + clean(state.periodYear) + "_SAWT_backup.csv";
    downloadFile(filename, toCsv(rows), "text/csv;charset=utf-8");
    showToast("CSV backup downloaded.");
  }

  function downloadTemplate() {
    var rows = [ENTRY_FIELDS];
    rows.push(ENTRY_FIELDS.map(function () { return ""; }));
    downloadFile("SAWT_2307_entry_template.csv", toCsv(rows), "text/csv;charset=utf-8");
    showToast("Blank CSV template downloaded.");
  }

  function importCsvFile(file) {
    if (!file) return;
    file.text().then(function (text) {
      var rows = parseCsv(text);
      if (rows.length < 2) throw new Error("The CSV has a header but no certificate lines.");
      var header = rows[0].map(function (value) { return clean(value).replace(/^\uFEFF/, ""); });
      var indices = {};
      header.forEach(function (key, index) { indices[key] = index; });
      var missing = ENTRY_FIELDS.filter(function (key) { return indices[key] === undefined; });
      if (missing.length) throw new Error("The CSV is missing columns: " + missing.join(", "));
      var imported = [];
      rows.slice(1).forEach(function (line) {
        var entry = { id: makeId() };
        ENTRY_FIELDS.forEach(function (key) { entry[key] = clean(line[indices[key]]); });
        entry.atcCode = clean(entry.atcCode).toUpperCase();
        if (ENTRY_FIELDS.some(function (key) { return clean(entry[key]) !== ""; })) imported.push(entry);
      });
      if (!imported.length) throw new Error("No non-empty certificate lines were found.");
      state.entries = state.entries.concat(imported);
      saveState();
      renderMetrics();
      updateCheckSummary();
      showToast(imported.length + " certificate line(s) imported.");
    }).catch(function (error) {
      showToast(error.message || "The CSV could not be read.", true);
    }).finally(function () {
      el("csvInput").value = "";
    });
  }

  function exportBackup() {
    var backup = {
      app: "SAWT Desk",
      version: 1,
      exportedAt: new Date().toISOString(),
      state: state
    };
    var filename = clean(state.taxpayerTin) ? clean(state.taxpayerTin) + "_SAWT_project_backup.json" : "SAWT_project_backup.json";
    downloadFile(filename, JSON.stringify(backup, null, 2) + "\n", "application/json;charset=utf-8");
    showToast("Project backup downloaded. It contains taxpayer and certificate details.");
  }

  function restoreBackup(file) {
    if (!file) return;
    file.text().then(function (text) {
      var parsed = JSON.parse(text);
      var candidate = parsed && parsed.state ? parsed.state : parsed;
      if (!candidate || !Array.isArray(candidate.entries)) throw new Error("This does not look like a SAWT Desk backup.");
      if (!window.confirm("Replace the current workspace with this backup?")) return;
      var next = copy(DEFAULT_STATE);
      Object.keys(next).forEach(function (key) {
        if (key !== "entries" && candidate[key] !== undefined) next[key] = candidate[key];
      });
      next.entries = candidate.entries.map(function (entry) {
        var row = { id: entry && entry.id ? String(entry.id) : makeId() };
        ENTRY_FIELDS.forEach(function (key) { row[key] = clean(entry && entry[key]); });
        return row;
      });
      state = next;
      syncProfileForm();
      saveState();
      renderMetrics();
      updateCheckSummary();
      showToast("Backup restored.");
    }).catch(function (error) {
      showToast(error.message || "The backup could not be restored.", true);
    }).finally(function () {
      el("restoreInput").value = "";
    });
  }

  function updateCheckSummary() {
    if (!state.entries.length) {
      el("validationCard").classList.remove("has-errors", "has-warnings");
      el("validationIcon").textContent = "✓";
      el("validationTitle").textContent = "Ready for review";
      el("validationSubtitle").textContent = "Add your filing profile and certificate lines to check the export.";
      el("validationList").hidden = true;
      return;
    }
    runChecks();
  }

  function clearWorkspace() {
    if (!window.confirm("Clear the taxpayer profile and all certificate lines from this browser? Download a backup first if you need to keep a copy.")) return;
    state = copy(DEFAULT_STATE);
    syncProfileForm();
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    saveState();
    renderMetrics();
    updateCheckSummary();
    showToast("Workspace cleared.");
  }

  function populateAtcOptions() {
    var datalist = el("atcOptions");
    datalist.innerHTML = atcEntries.map(function (item) {
      var label = item.code + (item.description ? " — " + item.description : "");
      return '<option value="' + escapeHtml(item.code) + '" label="' + escapeHtml(label) + '"></option>';
    }).join("");
  }

  function bindEvents() {
    [
      "formCode", "periodMonth", "periodYear", "taxpayerTin", "taxpayerBranch",
      "taxpayerRdo", "taxpayerRegisteredName", "taxpayerLastName",
      "taxpayerFirstName", "taxpayerMiddleName"
    ].forEach(function (key) {
      el(key).addEventListener("input", function () {
        saveState();
        updateCheckSummary();
      });
      el(key).addEventListener("change", function () {
        saveState();
        updateCheckSummary();
      });
    });

    el("addEntryBtn").addEventListener("click", openNewEntry);
    el("emptyAddBtn").addEventListener("click", openNewEntry);
    el("importBtn").addEventListener("click", function () { el("csvInput").click(); });
    el("csvInput").addEventListener("change", function () { importCsvFile(el("csvInput").files[0]); });
    el("templateBtn").addEventListener("click", downloadTemplate);
    el("backupBtn").addEventListener("click", exportBackup);
    el("restoreBtn").addEventListener("click", function () { el("restoreInput").click(); });
    el("restoreInput").addEventListener("change", function () { restoreBackup(el("restoreInput").files[0]); });
    el("csvExportBtn").addEventListener("click", exportCsv);
    el("datExportBtn").addEventListener("click", exportDat);
    el("validateBtn").addEventListener("click", function () {
      var result = runChecks();
      if (result.errors || result.warnings) el("validationCard").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    el("clearBtn").addEventListener("click", clearWorkspace);
    el("searchInput").addEventListener("input", renderEntries);
    el("sortSelect").addEventListener("change", renderEntries);
    el("entryForm").addEventListener("submit", saveEntry);
    el("closeModalBtn").addEventListener("click", closeModal);
    el("cancelModalBtn").addEventListener("click", closeModal);
    el("entryModal").addEventListener("click", function (event) {
      if (event.target === el("entryModal")) closeModal();
    });
    el("atcCodeInput").addEventListener("input", updateAtcHint);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !el("entryModal").hidden) closeModal();
    });
  }

  function init() {
    syncProfileForm();
    populateAtcOptions();
    bindEvents();
    renderMetrics();
    updateCheckSummary();
    if (!atcEntries.length) showToast("ATC lookup is unavailable. Enter codes from the certificate manually.", true);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
