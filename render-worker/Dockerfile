
FROM node:22-slim

# Install FFmpeg and required fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-dejavu-core \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package configuration
COPY package.json ./

# Install ALL dependencies, including TypeScript
RUN npm install

# Copy TypeScript configuration and source
COPY tsconfig.json ./
COPY src ./src

# Compile TypeScript
RUN npm run build

# Remove development dependencies after compilation
RUN npm prune --omit=dev

# Railway port
EXPOSE 8080

# Start render worker
CMD ["npm", "start"]
