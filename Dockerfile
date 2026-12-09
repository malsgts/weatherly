FROM node:26-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS builder
# Install only runtime libraries and CA roots into a new filesystem. Keep the APK
# database and distribution metadata so scanners can identify the shipped packages.
RUN mkdir -p /runtime/etc/apk/keys /runtime/usr/local/bin \
 && cp /etc/apk/keys/* /runtime/etc/apk/keys/ \
 && cp /etc/apk/repositories /runtime/etc/apk/ \
 && apk --root /runtime --initdb --no-scripts --no-cache add musl libgcc libstdc++ libatomic ca-certificates-bundle \
 && cp -L /etc/os-release /etc/alpine-release /runtime/etc/ \
 && cp /usr/local/bin/node /runtime/usr/local/bin/ \
 && chroot /runtime /usr/local/bin/node --version

FROM scratch
COPY --from=builder /runtime/ /
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# Files stay owned by root, so the runtime user cannot modify the application.
COPY package.json server.mjs ./
COPY public ./public
# Numeric IDs match the Deployment's runAsUser/runAsGroup and let runAsNonRoot verify them.
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
