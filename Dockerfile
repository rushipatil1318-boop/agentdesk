# Stage 1: build the Angular reviewer console
FROM node:22-slim AS console
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npx ng build --base-href /console/

# Stage 2: API image that also serves the console under /console
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY agentdesk ./agentdesk
COPY data ./data
COPY eval ./eval
COPY scripts ./scripts
COPY --from=console /frontend/dist/console/browser ./frontend/dist/console/browser
EXPOSE 8000
CMD uvicorn agentdesk.api:app --host 0.0.0.0 --port 8000
