import initSqlJs from "sql.js";
import { writeFileSync } from "node:fs";

const SQL = await initSqlJs();
const db = new SQL.Database();
db.run(`
  create table users (id integer primary key, name text, signups integer);
  insert into users (name, signups) values ('Ada', 12), ('Linus', 7), ('Grace', 21);
`);
writeFileSync("data.db", Buffer.from(db.export()));
console.log("wrote data.db");
