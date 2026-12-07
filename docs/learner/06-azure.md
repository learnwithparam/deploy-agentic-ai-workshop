# Step 6: Azure

The app takes requests for a law firm. An AI agent sorts each request and then waits for a lawyer. For example, a lawyer declines a case and the agent drafts the letter.

The agent pauses for a lawyer, sometimes for days. The app also needs three secrets to start. So the app runs as a container on Azure, and Key Vault holds the secrets.

## Problem

The app needs three private values to run. They are the database address, a sign-in key and a model key.

The quick way is to type them into the app settings. Anyone who may read the settings can then read all three.

A lawyer at the firm must also decide each request. A request may sit for days while you ship new versions.

## What you build

- a container app that runs the web app.
- a Key Vault that holds the three values.
- an identity that lets the app read the vault.
- a Postgres database that also holds the paused work.

On your laptop [floci-az](https://github.com/floci-io/floci-az) plays Azure. It runs your app and database as real containers.

## How it works

<!-- canvas -->
![Keep secrets out of an Azure container app.](../images/canvas/keep-secrets-out-of-an-azure-container-app.svg)

> **Shows:** an Azure project that holds the app and its secrets. The app reads its secrets from the project, not from the code.
<!-- /canvas -->

```mermaid
flowchart LR
    Person[Client or lawyer] --> App[Container app]
    App -->|asks for a secret| Vault[Key Vault]
    App -->|rows and paused work| DB[(Postgres)]
    App --> Model[Model]
```

The settings hold a pointer to each secret. The value stays in the vault. Azure hands it to the app each time the app starts.

The agent saves its place in Postgres each time it stops. A new copy of the app reads that place and carries on.

Read these files in `targets/06-azure`:

- `infra.bicep` is the base. For example, it holds the vault and the database.
- `app.bicep` describes the container app.
- `Dockerfile` builds the app's image.
- `image/patch.ts` lets sign-in accept the address Azure gives you.
- `compose.yml` starts floci-az.

Bicep is the usual tool on Azure. On Azure the command that sends it is:

```bash
az deployment group create --resource-group <your group> --template-file targets/06-azure/infra.bicep
```

## Build it

First the broken way. The values go into the app settings.

```bash
NAIVE=1 bun run up azure
NAIVE=1 bun run verify azure
```

The check reads the app settings the way any reader can. It finds all three values and fails.

Take it down, then deploy the fixed way:

```bash
bun run down azure
bun run up azure
```

Under the hood `up` builds the image and starts floci-az. It deploys `infra.bicep` and writes the three secrets into the vault. On Azure you would write each one with the Key Vault command in the Azure tool.

Next it creates the tables from a one-off container. On Azure a Container Apps job does this. Last it deploys `app.bicep`.

### Your own Azure

The same command deploys to your account. Only your `.env` file changes.

```bash
DEPLOY_TO=cloud
AZURE_RESOURCE_GROUP=dw
AZURE_LOCATION=eastus
AZURE_VAULT=yourname-dw-vault
AZURE_POSTGRES=yourname-dw-pg
AZURE_REGISTRY=yournameregistry
AZURE_MY_IP=203.0.113.7
```

The last value is your own public address. It lets your laptop create the tables. First sign in and make the group and the registry once:

```bash
az login
az group create --name dw --location eastus
az acr create --resource-group dw --name yournameregistry --sku Basic
```

Your account also needs the Key Vault Secrets Officer role on the group so it can write secrets. Then run the same four commands as before. The `down` command keeps your group and registry.

We wrote this path and the Bicep files build and lint. We never ran it on Azure.

## Prove it

```bash
bun run verify azure
```

It checks that:

- a visitor who is not signed in is sent away.
- no password or key can be read from the app settings.
- the lawyer can sign in.
- a request is waiting for a lawyer.
- a new version replaces the old container while the request waits.
- the lawyer's decision resumes the paused work and a letter is drafted.

The first run sends the firm's sample requests to a real model. That takes a few minutes and costs about a cent.

![The lawyer's board](../shots/azure-board.png)

> **Shows:** the lawyer's board.

The whole run, from the broken way to a clean laptop:

![The azure run recorded in a terminal](../casts/azure.gif)

> **Shows:** the azure run recorded in a terminal.

## Stuck points

- Port 4577 is busy: stop the other floci-az, then run `up` again.
- The app answers "not in the allowed hosts": your request did not name the app's address.
- floci-az saves the database settings but never creates the database. `up` creates it for you.
- floci-az cannot create a secret from Bicep. So `up` writes the secrets after the vault exists.

## Watch for

- A secret in the settings stays in your deploy history too. Change any value that was ever there.
- Give the app permission to read secrets and nothing more.
- A new secret value does not reach a running copy at once. Ship a new revision to pick it up.
- One copy is always on here. Work that runs after an answer would stop if the app scaled to zero.
- floci-az does not check who may read the vault. The role in `infra.bicep` is not proven here.

## Results

```bash
bun run measure azure
```

The numbers go into [the results table](../results.md). They come from an emulator, so do not read them as Azure speed.

Finish with:

```bash
bun run down azure
```

## Next

The last step runs a whole system of services on Kubernetes.
