(function () {
  "use strict";

  var FORMS = ["1700", "1701Q", "1701", "1702Q", "1702", "2550M", "2551Q", "2553"];
  var FORM_SET = {};
  FORMS.forEach(function (form) { FORM_SET[form] = true; });
  var MAX_FILE_BYTES = 25 * 1024 * 1024;
  var findings = [];
  var lastReport = null;
  var lastContent = null;
  var atcCatalog = window.BIR_ATC_CATALOG && Array.isArray(window.BIR_ATC_CATALOG.entries)
    ? window.BIR_ATC_CATALOG.entries : [];
  var atcCodes = {};
  atcCatalog.forEach(function (item) { atcCodes[String(item.code || "").toUpperCase()] = true; });

  function el(id) { return document.getElementById(id); }
  function clean(value) { return value == null ? "" : String(value).trim(); }
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function addFinding(severity, line, record, field, message) {
    findings.push({ severity: severity, line: line || 0, record: record || "File", field: field || "", message: message });
  }

  function parseRecord(line) {
    var fields = [];
    var value = "";
    var inQuotes = false;
    var closedQuote = false;
    var malformed = false;
    var message = "";

    for (var i = 0; i < line.length; i += 1) {
      var character = line.charAt(i);
      if (inQuotes) {
        if (character === '"') {
          if (line.charAt(i + 1) === '"') {
            value += '"';
            i += 1;
          } else {
            inQuotes = false;
            closedQuote = true;
          }
        } else {
          value += character;
        }
      } else if (closedQuote) {
        if (character === ",") {
          fields.push(value);
          value = "";
          closedQuote = false;
        } else if (character !== " " && character !== "\t") {
          malformed = true;
          message = "Unexpected character after a closing quote.";
          value += character;
          closedQuote = false;
        }
      } else if (character === ",") {
        fields.push(value);
        value = "";
      } else if (character === '"') {
        if (value.length === 0) {
          inQuotes = true;
        } else {
          malformed = true;
          message = "A quote appears inside an unquoted field.";
          value += character;
        }
      } else {
        value += character;
      }
    }

    if (inQuotes) {
      malformed = true;
      message = "Quoted field is not closed on this record line.";
    }
    fields.push(value);
    return { fields: fields, malformed: malformed, message: message };
  }

  function parsePeriod(value) {
    var match = /^(\d{2})\/(\d{4})$/.exec(clean(value));
    if (!match) return null;
    var month = Number(match[1]);
    var year = Number(match[2]);
    if (month < 1 || month > 12 || year < 1900) return null;
    return { text: match[1] + "/" + match[2], month: month, year: year };
  }

  function validateName(fields, start, line, record, required) {
    var labels = ["Registered name", "Last name", "First name", "Middle name"];
    var combined = "";
    for (var i = 0; i < labels.length; i += 1) {
      var value = clean(fields[start + i]);
      combined += value;
      if (value.length > (i === 0 ? 50 : 30)) {
        addFinding("error", line, record, labels[i], "Exceeds the published field width.");
      }
      if (value && !/^[\x20-\x7E]*$/.test(value)) {
        addFinding("error", line, record, labels[i], "Contains a character outside the printable ASCII range checked by the v7.4 routine.");
      }
      if (/[\"&',|]/.test(value)) {
        addFinding("error", line, record, labels[i], "Contains a character rejected by the v7.4 routine (quote, ampersand, apostrophe, comma, or vertical bar).");
      }
    }
    if (required && !clean(combined)) {
      addFinding("error", line, record, "Name", "At least one name field must be filled in.");
    }
  }

  function validateColumnCount(fields, min, max, line, record) {
    if (fields.length < min) {
      addFinding("error", line, record, "Columns", "Expected at least " + min + " fields, but found " + fields.length + ".");
    }
    if (fields.length > max) {
      for (var i = max; i < fields.length; i += 1) {
        if (clean(fields[i])) {
          addFinding("error", line, record, "Extra column " + (i + 1), "Unexpected non-empty field after the defined record fields.");
        }
      }
    }
  }

  function checkFormCode(value, prefix, line, record) {
    var code = clean(value).toUpperCase();
    if (code.charAt(0) !== prefix || !FORM_SET[code.slice(1)]) {
      addFinding("error", line, record, "Form type code", "Expected " + prefix + " followed by a SAWT form listed in RMC No. 15-2025 Annex A.");
      return "";
    }
    return code.slice(1);
  }

  function parseMoney(value, maxWholeDigits, allowZero) {
    var raw = clean(value);
    var whole = maxWholeDigits === 11 ? "\\d{1,11}" : "\\d{1,2}";
    if (!new RegExp("^" + whole + "(?:\\.\\d{1,2})?$").test(raw)) return null;
    var number = Number(raw);
    if (!Number.isFinite(number) || number < 0 || (!allowZero && number === 0)) return null;
    return Math.round(number * 100);
  }

  function validateTin(value, line, record, field) {
    var tin = clean(value);
    if (!/^\d{9}$/.test(tin)) {
      addFinding("error", line, record, field, "Must contain exactly 9 digits.");
      return false;
    }
    if (tin === "111111111" || tin === "999999999") {
      addFinding("error", line, record, field, "Uses a placeholder TIN rejected by the v7.4 routine.");
      return false;
    }
    if (["0", "1", "2", "3", "9"].indexOf(tin.charAt(0)) === -1) {
      addFinding("error", line, record, field, "The first digit is outside the values checked by the v7.4 routine.");
      return false;
    }
    return true;
  }

  function validateTextValue(value, maxLength, line, record, field) {
    var text = clean(value);
    if (text.length > maxLength) addFinding("error", line, record, field, "Exceeds the published width of " + maxLength + " characters.");
    if (text && !/^[\x20-\x7E]*$/.test(text)) {
      addFinding("error", line, record, field, "Contains a character outside the printable ASCII range checked by the v7.4 routine.");
    }
    if (/[\"&',|]/.test(text)) {
      addFinding("error", line, record, field, "Contains a character rejected by the v7.4 routine (quote, ampersand, apostrophe, comma, or vertical bar).");
    }
  }

  function validateText(text, filename) {
    findings = [];
    var normalized = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var physicalLines = normalized.split("\n");
    while (physicalLines.length && physicalLines[physicalLines.length - 1] === "") physicalLines.pop();
    var records = [];
    var header = null;
    var headerLine = 0;
    var formCode = "";
    var period = null;
    var taxpayerTin = "";
    var taxpayerBranch = "";
    var detailRows = [];
    var controlRows = [];
    var phase = "before-header";
    var detailBaseCents = 0;
    var detailTaxCents = 0;
    var detailAmountsValid = true;
    var sequenceNumbers = {};

    if (!normalized.trim()) {
      addFinding("error", 0, "File", "Content", "The file is empty.");
    }
    if (filename && !/\.dat$/i.test(filename)) {
      addFinding("warning", 0, "File", "Filename", "This file does not use a .DAT extension.");
    }

    physicalLines.forEach(function (physicalLine, index) {
      var lineNumber = index + 1;
      if (!physicalLine.trim()) {
        addFinding("error", lineNumber, "File", "Record", "Blank lines are not valid SAWT records.");
        return;
      }
      var parsed = parseRecord(physicalLine);
      if (parsed.malformed) addFinding("error", lineNumber, "File", "CSV quoting", parsed.message);
      var fields = parsed.fields;
      records.push({ line: lineNumber, fields: fields });
      var code = clean(fields[0]).toUpperCase();

      if (code.charAt(0) === "H") {
        if (lineNumber !== 1) addFinding("error", lineNumber, code, "Record order", "The HSAWT header must be the first record.");
        if (header) addFinding("error", lineNumber, code, "Header", "Only one header record is allowed.");
        if (code !== "HSAWT") addFinding("error", lineNumber, code, "Record type", "Expected HSAWT.");
        header = fields;
        headerLine = lineNumber;
        phase = "after-header";
        validateColumnCount(fields, 10, 14, lineNumber, code);
        formCode = checkFormCode(fields[1], "H", lineNumber, code);
        validateTin(fields[2], lineNumber, code, "Claimant TIN");
        taxpayerTin = clean(fields[2]);
        if (!/^\d{4}$/.test(clean(fields[3]))) {
          addFinding("error", lineNumber, code, "Branch code", "Must contain four digits under the published Annex A header width.");
        }
        taxpayerBranch = clean(fields[3]);
        validateName(fields, 4, lineNumber, code, true);
        period = parsePeriod(fields[8]);
        if (!period) addFinding("error", lineNumber, code, "Return period", "Use a valid MM/YYYY period.");
        else if ((formCode === "1701Q" || formCode === "1702Q" || formCode === "2551Q") && [3, 6, 9, 12].indexOf(period.month) === -1) {
          addFinding("warning", lineNumber, code, "Return period", "For a quarterly return, the period month is usually March, June, September, or December.");
        } else if (["1700", "1701", "1702"].indexOf(formCode) !== -1 && period.month !== 12) {
          addFinding("warning", lineNumber, code, "Return period", "For an annual income tax return, confirm that the return period is December.");
        }
        if (!/^\d{3}$/.test(clean(fields[9]))) {
          addFinding("error", lineNumber, code, "RDO code", "Must contain three digits.");
        }
      } else if (code.charAt(0) === "D") {
        if (!header) addFinding("error", lineNumber, code || "Detail", "Record order", "A header must appear before detail records.");
        if (phase === "after-control") addFinding("error", lineNumber, code, "Record order", "Detail records cannot follow the control record.");
        if (code !== "DSAWT") addFinding("error", lineNumber, code, "Record type", "Expected DSAWT.");
        phase = phase === "after-control" ? phase : "details";
        detailRows.push({ line: lineNumber, fields: fields });
        validateColumnCount(fields, 15, 20, lineNumber, code);
        var detailForm = checkFormCode(fields[1], "D", lineNumber, code);
        if (formCode && detailForm && detailForm !== formCode) {
          addFinding("error", lineNumber, code, "Form type code", "Does not match the header form code.");
        }

        if (!/^\d{1,7}$/.test(clean(fields[2]))) {
          addFinding("error", lineNumber, code, "Sequence number", "Must contain one to seven digits.");
        } else if (Number(clean(fields[2])) < 1) {
          addFinding("error", lineNumber, code, "Sequence number", "Must be greater than zero.");
        } else if (sequenceNumbers[clean(fields[2])]) {
          addFinding("warning", lineNumber, code, "Sequence number", "This sequence number appears more than once.");
        } else {
          sequenceNumbers[clean(fields[2])] = true;
        }
        validateTin(fields[3], lineNumber, code, "Withholding agent TIN");
        if (!/^\d{4}$/.test(clean(fields[4]))) {
          addFinding("error", lineNumber, code, "Branch code", "Must contain four digits under the published Annex A detail width.");
        }
        validateName(fields, 5, lineNumber, code, true);
        var detailPeriod = parsePeriod(fields[9]);
        if (!detailPeriod) {
          addFinding("error", lineNumber, code, "Return period", "Use a valid MM/YYYY period.");
        } else if (period && detailPeriod.text !== period.text) {
          addFinding("error", lineNumber, code, "Return period", "Does not match the header return period.");
        }
        validateTextValue(fields[10], 50, lineNumber, code, "Nature of income");

        var atc = clean(fields[11]).toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(atc)) {
          addFinding("error", lineNumber, code, "ATC code", "Must contain five letters or digits.");
        } else if (!atcCodes[atc]) {
          addFinding("warning", lineNumber, code, "ATC code", "Not found in the bundled reference list. The list may not include later BIR patches; confirm the current code with BIR.");
        }

        var rateCents = parseMoney(fields[12], 2, false);
        if (rateCents === null || rateCents > 9999) {
          addFinding("error", lineNumber, code, "Tax rate", "Must be greater than zero and no more than 99.99, with up to two decimal places.");
        }
        var baseCents = parseMoney(fields[13], 11, false);
        if (baseCents === null) {
          addFinding("error", lineNumber, code, "Income payment", "Must be greater than zero, with up to 11 whole digits and two decimal places.");
          detailAmountsValid = false;
        } else {
          detailBaseCents += baseCents;
        }
        var taxCents = parseMoney(fields[14], 11, false);
        if (taxCents === null) {
          addFinding("error", lineNumber, code, "Tax withheld", "Must be greater than zero, with up to 11 whole digits and two decimal places.");
          detailAmountsValid = false;
        } else {
          detailTaxCents += taxCents;
        }
        if (baseCents !== null && taxCents !== null && taxCents > baseCents) {
          addFinding("warning", lineNumber, code, "Tax withheld", "Exceeds the income payment amount; confirm both amounts against Form 2307.");
        }
      } else if (code.charAt(0) === "C") {
        if (!header) addFinding("error", lineNumber, code || "Control", "Record order", "A header must appear before the control record.");
        if (controlRows.length) addFinding("error", lineNumber, code, "Control record", "Only one CSAWT control record is allowed.");
        controlRows.push({ line: lineNumber, fields: fields });
        phase = "after-control";
        if (code !== "CSAWT") addFinding("error", lineNumber, code, "Record type", "Expected CSAWT.");
        validateColumnCount(fields, 7, 11, lineNumber, code);
        var controlForm = checkFormCode(fields[1], "C", lineNumber, code);
        if (formCode && controlForm && controlForm !== formCode) {
          addFinding("error", lineNumber, code, "Form type code", "Does not match the header form code.");
        }
        validateTin(fields[2], lineNumber, code, "Claimant TIN");
        if (taxpayerTin && clean(fields[2]) !== taxpayerTin) {
          addFinding("error", lineNumber, code, "Claimant TIN", "Does not match the header TIN.");
        }
        if (!/^\d{4}$/.test(clean(fields[3]))) {
          addFinding("error", lineNumber, code, "Branch code", "Must contain four digits under the published Annex A width.");
        }
        if (taxpayerBranch && clean(fields[3]) !== taxpayerBranch) {
          addFinding("error", lineNumber, code, "Branch code", "Does not match the header branch code.");
        }
        var controlPeriod = parsePeriod(fields[4]);
        if (!controlPeriod) {
          addFinding("error", lineNumber, code, "Return period", "Use a valid MM/YYYY period.");
        } else if (period && controlPeriod.text !== period.text) {
          addFinding("error", lineNumber, code, "Return period", "Does not match the header return period.");
        }
        var controlBaseCents = parseMoney(fields[5], 11, true);
        if (controlBaseCents === null) {
          addFinding("error", lineNumber, code, "Income payment total", "Must be a non-negative amount with up to 11 whole digits and two decimal places.");
        }
        var controlTaxCents = parseMoney(fields[6], 11, true);
        if (controlTaxCents === null) {
          addFinding("error", lineNumber, code, "Tax withheld total", "Must be a non-negative amount with up to 11 whole digits and two decimal places.");
        }
        if (detailRows.length && detailAmountsValid && controlBaseCents !== null) {
          var baseDifference = Math.abs(controlBaseCents - detailBaseCents);
          if (baseDifference > 200) {
            addFinding("error", lineNumber, code, "Income payment total", "Differs from the detail sum by more than the v7.4 routine's 2.00 control-total tolerance.");
          } else if (baseDifference > 0) {
            addFinding("warning", lineNumber, code, "Income payment total", "Differs from the detail sum, but is within the v7.4 routine's 2.00 tolerance.");
          }
        }
        if (detailRows.length && detailAmountsValid && controlTaxCents !== null) {
          var taxDifference = Math.abs(controlTaxCents - detailTaxCents);
          if (taxDifference > 200) {
            addFinding("error", lineNumber, code, "Tax withheld total", "Differs from the detail sum by more than the v7.4 routine's 2.00 control-total tolerance.");
          } else if (taxDifference > 0) {
            addFinding("warning", lineNumber, code, "Tax withheld total", "Differs from the detail sum, but is within the v7.4 routine's 2.00 tolerance.");
          }
        }
      } else {
        addFinding("error", lineNumber, code || "File", "Record type", "Expected an HSAWT, DSAWT, or CSAWT record.");
      }
    });

    if (!header) addFinding("error", 1, "HSAWT", "Header", "No header record was found.");
    if (header && headerLine !== 1) addFinding("error", headerLine, "HSAWT", "Record order", "The header must be the first record in the file.");
    if (!detailRows.length) addFinding("error", records.length ? records[records.length - 1].line : 0, "DSAWT", "Details", "At least one detail record is required.");
    if (!controlRows.length) addFinding("error", records.length ? records[records.length - 1].line : 0, "CSAWT", "Control", "A control record is required.");

    var errorCount = findings.filter(function (item) { return item.severity === "error"; }).length;
    var warningCount = findings.filter(function (item) { return item.severity === "warning"; }).length;
    return {
      filename: filename || "SAWT.DAT",
      recordCount: records.length,
      detailCount: detailRows.length,
      formCode: formCode,
      period: period ? period.text : "",
      errorCount: errorCount,
      warningCount: warningCount,
      findings: findings.slice()
    };
  }

  function decodeFile(buffer) {
    var bytes = new Uint8Array(buffer);
    var encoding = "windows-1252";
    if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) encoding = "utf-8";
    else if (bytes.length >= 2 && bytes[0] === 255 && bytes[1] === 254) encoding = "utf-16le";
    else if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) encoding = "utf-16be";
    try {
      return new TextDecoder(encoding).decode(bytes);
    } catch (error) {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }

  function formatBytes(size) {
    if (size < 1024) return size + " bytes";
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + " KB";
    return (size / (1024 * 1024)).toFixed(2) + " MB";
  }

  function renderFindings() {
    var filter = el("severityFilter").value;
    var visible = findings.filter(function (item) { return filter === "all" || item.severity === filter; });
    var body = el("issuesBody");
    body.innerHTML = visible.map(function (item) {
      var line = item.line ? String(item.line) : "—";
      var field = item.record + (item.field ? " · " + item.field : "");
      return "<tr class=\"" + item.severity + "\"><td><span class=\"severity-tag " + item.severity + "\">" + item.severity + "</span></td><td>" +
        escapeHtml(line) + "</td><td>" + escapeHtml(field) + "</td><td>" + escapeHtml(item.message) + "</td></tr>";
    }).join("");
    el("issuesEmpty").hidden = visible.length !== 0;
    el("issuesTableWrap").hidden = visible.length === 0;
  }

  function renderReport(report, file) {
    var card = el("statusCard");
    card.classList.toggle("has-errors", report.errorCount > 0);
    card.classList.toggle("has-warnings", report.errorCount === 0 && report.warningCount > 0);
    el("statusIcon").textContent = report.errorCount ? "!" : (report.warningCount ? "!" : "✓");
    el("statusTitle").textContent = report.errorCount
      ? report.errorCount + " error" + (report.errorCount === 1 ? "" : "s") + " found"
      : (report.warningCount ? "Review " + report.warningCount + " warning" + (report.warningCount === 1 ? "" : "s") : "No issues found by these checks");
    el("statusSubtitle").textContent = report.errorCount
      ? "Resolve the listed items, then run the official BIR validator before filing."
      : (report.warningCount ? "Review the warnings and verify the file with the official BIR validator." : "The records passed these local checks. This is not BIR certification.");
    el("summaryCounts").hidden = false;
    el("summaryCounts").textContent = report.recordCount + " records  ·  " + report.detailCount + " details  ·  " +
      report.errorCount + " errors  ·  " + report.warningCount + " warnings";
    el("fileInfo").hidden = false;
    el("fileName").textContent = file.name;
    el("fileMeta").textContent = formatBytes(file.size) + (report.formCode ? " · Form " + report.formCode : "") + (report.period ? " · Period " + report.period : "");
    el("viewContentBtn").hidden = lastContent === null;
    el("viewReportBtn").hidden = false;
    el("issuesCard").hidden = false;
    el("downloadReportBtn").hidden = false;
    renderFindings();
  }

  function safeReportText(report) {
    var status = report.errorCount ? "ERRORS FOUND" : (report.warningCount ? "WARNINGS FOUND" : "NO LOCAL ISSUES FOUND");
    var lines = [
      "SAWT Desk local preflight report",
      "File: " + report.filename,
      "Status: " + status,
      "Records: " + report.recordCount,
      "Detail records: " + report.detailCount,
      "Form: " + (report.formCode || "not identified"),
      "Return period: " + (report.period || "not identified"),
      "Errors: " + report.errorCount,
      "Warnings: " + report.warningCount,
      "",
      "This local report does not certify the file or confirm BIR acceptance.",
      ""
    ];
    if (!report.findings.length) lines.push("No issues were found by these local checks.");
    report.findings.forEach(function (item) {
      lines.push((item.severity.toUpperCase()) + " | line " + (item.line || "—") + " | " + item.record +
        (item.field ? " / " + item.field : "") + " | " + item.message);
    });
    return lines.join("\r\n");
  }

  function downloadReport() {
    if (!lastReport) return;
    var blob = new Blob([safeReportText(lastReport)], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = (lastReport.filename.replace(/\.dat$/i, "") || "SAWT") + "-validation-report.txt";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  async function handleFile(file) {
    if (!file) return;
    lastContent = null;
    el("viewContentBtn").hidden = true;
    el("viewContentBtn").textContent = "View DAT contents";
    el("datContentPanel").hidden = true;
    el("datContentView").value = "";
    el("viewReportBtn").hidden = true;
    el("viewReportBtn").textContent = "View report";
    el("reportContentPanel").hidden = true;
    el("reportContentView").value = "";
    if (file.size > MAX_FILE_BYTES) {
      findings = [];
      addFinding("error", 0, "File", "File size", "The file is larger than the 25 MB local processing limit.");
      lastReport = {
        filename: file.name, recordCount: 0, detailCount: 0, formCode: "", period: "",
        errorCount: 1, warningCount: 0, findings: findings.slice()
      };
      renderReport(lastReport, file);
      return;
    }
    try {
      var decoded = decodeFile(await file.arrayBuffer());
      lastContent = decoded;
      lastReport = validateText(decoded, file.name);
      renderReport(lastReport, file);
    } catch (error) {
      lastContent = null;
      findings = [];
      addFinding("error", 0, "File", "Read", "The file could not be read by this browser.");
      lastReport = {
        filename: file.name, recordCount: 0, detailCount: 0, formCode: "", period: "",
        errorCount: 1, warningCount: 0, findings: findings.slice()
      };
      renderReport(lastReport, file);
    }
  }

  function resetPage() {
    el("datFileInput").value = "";
    el("fileInfo").hidden = true;
    el("issuesCard").hidden = true;
    el("datContentPanel").hidden = true;
    el("datContentView").value = "";
    el("reportContentPanel").hidden = true;
    el("reportContentView").value = "";
    el("viewContentBtn").hidden = true;
    el("viewContentBtn").textContent = "View DAT contents";
    el("viewReportBtn").hidden = true;
    el("viewReportBtn").textContent = "View report";
    el("downloadReportBtn").hidden = true;
    el("summaryCounts").hidden = true;
    el("statusCard").classList.remove("has-errors", "has-warnings");
    el("statusIcon").textContent = "i";
    el("statusTitle").textContent = "Ready to check";
    el("statusSubtitle").textContent = "Select a SAWT .DAT file to begin.";
    findings = [];
    lastReport = null;
    lastContent = null;
  }

  function toggleContentView() {
    if (lastContent === null) return;
    var panel = el("datContentPanel");
    var shouldShow = panel.hidden;
    if (shouldShow) el("datContentView").value = lastContent;
    panel.hidden = !shouldShow;
    el("viewContentBtn").textContent = shouldShow ? "Hide DAT contents" : "View DAT contents";
  }

  function toggleReportView() {
    if (!lastReport) return;
    var panel = el("reportContentPanel");
    var shouldShow = panel.hidden;
    if (shouldShow) el("reportContentView").value = safeReportText(lastReport);
    panel.hidden = !shouldShow;
    el("viewReportBtn").textContent = shouldShow ? "Hide report" : "View report";
  }

  function setup() {
    var input = el("datFileInput");
    var dropZone = el("dropZone");
    input.addEventListener("change", function () { handleFile(input.files && input.files[0]); });
    el("resetBtn").addEventListener("click", resetPage);
    el("viewContentBtn").addEventListener("click", toggleContentView);
    el("viewReportBtn").addEventListener("click", toggleReportView);
    el("severityFilter").addEventListener("change", renderFindings);
    el("downloadReportBtn").addEventListener("click", downloadReport);
    ["dragenter", "dragover"].forEach(function (eventName) {
      dropZone.addEventListener(eventName, function (event) {
        event.preventDefault();
        event.stopPropagation();
        dropZone.classList.add("is-dragging");
      });
    });
    ["dragleave", "drop"].forEach(function (eventName) {
      dropZone.addEventListener(eventName, function (event) {
        event.preventDefault();
        event.stopPropagation();
        dropZone.classList.remove("is-dragging");
      });
    });
    dropZone.addEventListener("drop", function (event) {
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      handleFile(file);
    });
  }

  setup();
}());
