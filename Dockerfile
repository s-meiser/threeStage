FROM php:8.5-fpm-alpine

# The local nginx service is provided separately by the official nginx:alpine image.
WORKDIR /var/www

RUN set -eux; \
    apk add --no-cache \
        icu-libs \
        libzip; \
    apk add --no-cache --virtual .build-deps \
        $PHPIZE_DEPS \
        icu-dev \
        libzip-dev; \
    docker-php-ext-install -j"$(nproc)" \
        intl \
        zip; \
    apk del .build-deps; \
    rm -rf /tmp/*

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

RUN printf "upload_max_filesize=128M\npost_max_size=128M\nmemory_limit=256M\n" > /usr/local/etc/php/conf.d/threestage-uploads.ini

EXPOSE 9000

CMD ["php-fpm"]
