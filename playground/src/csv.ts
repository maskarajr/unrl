const FORMULA_PREFIX = /^[\t\r\n ]*[=+\-@]/;

/** RFC 4180 cell encoding plus a leading `'` for spreadsheet formula injection. */
export function csvCell(value: string): string {
  const guarded = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

export type CsvRow = {
  name: string;
  address: string;
  resolver: string;
  status: string;
};

const COLUMNS = ["name", "address", "resolver", "status"] as const;

export function toCsv(rows: readonly CsvRow[]): string {
  const lines = [
    COLUMNS.join(","),
    ...rows.map((row) => COLUMNS.map((key) => csvCell(row[key])).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
