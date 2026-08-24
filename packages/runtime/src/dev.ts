/**
 * Local Inngest entrypoint: registers every manifest in the registry as an
 * Inngest function and serves them for the dev server.
 *
 *   npx inngest-cli@latest dev            # in one terminal
 *   node packages/runtime/dist/dev.js     # in another (after build)
 *
 * Then trigger `capability/<id>.requested` from the dev UI with
 * { accountId, capabilityId, version, inputs } as event data.
 */
import { createServer } from "inngest/node";
import { loadRegistry } from "./registry.js";
import { createCapabilityFunction, inngest } from "./engine.js";

const manifests = loadRegistry();
const functions = manifests.map(createCapabilityFunction);

console.log(
  `citeseen runtime: serving ${functions.length} capability function(s): ` +
    manifests.map((m) => `${m.id}@${m.version}`).join(", "),
);

const port = Number(process.env["PORT"] ?? 3111);
createServer({ client: inngest, functions }).listen(port, () => {
  console.log(`inngest handler on http://localhost:${port}`);
});
