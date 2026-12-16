FROM node:24-alpine

WORKDIR /app

COPY package.json yarn.lock ./
COPY agent/package.json agent/
COPY frontend/package.json frontend/
RUN yarn install --frozen-lockfile --ignore-engines && yarn cache clean

COPY . .

# Read by Vite: a rebuild is needed to change them
ARG PUBLIC_URL
ARG VITE_POD_PROVIDER_URL
ARG VITE_APP_LANG
ARG VITE_APP_NAME
ARG VITE_APP_DESCRIPTION
ARG VITE_MAPBOX_ACCESS_TOKEN
RUN yarn build

# Also read by the agent, for the catalog of event formats
ENV VITE_APP_LANG=$VITE_APP_LANG

ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV PORT=4000
EXPOSE 4000

CMD ["node", "agent/src/index.ts"]
