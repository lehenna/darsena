// What the adapter uses from node:sqlite, on top of SQLite compiled to WebAssembly.
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';

let engine: SqlJsStatic;
export const useSqlJs = (loaded: SqlJsStatic) => void (engine = loaded);

export type SQLOutputValue = SqlValue;

export class DatabaseSync {
  private db: Database = new engine.Database();

  exec(sql: string) {
    this.db.exec(sql);
  }

  prepare(sql: string) {
    const all = (...args: SqlValue[]) => {
      const statement = this.db.prepare(sql);
      statement.bind(args);
      const rows = [];
      while (statement.step()) rows.push(statement.getAsObject());
      statement.free();
      return rows;
    };
    return {
      all,
      get: (...args: SqlValue[]) => all(...args)[0],
      run: (...args: SqlValue[]) => {
        this.db.run(sql, args);
        return { changes: this.db.getRowsModified() };
      },
    };
  }

  close() {
    this.db.close();
  }
}
