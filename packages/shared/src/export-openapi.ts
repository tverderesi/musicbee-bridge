import { writeFileSync } from "node:fs";
import { openapiJson } from "./openapi.ts";

writeFileSync(new URL("../../../docs/openapi.json", import.meta.url), openapiJson());
