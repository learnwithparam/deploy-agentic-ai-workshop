// The parts that stay: the vault, the database, the app's identity and the place apps run.
param location string = resourceGroup().location
param name string = 'dw-azure'

@secure()
param postgresPassword string

@description('The vault name must be unique across Azure.')
param vaultName string = 'dwazurevault'

@description('The database server name must be unique across Azure.')
param postgresName string = 'dwazurepg'

@description('Your container registry in the same resource group. Empty on a laptop.')
param registryName string = ''

@description('Your own public address, so you can create the tables. Empty on a laptop.')
param laptopAddress string = ''

// The built in role that lets an identity pull images and nothing more.
var imagePull = '7f951dda-4ed3-4680-a7ca-43fe172d538d'

// The built in role that lets an identity read secrets and nothing more.
var secretsReader = '4633458b-17de-408a-b874-0445c86b69e6'

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${name}-identity'
  location: location
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  properties: {
    sku: { family: 'A', name: 'standard' }
    tenantId: subscription().tenantId
    enableRbacAuthorization: true
  }
}

resource mayRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, identity.id, secretsReader)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', secretsReader)
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: postgresName
  location: location
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    administratorLogin: 'dw'
    administratorLoginPassword: postgresPassword
    version: '17'
    storage: { storageSizeGB: 32 }
  }
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: 'dw'
}

// Lets apps inside Azure reach the database.
resource fromAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: postgres
  name: 'azure-services'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${name}-env'
  location: location
  properties: {}
}

resource fromYou 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = if (!empty(laptopAddress)) {
  parent: postgres
  name: 'your-laptop'
  properties: { startIpAddress: laptopAddress, endIpAddress: laptopAddress }
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = if (!empty(registryName)) {
  name: registryName
}

resource mayPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(registryName)) {
  scope: registry
  name: guid(resourceGroup().id, identity.id, imagePull)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', imagePull)
  }
}

output databaseHost string = postgres.properties.fullyQualifiedDomainName
output vaultUri string = vault.properties.vaultUri
