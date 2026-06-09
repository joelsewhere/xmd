import { sqlHandler, createSqliteAdapter } from "./src/sql.ts";

export default {
  handlers: [sqlHandler],
  runtimes: [createSqliteAdapter({ file: "./data.db" })],
};
