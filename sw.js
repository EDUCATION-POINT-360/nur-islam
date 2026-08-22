/* =========================================================
   NUR Islamic Project — Service Worker
   No npm • No Node.js • No API key
   ========================================================= */

const CACHE_NAME = "nur-v2026-08-22";

const STATIC_ASSETS = [
    "./",
    "./nur.html",
    "./manifest.json"
];

/* =========================================================
   INSTALL
   ========================================================= */

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(STATIC_ASSETS))
            .then(() => self.skipWaiting())
    );
});


/* =========================================================
   ACTIVATE
   ========================================================= */

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys
                    .filter((key) => key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            );
        }).then(() => self.clients.claim())
    );
});


/* =========================================================
   FETCH
   ========================================================= */

self.addEventListener("fetch", (event) => {

    const request = event.request;

    if (request.method !== "GET") {
        return;
    }

    const url = new URL(request.url);

    /*
       Live APIs should always try the network first.
    */

    const isLiveAPI =
        url.hostname.includes("aladhan.com") ||
        url.hostname.includes("alquran.cloud") ||
        url.hostname.includes("random-hadith");

    if (isLiveAPI) {

        event.respondWith(
            fetch(request, {
                cache: "no-store"
            }).catch(() => {
                return caches.match(request);
            })
        );

        return;
    }


    /*
       Website files:
       Network first → Cache fallback
    */

    event.respondWith(

        fetch(request)

            .then((response) => {

                if (
                    response &&
                    response.ok &&
                    url.origin === self.location.origin
                ) {

                    const responseClone = response.clone();

                    caches.open(CACHE_NAME)
                        .then((cache) => {
                            cache.put(request, responseClone);
                        });
                }

                return response;
            })

            .catch(() => {

                return caches.match(request)
                    .then((cachedResponse) => {

                        if (cachedResponse) {
                            return cachedResponse;
                        }

                        return caches.match("./nur.html");
                    });
            })
    );
});


/* =========================================================
   PUSH NOTIFICATION
   ========================================================= */

self.addEventListener("push", (event) => {

    let data = {};

    try {

        if (event.data) {
            data = event.data.json();
        }

    } catch (error) {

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

        timestamp:
            Date.now(),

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
    (event) => {

        event.notification.close();


        const target =
            event.notification?.data?.url ||
            "./nur.html";


        event.waitUntil(

            clients
                .matchAll({
                    type: "window",
                    includeUncontrolled: true
                })

                .then((clientList) => {

                    /*
                       If NUR is already open,
                       focus it.
                    */

                    for (const client of clientList) {

                        if ("focus" in client) {

                            try {

                                const targetURL =
                                    new URL(
                                        target,
                                        self.location.origin
                                    ).href;


                                if (
                                    "navigate" in client &&
                                    client.url !== targetURL
                                ) {

                                    client.navigate(
                                        targetURL
                                    );
                                }

                            } catch (error) {
                                // Ignore invalid URLs
                            }


                            return client.focus();
                        }
                    }


                    /*
                       Otherwise open NUR.
                    */

                    if (clients.openWindow) {

                        return clients.openWindow(
                            target
                        );
                    }

                })
        );
    }
);


/* =========================================================
   MESSAGE BRIDGE
   ========================================================= */

self.addEventListener(
    "message",
    (event) => {

        const message =
            event.data || {};


        /*
           Force Service Worker update
        */

        if (
            message.type ===
            "SKIP_WAITING"
        ) {

            self.skipWaiting();

            return;
        }


        /*
           Show notification from NUR frontend
        */

        if (
            message.type ===
            "SHOW_NOTIFICATION"
        ) {

            const title =
                message.title ||
                "NUR";


            const options = {

                body:
                    message.body ||
                    "",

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
    (event) => {

        if (
            event.tag ===
            "nur-refresh-content"
        ) {

            event.waitUntil(

                caches
                    .open(CACHE_NAME)
                    .then(() => {
                        return Promise.resolve();
                    })

            );
        }
    }
);


/* =========================================================
   PERIODIC BACKGROUND SYNC
   Browser support varies.
   ========================================================= */

self.addEventListener(
    "periodicsync",
    (event) => {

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
       This intentionally does not create
       fake Hadith or Quran content.

       The main NUR application should fetch
       the latest content from the official/live
       APIs and cache the successful result.
    */

    return Promise.resolve();
}
