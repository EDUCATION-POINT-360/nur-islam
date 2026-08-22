/* =========================================================
   NUR Islamic Project — Service Worker
   No npm • No Node.js • No API key
   ========================================================= */

const CACHE_NAME = "nur-final-v2026-08-22";
const DAILY_CACHE = "./nur-daily-content.json";

const APP_ASSETS = [
    "./",
    "./index.html",
    "./manifest.json",
    "./logo.png",
    "./nur-history-bridge.js"
];

const QURAN_API = "https://quranapi.pages.dev/api";
const QURAN_FALLBACK = "https://api.alquran.cloud/v1";

const HADITH_CDN =
    "https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions";

const HADITH_FALLBACK =
    "https://randomhadith.com/api";


/* =========================================================
   HELPERS
   ========================================================= */

function dayKey() {
    const d = new Date();

    return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0")
    ].join("-");
}


function dailyAyahNumber() {
    const seed =
        dayKey().replaceAll("-", "");

    let n = 0;

    for (const ch of seed) {
        n =
            (n * 31 + ch.charCodeAt(0)) %
            6236;
    }

    return n + 1;
}


function dailyHadithNumber() {
    const seed =
        dayKey().replaceAll("-", "");

    let n = 0;

    for (const ch of seed) {
        n =
            (n * 33 + ch.charCodeAt(0)) %
            7563;
    }

    return n + 1;
}


async function getJSON(url) {

    const response =
        await fetch(url, {
            cache: "no-store",
            headers: {
                "Accept": "application/json"
            }
        });

    if (!response.ok) {
        throw new Error(
            `HTTP ${response.status}`
        );
    }

    return response.json();
}


function normalizeHadith(data) {

    if (!data) {
        return null;
    }

    if (
        Array.isArray(data.hadiths) &&
        data.hadiths[0]
    ) {
        return data.hadiths[0];
    }

    if (
        data.text ||
        data.hadithnumber
    ) {
        return data;
    }

    return null;
}


async function getHadithEdition(
    edition,
    number
) {

    const urls = [
        `${HADITH_CDN}/${edition}/${number}.min.json`,
        `${HADITH_CDN}/${edition}/${number}.json`
    ];

    let lastError = null;

    for (const url of urls) {

        try {

            return normalizeHadith(
                await getJSON(url)
            );

        } catch (error) {

            lastError = error;

        }
    }

    throw lastError ||
        new Error(
            "Hadith edition unavailable."
        );
}


/* =========================================================
   DAILY QURAN
   ========================================================= */

async function getDailyQuran() {

    const globalAyah =
        dailyAyahNumber();

    try {

        const surahs =
            await getJSON(
                `${QURAN_API}/surah.json`
            );

        let remaining =
            globalAyah;

        let surahNo = 1;
        let ayahNo = 1;

        for (
            let i = 0;
            i < surahs.length;
            i++
        ) {

            const total =
                Number(
                    surahs[i].totalAyah
                ) || 0;

            if (
                remaining <= total
            ) {

                surahNo =
                    Number(
                        surahs[i].surahNo
                    ) || i + 1;

                ayahNo =
                    remaining;

                break;
            }

            remaining -= total;
        }

        const data =
            await getJSON(
                `${QURAN_API}/${surahNo}/${ayahNo}.json`
            );

        if (!data?.arabic1) {
            throw new Error(
                "Quran response incomplete."
            );
        }

        return {
            arabic:
                data.arabic1 || "",

            english:
                data.english || "",

            urdu:
                data.urdu || "",

            reference:
                `${data.surahName || "Quran"} : ${data.ayahNo || ayahNo}`,

            number:
                globalAyah
        };

    } catch (primaryError) {

        const data =
            await getJSON(
                `${QURAN_FALLBACK}/ayah/${globalAyah}/editions/quran-uthmani,en.sahih,ur.jalandhry`
            );

        if (
            !data?.data ||
            !Array.isArray(data.data)
        ) {
            throw primaryError;
        }

        return {
            arabic:
                data.data[0]?.text || "",

            english:
                data.data[1]?.text || "",

            urdu:
                data.data[2]?.text || "",

            reference:
                `${data.data[0]?.surah?.englishName || "Quran"} : ${data.data[0]?.numberInSurah || ""}`,

            number:
                globalAyah
        };
    }
}


/* =========================================================
   DAILY HADITH
   ========================================================= */

async function getDailyHadith() {

    const number =
        dailyHadithNumber();

    try {

        const [ar, en, ur] =
            await Promise.all([
                getHadithEdition(
                    "ara-bukhari",
                    number
                ),
                getHadithEdition(
                    "eng-bukhari",
                    number
                ),
                getHadithEdition(
                    "urd-bukhari",
                    number
                )
            ]);

        if (
            !ar?.text &&
            !en?.text &&
            !ur?.text
        ) {
            throw new Error(
                "Hadith response incomplete."
            );
        }

        return {
            arabic:
                ar?.text || "",

            english:
                en?.text || "",

            urdu:
                ur?.text || "",

            reference:
                `Sahih al-Bukhari — Hadith ${number}`,

            book:
                "Sahih al-Bukhari",

            id:
                number
        };

    } catch (cdnError) {

        try {

            const h =
                await getJSON(
                    HADITH_FALLBACK
                );

            if (!h?.text_ar) {
                throw cdnError;
            }

            return {
                arabic:
                    h.text_ar || "",

                english:
                    h.text_en || "",

                urdu:
                    h.text_ur || "",

                reference:
                    `${h.book || "Hadith"} — Hadith ${h.hadith_no || h.id || ""}`,

                book:
                    h.book || "Hadith",

                id:
                    h.hadith_no ||
                    h.id ||
                    null
            };

        } catch (_) {

            throw cdnError;

        }
    }
}


/* =========================================================
   REFRESH DAILY CONTENT IN BACKGROUND
   ========================================================= */

async function refreshDailyContent() {

    const today =
        dayKey();

    const [ayah, hadith] =
        await Promise.allSettled([
            getDailyQuran(),
            getDailyHadith()
        ]);

    const result = {
        date: today
    };

    if (
        ayah.status ===
        "fulfilled"
    ) {
        result.ayah =
            ayah.value;
    }

    if (
        hadith.status ===
        "fulfilled"
    ) {
        result.hadith =
            hadith.value;
    }

    if (
        !result.ayah &&
        !result.hadith
    ) {
        throw new Error(
            "No live daily content available."
        );
    }

    const cache =
        await caches.open(
            CACHE_NAME
        );

    await cache.put(
        DAILY_CACHE,
        new Response(
            JSON.stringify(result),
            {
                headers: {
                    "Content-Type":
                        "application/json"
                }
            }
        )
    );

    return result;
}


/* =========================================================
   INSTALL
   ========================================================= */

self.addEventListener(
    "install",
    event => {

        event.waitUntil(

            caches.open(
                CACHE_NAME
            )

            .then(cache =>
                cache.addAll(
                    APP_ASSETS
                )
            )

            .then(() =>
                self.skipWaiting()
            )

        );

    }
);


/* =========================================================
   ACTIVATE
   ========================================================= */

self.addEventListener(
    "activate",
    event => {

        event.waitUntil(

            caches.keys()

            .then(keys =>
                Promise.all(
                    keys
                    .filter(
                        key =>
                            key !==
                            CACHE_NAME
                    )
                    .map(
                        key =>
                            caches.delete(
                                key
                            )
                    )
                )
            )

            .then(() =>
                self.clients.claim()
            )

        );

    }
);


/* =========================================================
   FETCH
   ========================================================= */

self.addEventListener(
    "fetch",
    event => {

        const request =
            event.request;

        if (
            request.method !==
            "GET"
        ) {
            return;
        }

        const url =
            new URL(
                request.url
            );

        const liveAPI =
            url.hostname.includes(
                "quranapi.pages.dev"
            ) ||
            url.hostname.includes(
                "alquran.cloud"
            ) ||
            url.hostname.includes(
                "jsdelivr.net"
            ) ||
            url.hostname.includes(
                "randomhadith.com"
            );

        if (liveAPI) {

            event.respondWith(

                fetch(
                    request,
                    {
                        cache:
                            "no-store"
                    }
                )

                .catch(() =>
                    caches.match(
                        request
                    )
                )

            );

            return;
        }

        event.respondWith(

            fetch(request)

            .then(response => {

                if (
                    response.ok &&
                    url.origin ===
                        self.location.origin
                ) {

                    const copy =
                        response.clone();

                    caches.open(
                        CACHE_NAME
                    ).then(cache =>
                        cache.put(
                            request,
                            copy
                        )
                    );
                }

                return response;

            })

            .catch(() =>
                caches.match(
                    request
                ).then(cached =>
                    cached ||
                    caches.match(
                        "./nur.html"
                    )
                )
            )

        );

    }
);


/* =========================================================
   PUSH
   ========================================================= */

self.addEventListener(
    "push",
    event => {

        let data = {};

        try {

            data =
                event.data
                    ? event.data.json()
                    : {};

        } catch (_) {

            data = {
                title:
                    "NUR Islamic",

                body:
                    event.data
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
                true,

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

            self.registration
                .showNotification(
                    title,
                    options
                )

        );

    }
);


/* =========================================================
   NOTIFICATION CLICK
   ========================================================= */

self.addEventListener(
    "notificationclick",
    event => {

        event.notification.close();

        const target =
            event.notification?.data?.url ||
            "./nur.html";

        event.waitUntil(

            clients.matchAll({
                type: "window",
                includeUncontrolled:
                    true
            })

            .then(list => {

                for (
                    const client
                    of list
                ) {

                    if (
                        "focus" in
                        client
                    ) {

                        try {

                            if (
                                "navigate" in
                                client
                            ) {
                                client.navigate(
                                    new URL(
                                        target,
                                        self.location.origin
                                    ).href
                                );
                            }

                        } catch (_) {}

                        return client.focus();
                    }
                }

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
   MESSAGE BRIDGE
   ========================================================= */

self.addEventListener(
    "message",
    event => {

        const message =
            event.data || {};

        if (
            message.type ===
            "SKIP_WAITING"
        ) {

            self.skipWaiting();

            return;
        }

        if (
            message.type ===
            "REFRESH_DAILY_CONTENT"
        ) {

            event.waitUntil(

                refreshDailyContent()

                .then(data => {

                    return self.registration
                        .showNotification(
                            "NUR — Daily Content",
                            {
                                body:
                                    [
                                        data.ayah?.reference,
                                        data.hadith?.reference
                                    ]
                                    .filter(Boolean)
                                    .join(" • "),

                                icon:
                                    "./logo.png",

                                badge:
                                    "./logo.png",

                                tag:
                                    "nur-daily-content",

                                renotify:
                                    true,

                                data: {
                                    url:
                                        "./nur.html",
                                    type:
                                        "daily-content"
                                }
                            }
                        );

                })

                .catch(() => {})
            );
        }

        if (
            message.type ===
            "SHOW_NOTIFICATION"
        ) {

            event.waitUntil(

                self.registration
                    .showNotification(
                        message.title ||
                            "NUR Islamic",
                        {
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
                                true,

                            data: {
                                url:
                                    message.url ||
                                    "./nur.html",

                                type:
                                    message.notificationType ||
                                    "general"
                            }
                        }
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
                refreshDailyContent()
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
    event => {

        if (
            event.tag ===
            "nur-daily-content"
        ) {

            event.waitUntil(

                refreshDailyContent()

                .then(data =>
                    self.registration
                        .showNotification(
                            "NUR — Daily Quran & Hadith",
                            {
                                body:
                                    [
                                        data.ayah?.urdu ||
                                            data.ayah?.english,
                                        data.hadith?.urdu ||
                                            data.hadith?.english
                                    ]
                                    .filter(Boolean)
                                    .join("\n\n"),

                                icon:
                                    "./logo.png",

                                badge:
                                    "./logo.png",

                                tag:
                                    "nur-daily-content",

                                renotify:
                                    true,

                                data: {
                                    url:
                                        "./nur.html",
                                    type:
                                        "daily-content"
                                }
                            }
                        )
                )

                .catch(() => {})
            );
        }

    }
);
