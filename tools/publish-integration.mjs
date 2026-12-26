// Serve the maintainer integration kit from the site.
import { cpSync } from "node:fs";

cpSync("integration", "dist/integration", { recursive: true, filter: (p) => !/__pycache__|test_/.test(p) });
