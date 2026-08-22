/* =========================================================
   NUR Islamic Project — Service Worker
   Version: 2026-08-22
   ========================================================= */

const CACHE_NAME = "nur-islamic-v2026-08-22";

const APP_FILES = [
    "./",
    "./nur.html",
    "./manifest.json"
];


/* =========================================================
   INSTALL
   ========================================================= */

self.addEventListener("install", event => {

    event.waitUntil(

        caches.open(CACHE_NAME)

            .then(cache => {

                return cache.addAll(APP_FILES);

            })

            .then(() => {

                return self.skipWaiting();

            })

    );

});


/* =========================================================
   ACTIVATE
   ========================================================= */

self.addEventListener("activate", event => {

    event.waitUntil(

        caches.keys()

            .then(keys => {

                return Promise.all(

                    keys

                        .filter(key => key !== CACHE_NAME)

                        .map(key => caches.delete(key))

                );

            })

            .then(() => {

                return self.clients.claim();

            })

    );

});


/* =========================================================
   FETCH
   ========================================================= */

self.addEventListener("fetch", event => {

    const request = event.request;

    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);


    /*
     * LIVE API REQUESTS
     *
     * Always try the network first.
     */

    const isLiveAPI =
        url.hostname.includes("aladhan.com") ||
        url.hostname.includes("alquran.cloud") ||
        url.hostname.includes("randomhadith.com") ||
        url.hostname.includes("random-hadith");


    if (isLiveAPI) {

        event.respondWith(

            fetch(request, {
                cache: "no-store"
            })

            .catch(() => {

                return caches.match(request);

            })

        );

        return;

    }


    /*
     * LOCAL WEBSITE FILES
     *
     * Network first.
     * Cache fallback when offline.
     */

    event.respondWith(

        fetch(request)

            .then(response => {

                if (
                    response &&
                    response.ok &&
                    url.origin === self.location.origin
                ) {

                    const copy = response.clone();

                    caches.open(CACHE_NAME)

                        .then(cache => {

                            cache.put(
                                request,
                                copy
                            );

                        });

                }

                return response;

            })

            .catch(() => {

                return caches.match(request)

                    .then(cached => {

                        if (cached) {
                            return cached;
                        }

                        return caches.match(
                            "./nur.html"
                        );

                    });

            })

    );

});


/* =========================================================
   PUSH NOTIFICATION
   ========================================================= */

self.addEventListener("push", event => {

    let data = {};


    try {

        if (event.data) {

            data = event.data.json();

        }

    }

    catch (error) {

        data = {

            title: "NUR",

            body: event.data
                ? event.data.text()
                : "New Islamic reminder"

        };

    }


    const title =
        data.title ||
        "NUR Islamic";


    const options = {

        body:
            data.body ||
            "New Islamic content is available.",


        icon:
            data.icon ||
            "./logo.png",


        badge:
            data.badge ||
            "./logo.png",


        tag:
            data.tag ||
            "nur-notification",


        renotify:
            Boolean(data.renotify),


        requireInteraction:
            Boolean(data.requireInteraction),


        data: {

            url:
                data.url ||
                "./nur.html",

            type:
                data.type ||
                "general"

        }

    };


    event.waitUntil(

        self.registration.showNotification(

            title,

            options

        )

    );

});


/* =========================================================
   NOTIFICATION CLICK
   ========================================================= */

self.addEventListener(
    "notificationclick",
    event => {

        event.notification.close();


        const target =
            event.notification &&
            event.notification.data &&
            event.notification.data.url

                ? event.notification.data.url

                : "./nur.html";


        event.waitUntil(

            clients.matchAll({

                type: "window",

                includeUncontrolled: true

            })

            .then(clientList => {


                /*
                 * Existing NUR window
                 */

                for (
                    const client of clientList
                ) {

                    if (
                        "focus" in client
                    ) {

                        try {

                            const targetURL =
                                new URL(
                                    target,
                                    self.location.origin
                                ).href;


                            if (
                                "navigate" in client
                            ) {

                                client.navigate(
                                    targetURL
                                );

                            }

                        }

                        catch (error) {

                            console.warn(
                                "NUR navigation error:",
                                error
                            );

                        }


                        return client.focus();

                    }

                }


                /*
                 * No existing window
                 */

                if (
                    clients.openWindow
                ) {

                    return clients.openWindow(
                        target
                    );

                }

            })

        );

    }
);


/* =========================================================
   MESSAGE FROM NUR.HTML
   ========================================================= */

self.addEventListener(
    "message",
    event => {

        const message =
            event.data || {};


        /*
         * Force new Service Worker
         */

        if (
            message.type ===
            "SKIP_WAITING"
        ) {

            self.skipWaiting();

            return;

        }


        /*
         * Show notification
         *
         * NUR HTML can send:
         *
         * {
         *   type: "SHOW_NOTIFICATION",
         *   title: "Daily Quran",
         *   body: "...",
         *   url: "./nur.html"
         * }
         */

        if (
            message.type ===
            "SHOW_NOTIFICATION"
        ) {


            const title =
                message.title ||
                "NUR Islamic";


            const options = {

                body:
                    message.body ||
                    "New Islamic content is available.",


                icon:
                    message.icon ||
                    "./logo.png",


                badge:
                    message.badge ||
                    "./logo.png",


                tag:
                    message.tag ||
                    "nur-notification",


                renotify:
                    Boolean(
                        message.renotify
                    ),


                requireInteraction:
                    Boolean(
                        message.requireInteraction
                    ),


                data: {

                    url:
                        message.url ||
                        "./nur.html",


                    type:
                        message.notificationType ||
                        "general"

                }

            };


            event.waitUntil(

                self.registration
                    .showNotification(
                        title,
                        options
                    )

            );

        }

    }

);


/* =========================================================
   BACKGROUND SYNC
   ========================================================= */

self.addEventListener(
    "sync",
    event => {

        if (
            event.tag ===
            "nur-refresh-content"
        ) {

            event.waitUntil(

                refreshNURContent()

            );

        }

    }

);


async function refreshNURContent() {

    /*
     * Do not generate fake Quran/Hadith data.
     *
     * The main NUR application is responsible
     * for fetching fresh content from the live APIs.
     */

    return Promise.resolve();

}


/* =========================================================
   PERIODIC BACKGROUND SYNC
   ========================================================= */

self.addEventListener(
    "periodicsync",
    event => {

        if (
            event.tag ===
            "nur-daily-content"
        ) {

            event.waitUntil(

                refreshDailyContent()

            );

        }

    }

);


async function refreshDailyContent() {

    /*
     * Browser support for Periodic Background Sync
     * varies.
     *
     * No dummy content is generated here.
     */

    return Promise.resolve();

}


/* =========================================================
   SERVICE WORKER ERROR HANDLING
   ========================================================= */

self.addEventListener(
    "error",
    event => {

        console.error(
            "NUR Service Worker error:",
            event.error
        );

    }

);


self.addEventListener(
    "unhandledrejection",
    event => {

        console.error(
            "NUR Service Worker promise error:",
            event.reason
        );

    }

);
