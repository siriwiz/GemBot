import { tableFromFile } from "./document-work";

const identifier = value => '"' + value.replaceAll('"', '""') + '"';

export async function queryTables(files, sql, signal) {
  if (!Array.isArray(files) || !files.length || files.length > 4 || typeof sql !== "string" || sql.length > 6000 ||
    !/^\s*(select|with)\b/i.test(sql) || /;/.test(sql)) throw new Error("Provide 1–4 attachments and one SELECT or WITH query.");
  const tables = files.map((file, index) => ({ ...tableFromFile(file.name, file.text, file.sheet), name: "table_" + (index + 1) }));
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const instance = await DuckDBInstance.create(":memory:", { enable_external_access: "false", autoload_known_extensions: "false", autoinstall_known_extensions: "false", memory_limit: "96MB", threads: "1" });
  const db = await instance.connect();
  const interrupt = () => db.interrupt();
  signal.addEventListener("abort", interrupt, { once: true });
  try {
    signal.throwIfAborted();
    for (const table of tables) {
      const names = new Set();
      table.columns = table.columns.map((column, index) => {
        let name = column.replace(/\0/g, "").slice(0, 100) || "column_" + (index + 1);
        const base = name.slice(0, 90);
        for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = base + "_" + suffix;
        names.add(name.toLowerCase());
        return name;
      });
      const types = table.columns.map((_, index) => table.rows.some(row => row[index] != null && row[index] !== "") && table.rows.every(row => row[index] == null || row[index] === "" ||
        (typeof row[index] === "number" || typeof row[index] === "string" && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(row[index])) && Number.isFinite(Number(row[index]))) ? "DOUBLE" : "VARCHAR");
      await db.run("CREATE TABLE " + table.name + " (" + table.columns.map((name, index) => identifier(name) + " " + types[index]).join(", ") + ")");
      const statement = await db.prepare("INSERT INTO " + table.name + " VALUES (" + table.columns.map(() => "?").join(", ") + ")");
      try {
        await db.run("BEGIN");
        for (const row of table.rows) {
          signal.throwIfAborted();
          statement.bind(table.columns.map((_, index) => {
            const value = row[index];
            if (value == null || value === "") return null;
            return types[index] === "DOUBLE" ? Number(value) : (typeof value === "object" ? JSON.stringify(value) : String(value)).slice(0, 8000);
          }));
          await statement.run();
        }
        await db.run("COMMIT");
      } finally { statement.destroySync(); }
    }
    const result = await db.run("SELECT * FROM (" + sql + ") AS prism_result LIMIT 201");
    try {
      const rows = await result.getRowObjectsJson();
      return { tables: tables.map(({ name, columns, rows, partial }) => ({ name, columns, rowCount: rows.length, partial })), columns: result.columnNames(), rows: rows.slice(0, 200), truncated: rows.length > 200 };
    } finally { result.closeSync(); }
  } finally {
    signal.removeEventListener("abort", interrupt);
    db.closeSync();
    instance.closeSync();
  }
}

