"""Start the app with its sessions in Firestore, not on the container's own disk.

The app is not edited. This file hands its web framework a session store, then starts it.
"""

import functools
import os

import uvicorn
from google.adk.cli import fast_api
from google.adk.cli.service_registry import get_service_registry
from google.adk.integrations.firestore.firestore_session_service import FirestoreSessionService

get_service_registry().register_session_service("firestore", lambda uri, **options: FirestoreSessionService())
# The app asks for no session store, so the framework would use a file inside the container.
fast_api.get_fast_api_app = functools.partial(fast_api.get_fast_api_app, session_service_uri="firestore://")

from expense_agent.fast_api_app import app  # noqa: E402  (must come after the line above)

uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
