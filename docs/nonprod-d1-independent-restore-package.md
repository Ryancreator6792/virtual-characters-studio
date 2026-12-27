# Independent Non-Production D1 Restore Package Gate

## Purpose

The package gate reconciles the complete local evidence chain for one independent Non-Production D1 durable-task restore rehearsal. It does not run Wrangler commands, contact Cloudflare, or perform remote reads or writes.

## Required inputs

Retain the exact files from one rehearsal:

- Operator metadata JSON.
- Non-executing operator plan JSON.
- Target-empty preflight validation report JSON.
- Source D1 SQL export.
- Fresh target SQL export created after the separately approved restore.
- Independent restore evidence manifest.
- Structural validation report for that evidence manifest.

All seven inputs must describe the same rehearsal ID and exact source/target database identities. The metadata file SHA-256 and byte size must agree across the plan, preflight report, and restore evidence. The source and target SQL export fingerprints must match the artifact records in the restore evidence. The evidence validator also requires the source and target table-count objects to contain exactly the canonical required durable-task table keys, with non-negative safe-integer counts and equal values; omitted or unexpected keys are rejected.

## Local package validation

After the independent restore evidence validator passes, run:

```sh
node scripts/validate-d1-independent-restore-package.mjs \
  --metadata ./artifacts/restore-metadata.json \
  --plan ./artifacts/independent-restore-plan.json \
  --preflight-report ./artifacts/target-preflight-validation.json \
  --source-export ./artifacts/source-d1-export.sql \
  --target-export ./artifacts/target-d1-after-restore.sql \
  --evidence ./artifacts/independent-restore-evidence.json \
  --evidence-validation ./artifacts/independent-restore-validation.json \
  --output ./artifacts/independent-restore-package.json
```

The package validator requires the target-preflight observation timestamp to include an explicit UTC marker (`Z`) or numeric timezone offset; timezone-less local timestamps are rejected to keep cross-machine comparisons deterministic. It recomputes SHA-256 and byte sizes from every retained input. It rejects mismatched rehearsal IDs, database identities, metadata fingerprints, target-preflight identity/query/timestamp, source/target export fingerprints, or a failed structural validation report. It also independently reruns the full restore-evidence semantic validator against the evidence JSON rather than trusting a caller-supplied `passed` report alone. The plan and preflight report must preserve their non-executing and approval-gated safety declarations.

The resulting manifest contains the exact seven-key artifact inventory, each retained input's safe basename, SHA-256 fingerprint, and byte size, not SQL row values or credential material. The exported `computePackageFingerprint` helper accepts only the exact seven required artifact keys, validates every SHA-256 digest and positive safe-integer byte size, and rejects duplicate or path-like basenames before hashing. It emits a deterministic package fingerprint using `sha256-canonical-artifact-inventory-v1`: artifact entries are sorted by key and hashed from their key, basename, SHA-256, and byte size. Recompute it with the same helper when checking a retained manifest. This detects accidental or malicious changes to the recorded inventory, but it is not a digital signature and does not authenticate the manifest author or the underlying remote operations. Basenames must be unique and contain no directory separators or path traversal. Keep all seven original input files beside the manifest; the manifest is a reconciliation index, not a replacement for the artifacts. The recorded basenames make the retained file set unambiguous without embedding absolute operator paths.

## Acceptance and limitations

A passing package means the local artifacts are internally reconciled and the supplied structural evidence report passed. It does not authenticate Cloudflare or Wrangler, prove that a remote command actually ran, establish operator identity, or independently verify remote resource state. The evidence remains operator-supplied.

A passing package is not Production disaster-recovery certification and does not authorize remote operations. Independent semantic revalidation strengthens consistency checks but does not authenticate operator-supplied database identities, restore counters, bookmarks, timestamps, or Cloudflare activity. Any actual independent-target rehearsal still requires explicit approval naming the exact source and target UUIDs before remote execution.
