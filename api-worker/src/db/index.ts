// PostgreSQL Client Wrapper for Token2Money
import { pgdb } from "@skimtoken/shared-worker-kit/db/pgdb";
import { Env } from "../types";

export function getDb(env: Env) {
  return pgdb(env.DB);
}
