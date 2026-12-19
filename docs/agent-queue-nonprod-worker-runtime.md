# Dedicated Agent Queue Nonprod Worker runtime

## Purpose

Prepare a separate Cloudflare Worker entrypoint for the already-provisioned Nonprod Queue and migrated Nonprod D1 schema. This is an isolated runtime integration; it does not change the public VCS Worker.

## Exact resources

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod` (`436b1bbd-a360-40f4-9777-eb7c550e0c61`)
- Queue consumer: `vcs-agent-task-dispatch-nonprod`
- Dedicated Worker name: `vcs-agent-queue-consumer-nonprod`

## Isolation guarantees

- Uses a separate entrypoint and Wrangler config; the public `src/entry.js` and `wrangler.jsonc` are unchanged.
- Contains only the exact Nonprod D1 binding and one Queue consumer.
- No Queue producer binding is configured; this Worker cannot enqueue tasks through a producer binding.
- No routes, public hostname, AI binding, R2 binding, secrets, or Production identifiers are configured.
- Queue batch handling is delegated to the fixed trusted executor and its read-only System Observer allowlist.
- Malformed/untrusted envelopes are covered by an entrypoint-level test proving they are acknowledged without D1 access.

## Important activation boundary

This change adds source, configuration, and tests only. It does not deploy the Worker or activate the Queue consumer. Deploying with:

```sh
npx wrangler deploy --config wrangler.agent-queue-nonprod-worker.jsonc
```

would create/update the dedicated Worker and activate consumption from the Nonprod Queue. That deployment must remain a separate operation with explicit owner approval after review of the deployed configuration and expected queue behavior.

There is no automatic deployment workflow for this config. Do not add this config to the Production deployment path.
