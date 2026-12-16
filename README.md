![](./frontend/public/logo192.png)

# Welcome to my place

This application is about events which are private by default: you only see those you have been invited to. Anyone is free to create an event and share it with its network. After an event, all participants can add the contact of all other participants. But at the beginning, you must know the contact link (or the ID of type `@bob@podprovider.com`) to start your personal network.

All data are stored directly in users Pods. See the [ActivityPods](https://github.com/activitypods/activitypods) project for more information. The agent stores no data, only its key and the users who registered the app (in `data/`). It updates the status of the events, sends the notifications and serves the events formats.

The app depends on features which are only available on the `next` branch of ActivityPods (`2.4.0-next.*` versions).

## Requirements

- Node 24 and Yarn 1
- Docker

## Run the Pod provider

```bash
docker compose up -d
```

The `docker-compose.yml` file runs the Pod provider from the `activitypods/backend:next` and `activitypods/frontend:next` images, with Oxigraph, Redis and Mailcatcher. The backend is available on http://localhost:3000 and the frontend on http://localhost:5000. The backend uses the host network, to reach the app on `localhost` (Linux only). The emails sent by the Pod provider can be read on http://localhost:1080.

## Run the app

```bash
cp .env.example .env
yarn install
yarn run dev
```

A [MapBox access token](https://docs.mapbox.com/help/getting-started/access-tokens/) (`VITE_MAPBOX_ACCESS_TOKEN`) is needed to autocomplete the location field.

The app is available on http://localhost:4006. Always use this URL, not the Vite port: the agent serves the client ID (`/app.json`), the events formats (`/api/...`) and the frontend.

## Deploy with Docker

```bash
docker build -t welcometomyplace \
  --build-arg PUBLIC_URL=https://welcometomyplace.org \
  --build-arg VITE_POD_PROVIDER_URL=https://mypod.store \
  --build-arg VITE_MAPBOX_ACCESS_TOKEN=... \
  .
docker run -d -p 4000:4000 -v ./data:/data -e PUBLIC_URL=https://welcometomyplace.org welcometomyplace
```

`PUBLIC_URL` is needed at build time (the client ID is generated with it) and at runtime. The `VITE_*` variables (see `.env.example`) are only read at build time, except `VITE_APP_LANG` which also selects the events formats. The `/data` volume keeps the agent key and the users who registered the app: back it up.

For the French version, build with `VITE_APP_LANG=fr` and `VITE_APP_NAME="Bienvenue chez moi"`, and give the name to the Pod providers in `data/settings.json`:

```json
{ "name": "Bienvenue chez moi" }
```

The `MAINTENANCE`, `MAINTENANCE_PREVIEW_CODE` and `BANNER_MESSAGE` variables are read when the container starts.
