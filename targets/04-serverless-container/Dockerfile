# Added on top of the app's own image: the Firestore library and a start file that uses it.
ARG BASE=dw-expense-agent:app
FROM ${BASE}
RUN uv pip install --python /app/.venv/bin/python google-cloud-firestore==2.34.1
COPY stored.py ./
CMD ["uv", "run", "--no-sync", "python", "stored.py"]
