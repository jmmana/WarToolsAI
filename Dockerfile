FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/workbench/package.json apps/workbench/package.json
COPY packages/node/package.json packages/node/package.json
RUN npm ci --ignore-scripts
COPY spec ./spec
COPY packages/node ./packages/node
RUN npm run build:node

FROM node:22-slim
LABEL org.opencontainers.image.source="https://github.com/jmmana/WarToolsAI" \
      org.opencontainers.image.description="WarToolsAI MCP server: Default-Off tool runtime for AI agents (stdio)" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY --from=build /src/packages/node/dist ./dist
COPY --from=build /src/packages/node/package.json ./package.json
COPY --from=build /src/spec/registry-manifest.json ./spec/registry-manifest.json
USER node
ENTRYPOINT ["node", "/app/dist/esm/cli.js"]
CMD ["--preset", "minimal"]
