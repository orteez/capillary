# Builds the server with Blood, then ships the binary and static/ without the toolchain.
#   docker build -t capillary .
ARG BASE=ubuntu:24.04

FROM ${BASE} AS build
ARG BLOOD_VERSION=0.0.26
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git clang-18 lld-18 libc6-dev
RUN curl -fsSL https://blood-lang.org/install.sh -o /tmp/install.sh \
    && sh /tmp/install.sh --version "${BLOOD_VERSION}"
ENV PATH=/root/.blood/bin:$PATH BLOOD_CC=clang-18
WORKDIR /src
COPY package.blood package.lock ./
RUN blood pkg fetch
COPY *.blood ./
COPY static static
RUN blood test && blood build capillary.main -o /out/capillary

FROM ${BASE}
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 capillary \
    && install -d -o capillary -g capillary -m 700 /data
WORKDIR /app
COPY --from=build /out/capillary ./
COPY static static
ENV CAPILLARY_HOST=0.0.0.0 CAPILLARY_DATA=/data PORT=8080
USER capillary
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s CMD curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/"
CMD ["./capillary"]
