# Passerelle LiteLLM — image cible Google Cloud Run.
#
# Différence avec le dev local : Cloud Run ne monte aucun fichier de l'hôte,
# donc `config.yaml` est cuit dans l'image. La version est épinglée : `latest`
# change sans prévenir et casse la reproductibilité.
ARG LITELLM_VERSION=v1.110.2
FROM docker.litellm.ai/berriai/litellm:${LITELLM_VERSION}

COPY config.yaml /app/config.yaml

# Cloud Run impose d'écouter sur $PORT (8080). L'entrypoint de l'image
# (`docker/prod_entrypoint.sh`) transmet ces arguments à litellm — c'est ce que
# fait déjà le docker-compose, avec --port 4000.
CMD ["--config", "/app/config.yaml", "--port", "8080"]
