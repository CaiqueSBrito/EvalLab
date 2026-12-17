const required = [
  "model",
  "case_id",
  "category",
  "prompt",
  "expected",
  "answer",
  "latency_ms",
  "input_tokens",
  "output_tokens",
  "cost_usd",
  "passed",
  "score",
  "error",
];

export function validateResults(value) {
  const issues = [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, issues: ["The file must contain a JSON object."] };
  if (
    typeof value.generated_at !== "string" ||
    Number.isNaN(Date.parse(value.generated_at))
  )
    issues.push("generated_at must be a valid ISO date string.");
  if (typeof value.source !== "string") issues.push("source must be a string.");
  if (!Array.isArray(value.rows)) issues.push("rows must be an array.");
  if (Array.isArray(value.rows))
    value.rows.forEach((row, i) => {
      const at = `Row ${i + 1}`;
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        issues.push(`${at} must be an object.`);
        return;
      }
      for (const key of required)
        if (!(key in row)) issues.push(`${at} is missing ${key}.`);
      for (const key of [
        "model",
        "case_id",
        "category",
        "prompt",
        "expected",
        "answer",
      ])
        if (typeof row[key] !== "string")
          issues.push(`${at}: ${key} must be a string.`);
      for (const key of [
        "latency_ms",
        "input_tokens",
        "output_tokens",
        "score",
      ])
        if (typeof row[key] !== "number" || !Number.isFinite(row[key]))
          issues.push(`${at}: ${key} must be a finite number.`);
      if (typeof row.score === "number" && (row.score < 0 || row.score > 1))
        issues.push(`${at}: score must be between 0 and 1.`);
      if (typeof row.latency_ms === "number" && row.latency_ms < 0)
        issues.push(`${at}: latency_ms cannot be negative.`);
      for (const key of ["input_tokens", "output_tokens"])
        if (typeof row[key] === "number" && row[key] < 0)
          issues.push(`${at}: ${key} cannot be negative.`);
      if (
        row.cost_usd !== null &&
        (typeof row.cost_usd !== "number" ||
          !Number.isFinite(row.cost_usd) ||
          row.cost_usd < 0)
      )
        issues.push(
          `${at}: cost_usd must be null or a non-negative finite number.`,
        );
      if (typeof row.passed !== "boolean")
        issues.push(`${at}: passed must be a boolean.`);
      if (row.error !== null && typeof row.error !== "string")
        issues.push(`${at}: error must be null or a string.`);
    });
  return { ok: issues.length === 0, issues };
}

export function aggregate(rows) {
  const byModel = new Map();
  for (const row of rows) {
    let item = byModel.get(row.model);
    if (!item) {
      item = {
        model: row.model,
        cases: 0,
        passed: 0,
        scoreTotal: 0,
        latencyTotal: 0,
        costTotal: 0,
        costCount: 0,
        errors: 0,
      };
      byModel.set(row.model, item);
    }
    item.cases++;
    item.passed += Number(row.passed);
    item.scoreTotal += row.score;
    item.latencyTotal += row.latency_ms;
    item.errors += Number(Boolean(row.error));
    if (row.cost_usd !== null) {
      item.costTotal += row.cost_usd;
      item.costCount++;
    }
  }
  return [...byModel.values()].map((item) => ({
    ...item,
    passRate: item.cases ? item.passed / item.cases : 0,
    meanScore: item.cases ? item.scoreTotal / item.cases : 0,
    meanLatency: item.cases ? item.latencyTotal / item.cases : 0,
    meanCost: item.costCount ? item.costTotal / item.costCount : null,
    totalKnownCost: item.costCount ? item.costTotal : null,
  }));
}

export function rankings(rows, metric = "meanScore") {
  return aggregate(rows).sort((a, b) => {
    const av = a[metric],
      bv = b[metric];
    if (av === null) return bv === null ? a.model.localeCompare(b.model) : 1;
    if (bv === null) return -1;
    const ascending =
      metric === "meanLatency" ||
      metric === "meanCost" ||
      metric === "totalKnownCost";
    return (ascending ? av - bv : bv - av) || a.model.localeCompare(b.model);
  });
}

export function csvForRows(rows) {
  const columns = [
    "model",
    "case_id",
    "category",
    "prompt",
    "expected",
    "answer",
    "latency_ms",
    "input_tokens",
    "output_tokens",
    "cost_usd",
    "passed",
    "score",
    "error",
  ];
  const cell = (value) => {
    const raw = String(value ?? "");
    // Quoting CSV cells does not stop spreadsheet apps evaluating formulas.
    const safe = /^\s*[=+@-]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    columns.map(cell).join(","),
    ...rows.map((row) => columns.map((key) => cell(row[key])).join(",")),
  ].join("\r\n");
}
