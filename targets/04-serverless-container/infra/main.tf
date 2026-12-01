# One description for both places. local.tfvars points it at floci on your laptop.
# For Google Cloud the values come from your settings. Only the values differ.

terraform {
  required_version = ">= 1.9"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.12.0"
    }
  }
}

variable "project" { type = string }
variable "region" { type = string }
variable "agent_image" { type = string }
variable "page_image" { type = string }
variable "release" {
  type        = string
  default     = "1"
  description = "Change it to ship a new version of the agent."
}
variable "sessions_in_firestore" {
  type    = bool
  default = true
}
variable "anthropic_api_key" {
  type      = string
  sensitive = true
}
variable "trigger_token" {
  type      = string
  sensitive = true
}

# Left empty for Google Cloud. For floci they say where the emulator listens.
variable "emulator" {
  type    = string
  default = ""
}
variable "emulator_inside" {
  type        = string
  default     = ""
  description = "The emulator's address as a container sees it."
}

locals {
  local_run = var.emulator != ""
  stored = var.sessions_in_firestore ? merge(
    { GOOGLE_CLOUD_PROJECT = var.project },
    local.local_run ? { FIRESTORE_EMULATOR_HOST = var.emulator_inside } : {},
  ) : {}
  agent_env = merge(
    {
      EXPENSE_MODEL = "claude-haiku-5-5"
      RELEASE       = var.release
    },
    local.stored,
  )
  # Secret values live in Secret Manager. The service holds only their names.
  secrets = {
    ANTHROPIC_API_KEY     = "dw-anthropic-key"
    EXPENSE_TRIGGER_TOKEN = "dw-trigger-token"
  }
  # floci serves each service under its own port. Google Cloud gives each one an address.
  agent_inside = local.local_run ? "http://${var.emulator_inside}/run/v2/projects/${var.project}/locations/${var.region}/services/${google_cloud_run_v2_service.agent.name}" : google_cloud_run_v2_service.agent.uri
}

provider "google" {
  project      = var.project
  region       = var.region
  access_token = local.local_run ? "floci" : null

  cloud_run_v2_custom_endpoint = local.local_run ? "${var.emulator}/v2/" : null
  pubsub_custom_endpoint       = local.local_run ? "${var.emulator}/v1/" : null
  firestore_custom_endpoint    = local.local_run ? "${var.emulator}/v1/" : null

  secret_manager_custom_endpoint = local.local_run ? "${var.emulator}/v1/" : null
}

resource "google_secret_manager_secret" "agent" {
  for_each  = local.secrets
  secret_id = each.value
  labels    = { dw-step = "serverless-container" }
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "agent" {
  for_each    = local.secrets
  secret      = google_secret_manager_secret.agent[each.key].id
  secret_data = each.key == "ANTHROPIC_API_KEY" ? var.anthropic_api_key : var.trigger_token
}

# On Google Cloud the agent runs as its own account: it may read these two secrets
# and use the database, and nothing else.
resource "google_service_account" "agent" {
  count      = local.local_run ? 0 : 1
  account_id = "dw-expense-agent"
}

resource "google_secret_manager_secret_iam_member" "agent" {
  for_each  = local.local_run ? {} : local.secrets
  secret_id = google_secret_manager_secret.agent[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.agent[0].email}"
}

resource "google_project_iam_member" "agent_database" {
  count   = local.local_run ? 0 : 1
  project = var.project
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.agent[0].email}"
}

# floci makes the database by itself. Google Cloud needs to be asked once.
resource "google_firestore_database" "sessions" {
  count       = local.local_run || !var.sessions_in_firestore ? 0 : 1
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"
}

resource "google_cloud_run_v2_service" "agent" {
  name                = "dw-expense-agent"
  location            = var.region
  deletion_protection = false
  labels              = { dw-step = "serverless-container" }

  template {
    service_account = one(google_service_account.agent[*].email)
    containers {
      image = var.agent_image
      dynamic "env" {
        for_each = local.agent_env
        content {
          name  = env.key
          value = env.value
        }
      }
      # floci stores the secrets but cannot hand them to a service, so your laptop passes
      # the values directly. Google Cloud reads them from Secret Manager.
      dynamic "env" {
        for_each = local.local_run ? local.secrets : {}
        content {
          name  = env.key
          value = env.key == "ANTHROPIC_API_KEY" ? var.anthropic_api_key : var.trigger_token
        }
      }
      dynamic "env" {
        for_each = local.local_run ? {} : local.secrets
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.agent[env.key].secret_id
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [google_secret_manager_secret_version.agent, google_secret_manager_secret_iam_member.agent]
}

resource "google_cloud_run_v2_service" "page" {
  name                = "dw-expense-page"
  location            = var.region
  deletion_protection = false
  labels              = { dw-step = "serverless-container" }

  template {
    # The page calls the private agent as this account. The app signs its calls when asked.
    service_account = one(google_service_account.page[*].email)
    containers {
      image = var.page_image
      env {
        name  = "BACKEND_URL"
        value = local.agent_inside
      }
      env {
        name  = "USE_SERVICE_AUTH"
        value = tostring(!local.local_run)
      }
      env {
        name  = "PUBSUB_SUBSCRIPTION"
        value = "dw-expense-push"
      }
    }
  }
}

resource "google_pubsub_topic" "expenses" {
  name   = "dw-expense-reports"
  labels = { dw-step = "serverless-container" }
}

resource "google_pubsub_topic" "dead_letter" {
  name   = "dw-expense-dead-letter"
  labels = { dw-step = "serverless-container" }
}

# On Google Cloud the agent stays private. Pub/Sub signs each push as this account,
# and only this account may call the agent. floci has no such check.
resource "google_service_account" "pusher" {
  count      = local.local_run ? 0 : 1
  account_id = "dw-expense-pusher"
}

resource "google_cloud_run_v2_service_iam_member" "pusher" {
  count    = local.local_run ? 0 : 1
  name     = google_cloud_run_v2_service.agent.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.pusher[0].email}"
}

resource "google_service_account" "page" {
  count      = local.local_run ? 0 : 1
  account_id = "dw-expense-page"
}

resource "google_cloud_run_v2_service_iam_member" "page" {
  count    = local.local_run ? 0 : 1
  name     = google_cloud_run_v2_service.agent.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.page[0].email}"
}

# On Google Cloud, Pub/Sub moves a failed message with its own account, which needs both rights.
data "google_project" "this" { count = local.local_run ? 0 : 1 }

resource "google_pubsub_topic_iam_member" "dead_letter" {
  count  = local.local_run ? 0 : 1
  topic  = google_pubsub_topic.dead_letter.id
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:service-${data.google_project.this[0].number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_subscription_iam_member" "dead_letter" {
  count        = local.local_run ? 0 : 1
  subscription = google_pubsub_subscription.push.id
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:service-${data.google_project.this[0].number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_subscription" "push" {
  name                 = "dw-expense-push"
  topic                = google_pubsub_topic.expenses.id
  ack_deadline_seconds = 600
  labels               = { dw-step = "serverless-container" }

  push_config {
    # The app reads this token from the address only, so it can show up in request logs.
    # On Google Cloud the signed identity below is the real lock.
    push_endpoint = "${local.agent_inside}/apps/expense_agent/trigger/pubsub?token=${var.trigger_token}"
    dynamic "oidc_token" {
      for_each = google_service_account.pusher
      content {
        service_account_email = oidc_token.value.email
        audience              = local.agent_inside
      }
    }
  }
  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter.id
    max_delivery_attempts = 5
  }
}

output "agent" { value = google_cloud_run_v2_service.agent.uri }
output "page" { value = google_cloud_run_v2_service.page.uri }
