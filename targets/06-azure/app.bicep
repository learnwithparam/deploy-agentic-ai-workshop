// The app. Deploy infra.bicep and write the secrets first.
param location string = resourceGroup().location
param name string = 'dw-azure'
param image string
param vaultName string = 'dwazurevault'
param model string = 'openrouter:openai/gpt-6-luna'

@description('A new value ships a new revision of the same app.')
param release string = '1'

@description('The registry that holds the image, such as myteam.azurecr.io. Empty on a laptop.')
param registryServer string = ''

@description('True only for floci-az on a laptop: plain http, and the host is read from X-Forwarded-Host.')
param onEmulator bool = false

@description('False is the broken way: the values sit in the app settings, where any reader sees them.')
param keepSecretsInVault bool = true

@secure()
param databaseUrl string = ''
@secure()
param authSecret string = ''
@secure()
param openRouterKey string = ''

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: '${name}-identity'
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: vaultName
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: '${name}-env'
}

// The app only gets a pointer to each secret. The value stays in the vault.
var stored = '${vault.properties.vaultUri}secrets/'
var pointers = [
  { name: 'database-url', keyVaultUrl: '${stored}database-url', identity: identity.id }
  { name: 'auth-secret', keyVaultUrl: '${stored}auth-secret', identity: identity.id }
  { name: 'openrouter-key', keyVaultUrl: '${stored}openrouter-key', identity: identity.id }
]

var fromVault = [
  { name: 'DATABASE_URL', secretRef: 'database-url' }
  { name: 'BETTER_AUTH_SECRET', secretRef: 'auth-secret' }
  { name: 'OPENROUTER_API_KEY', secretRef: 'openrouter-key' }
]

var inTheOpen = [
  { name: 'DATABASE_URL', value: databaseUrl }
  { name: 'BETTER_AUTH_SECRET', value: authSecret }
  { name: 'OPENROUTER_API_KEY', value: openRouterKey }
]

// The app asks for tracing settings. These values are not real and nothing is sent anywhere.
var plain = [
  { name: 'MODEL', value: model }
  // Only this app's own address. A wildcard would also trust apps that other people own.
  { name: 'AUTH_HOSTS', value: '${name}.${environment.properties.defaultDomain}' }
  { name: 'AUTH_PROTOCOL', value: onEmulator ? 'http' : 'https' }
  // The laptop emulator replaces the Host header. Azure keeps it.
  { name: 'AUTH_TRUST_FORWARDED_HOST', value: onEmulator ? 'true' : 'false' }
  { name: 'LEGAL_INTAKE_IP_HEADER', value: 'x-azure-clientip' }
  { name: 'LANGFUSE_PUBLIC_KEY', value: 'pk-off' }
  { name: 'LANGFUSE_SECRET_KEY', value: 'sk-off' }
  { name: 'LANGFUSE_BASE_URL', value: 'http://127.0.0.1:1' }
  { name: 'RELEASE', value: release }
]

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: name
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      ingress: { external: true, targetPort: 8080 }
      secrets: keepSecretsInVault ? pointers : []
      registries: empty(registryServer) ? [] : [{ server: registryServer, identity: identity.id }]
    }
    template: {
      containers: [
        {
          name: 'web'
          image: image
          env: concat(plain, keepSecretsInVault ? fromVault : inTheOpen)
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
      // One copy always runs, so the work that continues after an answer is not stopped.
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
}

output address string = app.properties.configuration.ingress.fqdn
