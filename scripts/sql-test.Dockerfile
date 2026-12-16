# Test-only image: Postgres 17 with pgvector (from the base image) plus PostGIS, so the SQL tests don't download PostGIS on every run.
FROM pgvector/pgvector:pg17
RUN apt-get update -qq \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends postgresql-17-postgis-3 \
 && rm -rf /var/lib/apt/lists/*
