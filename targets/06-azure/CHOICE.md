# What step 6 uses on Azure, and why

Checked with floci-az 0.18.0 on 1 December 2026.

## Chosen

- Azure Container Apps runs the app. floci-az starts the real image.
- Azure Database for PostgreSQL holds the app's data and the paused work.
- Azure Key Vault holds the passwords and keys.
- Bicep describes all of it. Bicep is the usual tool on Azure.

## What the emulator cannot do

- It writes down a database but does not create it inside Postgres. `up` creates it.
- It cannot create a Key Vault secret from Bicep. So the secrets are written after the vault exists. On Azure the command is `az keyvault secret set`.
- Deleting a resource group leaves the containers running. `down` removes them one by one.
- It does not check who may read the vault. The role in `infra.bicep` is not proven here.
- It finds an app by the `Host` header and then replaces it with the container address. Azure keeps it. So local requests also send `X-Forwarded-Host`.
- The screenshot browser cannot find the app's name. A small local door adds it for the picture.

## Left out

- Azure Functions and Service Bus. Step 5 already shows functions with a queue.
- Blob Storage. The app stores no files.
- Terraform. Step 4 shows it.
