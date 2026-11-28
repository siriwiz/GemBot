import os from "node:os";
import path from "node:path";
import { lstat, open, mkdtemp, writeFile, rm } from "node:fs/promises";
import { DuckDBInstance } from "@duckdb/node-api";
import initSqlite from "sql.js/dist/sql-wasm-inline.js";

const ident = name => '"' + name.replaceAll('"', '""') + '"';
const literal = value => "'" + value.replaceAll("'", "''") + "'";

async function snapshot(target) {
  const original = await lstat(target.file, {bigint:true});
  const handle = await open(target.file, "r");
  try {
    const stat = await handle.stat({bigint:true});
    if (!original.isFile() || !stat.isFile() || stat.ino !== original.ino || (original.dev !== 0n && stat.dev !== original.dev) || stat.nlink !== 1n || stat.size > 32 * 1024 * 1024) throw new Error("Choose an ordinary data file up to 32 MB.");
    const bytes = Buffer.alloc(Number(stat.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== bytes.length || (await handle.stat({bigint:true})).mtimeNs !== stat.mtimeNs) throw new Error("Data file changed during the read.");
    return bytes;
  } finally { await handle.close(); }
}

async function importSqlite(db, bytes, prefix, signal) {
  const SQL = await initSqlite();
  const sqlite = new SQL.Database(bytes);
  const tables = [];
  try {
    const names = sqlite.exec("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND name NOT LIKE 'sqlite_%'")[0]?.values ?? [];
    if (names.length > 64) throw new Error("SQLite input exceeds 64 tables.");
    for (const [name] of names) {
      signal.throwIfAborted();
      const table = prefix + "_" + name;
      const columns = sqlite.exec("PRAGMA table_info(" + ident(name) + ")")[0].values;
      const types = columns.map(([, , type]) => /INT/i.test(type) ? "BIGINT" : /REAL|FLOAT|DOUBLE|NUMERIC|DECIMAL/i.test(type) ? "DOUBLE" : /BLOB/i.test(type) ? "BLOB" : "VARCHAR");
      await db.run("CREATE TABLE " + ident(table) + "(" + columns.map((c,i) => ident(c[1]) + " " + types[i]).join(",") + ")");
      const insert = await db.prepare("INSERT INTO " + ident(table) + " VALUES (" + columns.map(() => "?").join(",") + ")");
      const rows = sqlite.prepare("SELECT " + columns.map(c => ident(c[1])).join(",") + " FROM " + ident(name));
      try {
        while (rows.step()) {
          signal.throwIfAborted();
          insert.bind(rows.get(null, {useBigInt:true}).map((v,i) => v == null || types[i] !== "VARCHAR" ? v : String(v)));
          await insert.run();
        }
      } finally { rows.free(); insert.destroySync(); }
      tables.push(table);
    }
    return tables;
  } finally { sqlite.close(); }
}

export async function queryProjectData({ sql, paths }, resolve, cancel) {
  if (paths == null && typeof sql === "string") {
    paths = [];
    // Bind single-quoted project filenames in FROM/JOIN positions before user SQL runs.
    sql = sql.replace(/\b(from|join)\s+'((?:[^']|'')+\.(?:csv|json|parquet|sqlite3?|db))'/gi, (_, clause, quoted) => {
      const file = quoted.replaceAll("''", "'");
      if (!paths.includes(file)) paths.push(file);
      const alias = "table_" + (paths.indexOf(file) + 1);
      if (/\.(sqlite3?|db)$/i.test(file)) throw new Error("For SQLite supply paths and query table_1_<table>.");
      return clause + " " + alias;
    });
  }
  if (!Array.isArray(paths) || !paths.length || paths.length > 4 || typeof sql !== "string" || sql.length > 6000 || !/^\s*(SELECT|WITH)\b/i.test(sql) || sql.includes(";")) throw new Error("Supply 1–4 project paths and one SELECT query.");
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(30000)]);
  const temp = await mkdtemp(path.join(os.tmpdir(), "gembot-query-"));
  let instance, db;
  const interrupt = () => db?.interrupt();
  try {
    instance = await DuckDBInstance.create(":memory:", { threads:"1", memory_limit:"128MB", max_temp_directory_size:"0B", autoload_known_extensions:"false", autoinstall_known_extensions:"false" });
    db = await instance.connect();
    signal.addEventListener("abort", interrupt, {once:true});
    const tables = [];
    for (const [i, input] of paths.entries()) {
      signal.throwIfAborted();
      const target = await resolve(input);
      const ext = path.extname(target.relative).toLowerCase();
      const prefix = "table_" + (i+1);
      const reader = { ".csv":"read_csv_auto", ".json":"read_json_auto", ".parquet":"read_parquet" }[ext];
      if (!reader && ![".db",".sqlite",".sqlite3"].includes(ext)) throw new Error("Unsupported project data format.");
      const bytes = await snapshot(target);
      if (reader) {
        const filename = path.join(temp, prefix + ext);
        await writeFile(filename, bytes);
        await db.run("CREATE TABLE " + prefix + " AS SELECT * FROM " + reader + "(" + literal(filename) + ")");
        tables.push(prefix);
      } else tables.push(...await importSqlite(db, bytes, prefix, signal));
    }
    await db.run("SET enable_external_access=false");
    await db.run("SET lock_configuration=true");
    signal.throwIfAborted();
    let result;
    try {
      result = await db.run("SELECT * FROM (" + sql + ") AS result LIMIT 201");
    } catch (error) {
      if (signal.aborted || !tables.length || /^Permission Error:/i.test(error?.message || "")) throw error;
      let hint = "";
      try {
        const schemaRes = await db.run("SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'main' ORDER BY table_name, ordinal_position");
        try {
          const cols = await schemaRes.getRowObjectsJson();
          const byTable = new Map();
          for (const col of cols) {
            if (!byTable.has(col.table_name)) byTable.set(col.table_name, []);
            byTable.get(col.table_name).push(`${col.column_name}:${col.data_type}`);
          }
          const summary = tables.map(name => `${name}(${(byTable.get(name) || []).join(", ")})`).join("; ");
          if (summary) hint = "\nLoaded tables & columns: " + summary.slice(0, 1200);
        } finally { schemaRes.closeSync(); }
      } catch {}
      throw new Error((error?.message || "SQL query failed.") + hint);
    }
    try {
      const rows = await result.getRowObjectsJson();
      return {tables, columns:result.columnNames(), rows:rows.slice(0,200), truncated:rows.length > 200};
    } finally { result.closeSync(); }
  } finally {
    signal.removeEventListener("abort", interrupt);
    db?.closeSync();
    instance?.closeSync();
    await rm(temp, {recursive:true,force:true});
  }
}
