# Local Development and Validation

## Supported runtime

The repository's GitHub Actions workflows currently use Node.js 22 for the relevant JavaScript test jobs. The root `.nvmrc` pins local development to the same major runtime.

Verify the active runtime:

```bash
node --version
```

The expected major version is Node.js 22. Use a trusted Node.js version manager or an official Node.js distribution to install it. Do not commit local runtime binaries.

## Repository setup

Clone the repository and enter its root:

```bash
git clone https://github.com/Ryancreator6792/virtual-characters-studio.git
cd virtual-characters-studio
```

If your Node.js version manager supports `.nvmrc`, select the pinned version using that manager's documented command, then verify `node --version`.

## Running focused tests

VCS currently uses Node.js built-in test files and focused GitHub Actions workflows. There is no root `package.json` or dependency lockfile, so this guide intentionally does not invent an `npm install`, `npm test`, or generic build command.

Run a specific test using the exact invocation from its owning workflow. For example, the durable Queue consumer workflow currently runs:

```bash
node --test tests/agent-task-queue-consumer.test.mjs tests/agent-task-queue-inbox-store.test.mjs tests/agent-task-queue-coordinated-lease.test.mjs
```

Other tests may require different Node flags, fixtures, or environment variables. Inspect the matching workflow under `.github/workflows/` before running them.

## Validation evidence

- Record the commit SHA tested.
- Record the exact command and exit status.
- Keep local test evidence separate from GitHub Actions results.
- A test not executed is not a passing test.
- A local test does not establish that Cloudflare resources, remote D1, Queue consumers, or production deployments work.

## Safety

Do not put secrets, API tokens, private media, customer records, or production database exports in the repository. Do not run remote migrations, production deployments, paid provider calls, or other externally visible operations as part of ordinary local validation.
