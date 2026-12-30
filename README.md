# Virtual Characters Studio (VCS)

Virtual Characters Studio is an ownership-first platform for creating, orchestrating, evaluating, and operating AI-powered virtual characters and creative workflows.

VCS is being developed as an extensible international AI ecosystem. It is not presented as a finished or commercially certified product. Capability status must be established from implementation, tests, and operational evidence rather than this project description.

## Project principles

- **Ownership first:** platform workflows, agent definitions, orchestration, permissions, evaluation, business logic, and data models remain under project-owner control.
- **AI-native organization:** the target operating model is an AI-agent workforce, with Rayan as the sole human founder and owner. See the [VCS AI-Native Workforce Charter](docs/ai-native-workforce-charter.md). This is a strategic requirement, not a claim that the workforce is already implemented.
- **Replaceable providers:** external AI services are adapters; the core should not depend on a single model vendor.
- **Security by default:** least privilege, default-deny authorization, auditable sensitive operations, and explicit human approval for gated actions.
- **Durable execution:** accepted long-running work must survive client disconnection and recover safely after transient infrastructure failures.
- **Quality before speed:** reliability, security, efficiency, and scalability are release criteria.

## Architecture

See [System Architecture](docs/architecture.md) for the documented architecture principles, execution model, resilience requirements, and acceptance policy.

See the [AI-Native Workforce Charter](docs/ai-native-workforce-charter.md) for the target organizational model, end-to-end agent execution requirements, owner boundaries, delivery sequence, and acceptance criteria.

The architecture and charter documents describe target requirements as well as current design principles. They must not be read as proof that every listed component is implemented or production-verified.

## Repository status

- Default branch: `main`.
- Repository visibility: public.
- Development status: active.
- No stable release or commercial-readiness certification is declared by this README.
- The repository currently has no root dependency manifest or lockfile. Do not assume a package installation or build command from this document; inspect the relevant workflow and toolchain definitions.
- No repository license file is currently present. Public visibility does not grant permission to reuse, redistribute, or commercially exploit the source. Obtain written permission or wait for an explicit license before reuse.

## Security

Read [SECURITY.md](SECURITY.md) before reporting a vulnerability. Do not publish exploit details, credentials, personal data, or unpatched vulnerability information in public issues or discussions.

## Archive and transfer evidence

The versioned [archive](archive/) directory contains source snapshot records, export procedures, and transfer-readiness checklists. An archive document is evidence only for the exact commit and scope it identifies. A source archive is not a backup of live Cloudflare resources, databases, object storage, secrets, or customer data.

## Contribution and changes

Changes should be submitted through focused pull requests with a clear scope, security impact, test evidence, and explicit acceptance criteria. Do not include secrets, credentials, private media, customer records, or production exports in commits.

Before proposing operational changes, distinguish repository changes from Cloudflare changes. A merged pull request is not, by itself, proof of a successful deployment or migration.
