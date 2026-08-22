/*
 NUR History Bridge
 Include this file in Quran / Hadith / Tasbeeh / Namaz / Iftar pages.

 <script src="./nur-history-bridge.js"></script>

 No account, no Supabase, no npm.
 All data stays in the same browser origin's localStorage.
*/

(function () {
    'use strict';

    const KEY = 'nur_local_state_v5';

    const DEFAULT = {
        readingHistory: {
            totalAyahsRead: 0,
            lastSurahName: '',
            items: []
        },
        hadithState: {
            totalHadithRead: 0,
            lastBookName: '',
            items: []
        },
        tasbeehAnalytics: {
            totalCounts: 0,
            dailyGoalsCompleted: 0,
            items: []
        },
        prayerHistory: {},
        iftarHistory: {},
        activityHistory: [],
        bookmarks: {
            ayah: [],
            hadith: []
        },
        streakCounter: {
            currentStreak: 0,
            bestStreak: 0,
            lastActiveDate: ''
        }
    };

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function merge(base, incoming) {
        if (!incoming || typeof incoming !== 'object') {
            return base;
        }

        Object.keys(incoming).forEach(function (key) {
            const value = incoming[key];

            if (
                value &&
                typeof value === 'object' &&
                !Array.isArray(value) &&
                base[key] &&
                typeof base[key] === 'object' &&
                !Array.isArray(base[key])
            ) {
                base[key] = merge(base[key], value);
            } else {
                base[key] = value;
            }
        });

        return base;
    }

    function getState() {
        try {
            return merge(
                clone(DEFAULT),
                JSON.parse(localStorage.getItem(KEY) || '{}')
            );
        } catch (_) {
            return clone(DEFAULT);
        }
    }

    function save(state) {
        localStorage.setItem(
            KEY,
            JSON.stringify(state)
        );

        window.dispatchEvent(
            new CustomEvent('nurLocalStateChanged', {
                detail: state
            })
        );
    }

    function dateKey() {
        const d = new Date();

        return [
            d.getFullYear(),
            String(d.getMonth() + 1).padStart(2, '0'),
            String(d.getDate()).padStart(2, '0')
        ].join('-');
    }

    function touchStreak(state) {
        const today = dateKey();
        const last =
            state.streakCounter.lastActiveDate;

        if (last === today) {
            return;
        }

        if (!last) {
            state.streakCounter.currentStreak = 1;
        } else {
            const a =
                new Date(last + 'T00:00:00');

            const b =
                new Date(today + 'T00:00:00');

            const diff =
                Math.round(
                    (b - a) / 86400000
                );

            state.streakCounter.currentStreak =
                diff === 1
                    ? (state.streakCounter.currentStreak || 0) + 1
                    : 1;
        }

        state.streakCounter.bestStreak =
            Math.max(
                state.streakCounter.bestStreak || 0,
                state.streakCounter.currentStreak || 0
            );

        state.streakCounter.lastActiveDate =
            today;
    }

    function activity(
        state,
        type,
        payload
    ) {
        state.activityHistory.unshift({
            type: type,
            date: dateKey(),
            timestamp: new Date().toISOString(),
            ...(payload || {})
        });

        if (
            state.activityHistory.length >
            1000
        ) {
            state.activityHistory.length =
                1000;
        }

        touchStreak(state);
    }

    function recordQuran(data) {
        const state = getState();

        const item = {
            date: dateKey(),
            timestamp: new Date().toISOString(),
            ...(data || {})
        };

        state.readingHistory.items.push(item);

        state.readingHistory.totalAyahsRead =
            state.readingHistory.items.length;

        state.readingHistory.lastSurahName =
            item.surah ||
            item.surahName ||
            state.readingHistory.lastSurahName;

        activity(
            state,
            'quran',
            item
        );

        save(state);

        return item;
    }

    function recordHadith(data) {
        const state = getState();

        const item = {
            date: dateKey(),
            timestamp: new Date().toISOString(),
            ...(data || {})
        };

        state.hadithState.items.push(item);

        state.hadithState.totalHadithRead =
            state.hadithState.items.length;

        state.hadithState.lastBookName =
            item.book ||
            item.bookName ||
            state.hadithState.lastBookName;

        activity(
            state,
            'hadith',
            item
        );

        save(state);

        return item;
    }

    function recordTasbeeh(
        count,
        goalCompleted,
        meta
    ) {
        const state = getState();

        const item = {
            date: dateKey(),
            timestamp: new Date().toISOString(),
            count: Number(count) || 0,
            goalCompleted:
                Boolean(goalCompleted),
            ...(meta || {})
        };

        state.tasbeehAnalytics.items.push(
            item
        );

        state.tasbeehAnalytics.totalCounts =
            state.tasbeehAnalytics.items.reduce(
                function (sum, x) {
                    return sum +
                        (Number(x.count) || 0);
                },
                0
            );

        state.tasbeehAnalytics.dailyGoalsCompleted =
            state.tasbeehAnalytics.items.filter(
                function (x) {
                    return x.goalCompleted;
                }
            ).length;

        activity(
            state,
            'tasbeeh',
            item
        );

        save(state);

        return item;
    }

    function recordPrayer(
        prayer,
        done,
        extra
    ) {
        const state = getState();
        const key = dateKey();

        if (!state.prayerHistory[key]) {
            state.prayerHistory[key] = {};
        }

        state.prayerHistory[key][prayer] =
            done !== false;

        activity(
            state,
            'prayer',
            {
                prayer: prayer,
                done: done !== false,
                ...(extra || {})
            }
        );

        save(state);

        return state.prayerHistory[key];
    }

    function recordIftar(data) {
        const state = getState();

        const item = {
            date: dateKey(),
            timestamp: new Date().toISOString(),
            ...(data || {})
        };

        state.iftarHistory[dateKey()] =
            item;

        activity(
            state,
            'iftar',
            item
        );

        save(state);

        return item;
    }

    window.NURHistory = {
        key: KEY,
        getState: getState,
        save: function (state) {
            save(
                merge(
                    clone(DEFAULT),
                    state || {}
                )
            );
        },
        touchStreak: function () {
            const state = getState();
            touchStreak(state);
            save(state);
        },
        recordQuran: recordQuran,
        recordHadith: recordHadith,
        recordTasbeeh: recordTasbeeh,
        recordPrayer: recordPrayer,
        recordIftar: recordIftar,
        activity: function (type, data) {
            const state = getState();
            activity(state, type, data);
            save(state);
        }
    };

})();
