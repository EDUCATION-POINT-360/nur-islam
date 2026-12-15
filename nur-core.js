
/**
 * NUR ISLAMIC PLATFORM
 * GLOBAL CORE ENGINE v3.0
 * Supabase + Realtime + Auth + OneSignal + Offline Sync
 * Quran + Hadith + Prayer + Tasbeeh + Bookmarks + Audio
 */

(function () {
  "use strict";

  if (window.NurCore) {
    console.warn("[NUR] Core already initialized.");
    return;
  }

  const CONFIG = {
    SUPABASE_URL: "https://hobepdyknlibhajehewz.supabase.co",
    SUPABASE_KEY: "sb_publishable_rQD-wbZmPwlYxkCvnO3KsA_ATsweH-g",

    STATE_KEY: "nur_global_state",
    QUEUE_KEY: "nur_offline_queue",
    VERSION: 3,

    CLOUD_TABLE: "user_analytics",
    SYNC_DELAY: 900,
    MAX_RETRIES: 8
  };

  const ADHAN_SOURCES = {
    standard: "https://www.islamcan.com/audio/adhan/azan1.mp3",
    fajr: "https://www.islamcan.com/audio/adhan/azan2.mp3"
  };

  const DEFAULT_STATE = {
    version: CONFIG.VERSION,

    user: {
      id: "guest_seeker",
      name: "Guest User",
      authenticated: false,
      isAnonymous: true,
      activeProfile: "Local"
    },

    readingHistory: {
      lastSurahId: null,
      lastSurahName: "",
      totalAyahsRead: 0,
      readingStreak: 0,
      completedSurahs: [],
      lastReadTimestamp: null,
      lastBookSlug: "",
      lastBookName: "",
      lastChapterId: null
    },

    hadithState: {
      lastBookSlug: "",
      lastBookName: "",
      lastChapterId: null,
      totalHadithRead: 0
    },

    prayerHistory: {},

    tasbeehAnalytics: {
      totalCounts: 0,
      currentSessionGoal: 33,
      zikrRegistry: {},
      dailyGoalsCompleted: 0
    },

    appUsage: {
      totalTimeSpent: 0,
      lastLogin: null,
      dailyStreak: 0
    },

    bookmarks: {
      quran: [],
      hadith: [],
      adkhar: []
    },

    settings: {
      notificationsEnabled: true,
      hapticFeedback: true,
      currentTheme: "default"
    },

    lastUpdated: null
  };

  let db = null;
  let authSubscription = null;
  let realtimeChannel = null;
  let adhanAudio = null;
  let alarmInterval = null;
  let syncTimer = null;
  let syncRunning = false;
  let initialized = false;
  let currentSession = null;

  const listeners = new Set();

  function log(...args) {
    console.log("[NUR Core]", ...args);
  }

  function warn(...args) {
    console.warn("[NUR Core]", ...args);
  }

  function emit(name, detail = {}) {
    window.dispatchEvent(
      new CustomEvent(name, { detail })
    );
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function mergeDefaults(saved, defaults) {
    if (!saved || typeof saved !== "object") {
      return clone(defaults);
    }

    const result = clone(defaults);

    Object.keys(saved).forEach(key => {
      if (
        saved[key] &&
        typeof saved[key] === "object" &&
        !Array.isArray(saved[key]) &&
        defaults[key] &&
        typeof defaults[key] === "object" &&
        !Array.isArray(defaults[key])
      ) {
        result[key] = mergeDefaults(
          saved[key],
          defaults[key]
        );
      } else {
        result[key] = saved[key];
      }
    });

    return result;
  }

  function loadState() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(CONFIG.STATE_KEY) || "null"
      );

      const state = mergeDefaults(saved, DEFAULT_STATE);

      if (!saved) {
        const oldId = localStorage.getItem("lastReadId");
        const oldName = localStorage.getItem("lastReadName");

        if (oldId) {
          state.readingHistory.lastSurahId = Number(oldId);
          state.readingHistory.lastSurahName =
            oldName || `Surah ${oldId}`;
        }

        try {
          const legacy = JSON.parse(
            localStorage.getItem("nur_growth_stats") || "{}"
          );

          Object.keys(legacy).forEach(date => {
            state.prayerHistory[date] = {
              ...(state.prayerHistory[date] || {}),
              _migratedScore: legacy[date]
            };
          });
        } catch (e) {
          warn("Legacy migration skipped", e);
        }
      }

      return state;

    } catch (error) {
      warn("Local state recovery:", error);
      return clone(DEFAULT_STATE);
    }
  }

  let state = loadState();

  function getQueue() {
    try {
      return JSON.parse(
        localStorage.getItem(CONFIG.QUEUE_KEY) || "[]"
      );
    } catch {
      return [];
    }
  }

  function setQueue(queue) {
    localStorage.setItem(
      CONFIG.QUEUE_KEY,
      JSON.stringify(queue)
    );
  }

  function notifyState() {
    const snapshot = clone(state);

    emit("nurStateSync", snapshot);

    listeners.forEach(callback => {
      try {
        callback(snapshot);
      } catch (error) {
        warn("State listener error:", error);
      }
    });
  }

  function persist(skipCloud = false) {
    state.lastUpdated = new Date().toISOString();

    localStorage.setItem(
      CONFIG.STATE_KEY,
      JSON.stringify(state)
    );

    notifyState();

    if (!skipCloud && state.user.authenticated) {
      scheduleCloudSync();
    }
  }

  function scheduleCloudSync() {
    if (syncTimer) clearTimeout(syncTimer);

    syncTimer = setTimeout(() => {
      pushToCloud();
    }, CONFIG.SYNC_DELAY);
  }

  // Load Supabase SDK safely.

  function loadSupabase() {
    return new Promise((resolve, reject) => {

      if (window.supabase?.createClient) {
        resolve();
        return;
      }

      let script = document.querySelector(
        'script[data-nur-supabase]'
      );

      if (!script) {
        script = document.createElement("script");

        script.src =
          "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

        script.dataset.nurSupabase = "true";
        script.async = true;

        document.head.appendChild(script);
      }

      script.addEventListener("load", () => {
        if (window.supabase?.createClient) {
          resolve();
        } else {
          reject(new Error("Supabase SDK unavailable."));
        }
      }, { once: true });

      script.addEventListener("error", () => {
        reject(new Error("Supabase SDK failed to load."));
      }, { once: true });

      if (window.supabase?.createClient) resolve();
    });
  }

  // Supabase initialization.

  async function initialize() {
    if (initialized) return db;

    try {
      await loadSupabase();

      db = window.supabase.createClient(
        CONFIG.SUPABASE_URL,
        CONFIG.SUPABASE_KEY,
        {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        }
      );

      const { data } = db.auth.onAuthStateChange(
        (event, session) => {
          currentSession = session;

          // Avoid awaiting Supabase operations inside this callback.
          if (session?.user) {
            Promise.resolve().then(() =>
              handleAuthenticatedUser(session.user, event)
            );
          } else if (event === "SIGNED_OUT") {
            handleSignedOut();
          }
        }
      );

      authSubscription = data.subscription;

      const { data: sessionData, error } =
        await db.auth.getSession();

      if (error) throw error;

      currentSession = sessionData.session;

      if (currentSession?.user) {
        await handleAuthenticatedUser(
          currentSession.user,
          "INITIAL_SESSION"
        );
      }

      initialized = true;

      log("Supabase connected successfully.");

      emit("nurCoreReady", {
        connected: true
      });

      return db;

    } catch (error) {
      warn("Initialization failed:", error);

      emit("nurCoreError", {
        message: error.message
      });

      return null;
    }
  }

  function handleSignedOut() {
    unsubscribeRealtime();

    state.user = {
      id: "guest_seeker",
      name: "Guest User",
      authenticated: false,
      isAnonymous: true,
      activeProfile: "Local"
    };

    persist(true);
    emit("nurAuthChanged", state.user);
  }

  async function handleAuthenticatedUser(user, event) {
    if (!db || !user) return;

    state.user = {
      id: user.id,
      name:
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.email ||
        "Faith Seeker",
      authenticated: true,
      isAnonymous: user.is_anonymous === true,
      activeProfile: "Cloud"
    };

    persist(true);

    await pullFromCloud();
    initializeRealtimeSync(user.id);

    await syncOneSignalIdentity(user.id);

    emit("nurAuthChanged", {
      ...state.user,
      event
    });

    scheduleCloudSync();
  }

  // Authentication APIs.

  async function signInGuest() {
    if (!db) await initialize();

    if (!db) {
      return { error: { message: "Supabase unavailable." } };
    }

    const { data, error } =
      await db.auth.signInAnonymously();

    if (error) warn("Guest login failed:", error);

    return { data, error };
  }

  async function signUp(email, password, fullName = "Faith Seeker") {
    if (!db) await initialize();

    if (!db) {
      return { error: { message: "Supabase unavailable." } };
    }

    return await db.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName
        }
      }
    });
  }

  async function login(email, password) {
    if (!db) await initialize();

    if (!db) {
      return { error: { message: "Supabase unavailable." } };
    }

    return await db.auth.signInWithPassword({
      email,
      password
    });
  }

  async function logout() {
    if (!db) return;

    unsubscribeRealtime();

    const { error } = await db.auth.signOut();

    if (error) {
      warn("Logout failed:", error);
      return { error };
    }

    return { error: null };
  }

  // Cloud State Sync.

  async function pushToCloud() {
    if (
      !db ||
      !state.user.authenticated ||
      !navigator.onLine ||
      syncRunning
    ) {
      return false;
    }

    syncRunning = true;

    try {
      const packet = {
        user_id: state.user.id,
        full_state: clone(state),
        updated_at: new Date().toISOString()
      };

      const { error } = await db
        .from(CONFIG.CLOUD_TABLE)
        .upsert(packet, {
          onConflict: "user_id"
        });

      if (error) throw error;

      setQueue([]);

      emit("nurCloudSynced", {
        userId: state.user.id,
        timestamp: packet.updated_at
      });

      log("Cloud synchronization successful.");

      return true;

    } catch (error) {
      warn("Cloud sync postponed:", error.message);

      const queue = getQueue();

      queue.push({
        type: "state_sync",
        timestamp: Date.now(),
        retries: 0
      });

      setQueue(queue.slice(-50));

      emit("nurCloudSyncError", {
        message: error.message
      });

      return false;

    } finally {
      syncRunning = false;
    }
  }

  async function pullFromCloud() {
    if (
      !db ||
      !state.user.authenticated ||
      !navigator.onLine
    ) return false;

    try {
      const { data, error } = await db
        .from(CONFIG.CLOUD_TABLE)
        .select("full_state, updated_at")
        .eq("user_id", state.user.id)
        .maybeSingle();

      if (error) throw error;

      if (data?.full_state) {
        const cloudState = mergeDefaults(
          data.full_state,
          DEFAULT_STATE
        );

        const cloudTime = new Date(
          data.updated_at || 0
        ).getTime();

        const localTime = new Date(
          state.lastUpdated || 0
        ).getTime();

        if (cloudTime > localTime) {
          state = cloudState;

          state.user = {
            ...state.user,
            ...{
              id: currentSession.user.id,
              authenticated: true,
              isAnonymous:
                currentSession.user.is_anonymous === true,
              activeProfile: "Cloud"
            }
          };

          localStorage.setItem(
            CONFIG.STATE_KEY,
            JSON.stringify(state)
          );

          notifyState();
        }
      } else {
        await pushToCloud();
      }

      emit("nurCloudPulled", {
        userId: state.user.id
      });

      return true;

    } catch (error) {
      warn("Cloud retrieval failed:", error.message);
      return false;
    }
  }

  // Realtime replication.

  function unsubscribeRealtime() {
    if (realtimeChannel && db) {
      db.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
  }

  function initializeRealtimeSync(userId) {
    if (!db || !userId) return;

    unsubscribeRealtime();

    realtimeChannel = db
      .channel(`nur-user-state-${userId}`)

      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: CONFIG.CLOUD_TABLE,
          filter: `user_id=eq.${userId}`
        },
        payload => {
          if (
            payload.new?.full_state &&
            payload.new.user_id === userId
          ) {
            const incoming = payload.new.full_state;

            const cloudTime = new Date(
              payload.new.updated_at || 0
            ).getTime();

            const localTime = new Date(
              state.lastUpdated || 0
            ).getTime();

            if (cloudTime > localTime) {
              state = mergeDefaults(
                incoming,
                DEFAULT_STATE
              );

              state.user.id = userId;
              state.user.authenticated = true;
              state.user.activeProfile = "Cloud";

              localStorage.setItem(
                CONFIG.STATE_KEY,
                JSON.stringify(state)
              );

              notifyState();

              emit("nurRealtimeUpdate", payload);
            }
          }
        }
      )

      .subscribe(status => {
        log("Realtime:", status);

        emit("nurRealtimeStatus", { status });
      });
  }

  // Multi-tab synchronization.

  window.addEventListener("storage", event => {
    if (event.key !== CONFIG.STATE_KEY || !event.newValue) {
      return;
    }

    try {
      const incoming = JSON.parse(event.newValue);

      const incomingTime = new Date(
        incoming.lastUpdated || 0
      ).getTime();

      const localTime = new Date(
        state.lastUpdated || 0
      ).getTime();

      if (incomingTime >= localTime) {
        state = mergeDefaults(incoming, DEFAULT_STATE);
        notifyState();
      }
    } catch (error) {
      warn("Cross-tab state error:", error);
    }
  });

  // OneSignal Web SDK v16 integration.
  // OneSignal must already be initialized by the main website.

  function getOneSignal() {
    return window.OneSignal || null;
  }

  async function syncOneSignalIdentity(userId) {
    const OneSignal = getOneSignal();

    if (!OneSignal || !userId) return false;

    try {
      if (OneSignal.login) {
        await OneSignal.login(userId);
      }

      await syncOneSignalSubscription();

      return true;

    } catch (error) {
      warn("OneSignal identity sync:", error.message);
      return false;
    }
  }

  async function syncOneSignalSubscription() {
    const OneSignal = getOneSignal();

    if (!OneSignal || !db || !state.user.authenticated) {
      return false;
    }

    try {
      const subscription =
        OneSignal.User?.PushSubscription;

      if (!subscription) return false;

      const subscriptionId = subscription.id;
      const optedIn = subscription.optedIn === true;

      if (!subscriptionId) {
        log("OneSignal subscription not created yet.");
        return false;
      }

      const record = {
        subscription_id: subscriptionId,
        user_id: state.user.id,
        external_id: state.user.id,
        opted_in: optedIn
      };

      const { error } = await db
        .from("onesignal_subscriptions")
        .upsert(record, {
          onConflict: "subscription_id"
        });

      if (error) throw error;

      emit("nurOneSignalSynced", {
        subscriptionId,
        optedIn
      });

      log("OneSignal subscription synced.");

      return true;

    } catch (error) {
      warn("OneSignal database sync:", error.message);
      return false;
    }
  }

  function bindOneSignalEvents() {
    const OneSignal = getOneSignal();

    if (!OneSignal?.User?.PushSubscription) return;

    try {
      OneSignal.User.PushSubscription.addEventListener(
        "change",
        () => {
          syncOneSignalSubscription();
        }
      );
    } catch (error) {
      warn("OneSignal listener:", error.message);
    }
  }

  // Quran progress.

  function saveSurahProgress(
    surahId,
    surahName,
    ayahsCount = 1
  ) {
    state.readingHistory.lastSurahId = Number(surahId);
    state.readingHistory.lastSurahName = surahName;

    state.readingHistory.totalAyahsRead +=
      Math.max(0, Number(ayahsCount) || 0);

    state.readingHistory.lastReadTimestamp =
      new Date().toISOString();

    localStorage.setItem("lastReadId", surahId);
    localStorage.setItem("lastReadName", surahName);

    persist();
  }

  // Hadith progress.

  function saveHadithProgress(
    bookSlug,
    bookName,
    chapterId
  ) {
    state.hadithState.lastBookSlug = bookSlug;
    state.hadithState.lastBookName = bookName;
    state.hadithState.lastChapterId = chapterId;

    state.hadithState.totalHadithRead++;

    state.readingHistory.lastBookSlug = bookSlug;
    state.readingHistory.lastBookName = bookName;
    state.readingHistory.lastChapterId = chapterId;

    persist();
  }

  // Prayer tracking.

  function setPrayerStatus(
    dateString,
    prayerId,
    completed
  ) {
    const valid = [
      "Fajr",
      "Dhuhr",
      "Asr",
      "Maghrib",
      "Isha"
    ];

    if (!valid.includes(prayerId)) {
      warn("Invalid prayer:", prayerId);
      return false;
    }

    if (!state.prayerHistory[dateString]) {
      state.prayerHistory[dateString] = {
        Fajr: false,
        Dhuhr: false,
        Asr: false,
        Maghrib: false,
        Isha: false
      };
    }

    state.prayerHistory[dateString][prayerId] =
      Boolean(completed);

    const daily = state.prayerHistory[dateString];

    const score = (
      valid.filter(p => daily[p] === true).length / 5
    ) * 100;

    try {
      const legacy = JSON.parse(
        localStorage.getItem("nur_growth_stats") || "{}"
      );

      legacy[dateString] = score;

      localStorage.setItem(
        "nur_growth_stats",
        JSON.stringify(legacy)
      );
    } catch (error) {
      warn("Prayer legacy stats:", error);
    }

    persist();

    emit("nurPrayerUpdated", {
      dateString,
      prayerId,
      completed,
      score
    });

    return true;
  }

  // Tasbeeh analytics.

  function recordTasbeehMetric(
    increment,
    zikrName,
    targetGoal
  ) {
    increment = Math.max(0, Number(increment) || 0);

    if (!increment) return;

    const registry = state.tasbeehAnalytics.zikrRegistry;

    const oldCount = Number(registry[zikrName] || 0);

    registry[zikrName] = oldCount + increment;

    state.tasbeehAnalytics.totalCounts += increment;

    state.tasbeehAnalytics.currentSessionGoal =
      Number(targetGoal) || 33;

    const oldCompleted = Math.floor(
      oldCount / Math.max(1, targetGoal)
    );

    const newCompleted = Math.floor(
      registry[zikrName] / Math.max(1, targetGoal)
    );

    state.tasbeehAnalytics.dailyGoalsCompleted +=
      Math.max(0, newCompleted - oldCompleted);

    persist();

    emit("nurTasbeehUpdated", {
      zikrName,
      count: registry[zikrName]
    });
  }

  // Application usage.

  function trackTime(minutes) {
    minutes = Math.max(0, Number(minutes) || 0);

    state.appUsage.totalTimeSpent += minutes;

    persist();
  }

  // Global bookmarks.

  function toggleGlobalBookmark(module, itemKey) {
    if (!["quran", "hadith", "adkhar"].includes(module)) {
      warn("Invalid bookmark module:", module);
      return false;
    }

    const list = state.bookmarks[module];

    const index = list.indexOf(itemKey);

    let added = false;

    if (index >= 0) {
      list.splice(index, 1);
    } else {
      list.push(itemKey);
      added = true;
    }

    persist();

    return added;
  }

  // Audio engine.

  function unlockAudio() {
    if (!adhanAudio) {
      adhanAudio = new Audio();
      adhanAudio.preload = "auto";
    }

    adhanAudio.src =
      "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==";

    adhanAudio.play()
      .then(() => {
        adhanAudio.pause();
        adhanAudio.currentTime = 0;
        log("Audio engine unlocked.");
      })
      .catch(() => {
        log("User interaction required for audio.");
      });
  }

  function playManualAdhan(type = "standard") {
    if (!adhanAudio) {
      adhanAudio = new Audio();
    }

    adhanAudio.src =
      ADHAN_SOURCES[type] || ADHAN_SOURCES.standard;

    adhanAudio.loop = false;

    return adhanAudio.play().catch(error => {
      warn("Adhan playback failed:", error.message);
      return false;
    });
  }

  function stopAdhan() {
    if (adhanAudio) {
      adhanAudio.pause();
      adhanAudio.currentTime = 0;
    }
  }

  // Prayer alarm engine.
  // The website must be open for browser-based alarms.

  function initializeAlarms(timetable) {
    if (alarmInterval) clearInterval(alarmInterval);

    const triggered = new Set();

    alarmInterval = setInterval(() => {
      const now = new Date();

      const today =
        `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;

      const currentTime =
        `${String(now.getHours()).padStart(2, "0")}:` +
        `${String(now.getMinutes()).padStart(2, "0")}`;

      Object.entries(timetable || {}).forEach(
        ([prayerName, alertTime]) => {

          const key = `${today}-${prayerName}-${alertTime}`;

          if (
            currentTime === alertTime &&
            !triggered.has(key)
          ) {
            triggered.add(key);

            playManualAdhan(
              prayerName.toLowerCase() === "fajr"
                ? "fajr"
                : "standard"
            );

            emit("nurAdhanTrigger", {
              name: prayerName,
              time: alertTime
            });
          }
        }
      });

    }, 1000);
  }

  // Online/offline recovery.

  window.addEventListener("online", async () => {
    emit("nurNetworkStatus", { online: true });

    if (state.user.authenticated) {
      await pushToCloud();
      await syncOneSignalSubscription();
    }
  });

  window.addEventListener("offline", () => {
    emit("nurNetworkStatus", { online: false });
  });

  // Retry queued sync after page visibility returns.

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && navigator.onLine) {
      if (state.user.authenticated) {
        pushToCloud();
      }
    }
  });

  // Public API.

  window.NurCore = {

    initialize,

    getSnapshot: () => clone(state),

    getClientInstance: () => db,

    getSession: () => currentSession,

    subscribe: callback => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },

    triggerSignUp: signUp,

    triggerLogin: login,

    triggerGuestLogin: signInGuest,

    triggerLogout: logout,

    saveSurahProgress,

    saveHadithProgress,

    setPrayerStatus,

    recordTasbeehMetric,

    trackTime,

    toggleGlobalBookmark,

    unlockAudio,

    playManualAdhan,

    stopAdhan,

    initializeAlarms,

    pushToCloud,

    pullFromCloud,

    syncOneSignalSubscription,

    syncOneSignalIdentity,

    getOfflineQueue: getQueue,

    getStatus: () => ({
      initialized,
      supabaseConnected: !!db,
      authenticated: state.user.authenticated,
      online: navigator.onLine,
      realtimeConnected: !!realtimeChannel,
      oneSignalAvailable: !!getOneSignal()
    }),

    destroy: () => {
      unsubscribeRealtime();

      if (authSubscription) {
        authSubscription.unsubscribe();
      }

      if (alarmInterval) clearInterval(alarmInterval);
      if (syncTimer) clearTimeout(syncTimer);

      listeners.clear();

      initialized = false;
    }
  };

  // Start core automatically.

  initialize().then(() => {
    bindOneSignalEvents();

    log("NUR Islamic Core v3.0 ready.");
  });

})();
