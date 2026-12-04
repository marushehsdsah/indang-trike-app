import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import NetInfo from '@react-native-community/netinfo';
import { io } from 'socket.io-client';
import { API_BASE_URL, requestApi } from '../services/api';
import { clearSessionCache, readSessionCache, updateSessionCache, writeSessionCache } from '../services/sessionCache';
import useLiveLocation from '../hooks/useLiveLocation';
import { TEST_DRIVE, TEST_LOCATION, driveStart, testLocationFor } from '../utils/testLocation';
import { createTestDrive, roadPath } from '../utils/testDrive';
import { getRoadGraph } from '../data/roadNetwork';
import { calculateRoute } from '../utils/roadGraph';
import { canOpenOffline, getSessionExpiry, rideToSave, savedRide } from '../utils/offlineSession';
import { ACTIVE_STATUSES, ASSIGNED_STATUSES, isFreshFix, mergeRide, toServerClock } from '../utils/rideState';
import { markRead, mergeMessages, newClientId, pendingMessage } from '../utils/chatThread';
import { isStaff } from '../utils/roles';
import { loginCredentials } from '../utils/username';

const Context = createContext(null);
const TOKEN_KEY = 'indanggo.session';
// With a saved offline copy, startup waits this long for the server before
// opening from the copy; a quick answer still opens straight onto a live ride.
const OFFLINE_START_WAIT_MS = 3000;
// The chat of one ride: its messages, including those still being sent.
const NO_CHAT = { rideId: null, messages: [], loaded: false };

export function AppProvider({ children }) {
  const [token, setToken] = useState(null), [user, setUser] = useState(null), [ride, setRide] = useState(null), [offer, setOffer] = useState(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(null), [connected, setConnected] = useState(false), [syncing, setSyncing] = useState(false);
  const [config, setConfig] = useState(null), [serverOffset, setServerOffset] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  // Whether the phone has internet at all, as opposed to `connected`, which is
  // the live link to the IndangGO server.
  const [online, setOnline] = useState(true);
  // chatNotice is the last message that came in while its chat was closed.
  const [chat, setChat] = useState(NO_CHAT), [chatNotice, setChatNotice] = useState(null);
  // Counts the server's "bookings changed" signals, so a driver's list of
  // available bookings knows to reload.
  const [bookingsVersion, setBookingsVersion] = useState(0);
  const tokenRef = useRef(null), socketRef = useRef(null), refreshSequence = useRef(0), current = useRef(null);
  const sessionGeneration = useRef(0), configRef = useRef(null), expiresAtRef = useRef(null), persistedRef = useRef(null);
  // The ride whose chat is on screen; messages arriving there are read at once.
  const viewingChat = useRef(null);
  // When each ride's chat was last marked read (Infinity while that is being
  // sent). A snapshot asked for before then may still count those messages
  // as unread, so the phone's own count is kept instead.
  const chatReadAt = useRef(new Map());
  // Counts up each time the server hid offensive words from something this
  // person sent; components/LanguageWarning.js warns them.
  const [languageWarning, setLanguageWarning] = useState(0);
  const noteCensored = useCallback((result) => { if (result?.censored) setLanguageWarning((count) => count + 1); return result; }, []);
  const activeRide = ride && ACTIVE_STATUSES.includes(ride.status);
  // Pilot admins can locate connected users while their app is open. Driver
  // availability remains a separate choice controlling ride requests. Admin
  // accounts do not ride, so their GPS is never tracked.
  // Staff accounts (an admin or superadmin) never ride, so their phone's GPS stays off.
  // Testing from outside Indang (utils/testLocation.js): a passenger stands at
  // the ICT Building and a driver at the U-Mall terminal (or in their TODA's
  // area). Once a test driver accepts, they drive slowly along the road to the
  // pickup, wait there once arrived, then drive the booked route to the
  // drop-off (utils/testDrive.js). With only the test drive on, GPS stays real
  // and the drive to the pickup starts where the driver really is when inside
  // Indang (else at the test terminal).
  const driverUser = user?.role === 'driver';
  const restingPlace = useMemo(() => (driverUser ? testLocationFor(user.toda) : TEST_LOCATION), [driverUser, user?.toda]);
  const testRide = TEST_DRIVE && driverUser && ride && ['accepted', 'arrived', 'in_progress'].includes(ride.status) ? ride : null;
  const testLocation = useMemo(() => {
    if (!testRide) return restingPlace;
    const pickup = testRide.trip?.pickup?.coordinate, dropoff = testRide.trip?.dropoff?.coordinate;
    if (!pickup || !dropoff) return restingPlace;
    // Waiting at the pickup counts as a drive too, so the driver stays there.
    if (testRide.status === 'arrived') return () => ({ coordinate: pickup });
    const path = testRide.status === 'accepted'
      ? roadPath(getRoadGraph(), driveStart(current.current?.gps?.fix, restingPlace), pickup, calculateRoute)
      : [pickup, ...(testRide.route?.coordinates ?? []), dropoff];
    return createTestDrive(path, Date.now()) ?? restingPlace;
  }, [testRide?.id, testRide?.status, restingPlace]);
  const gps = useLiveLocation(Boolean(user) && foreground && !isStaff(user.role), testLocation);
  current.current = { user, ride, token, foreground, gps, connected, serverOffset, chat };

  const clearSession = useCallback(async () => {
    sessionGeneration.current += 1; tokenRef.current = null; configRef.current = null; expiresAtRef.current = null; persistedRef.current = null;
    refreshSequence.current += 1; socketRef.current?.disconnect(); viewingChat.current = null; chatReadAt.current.clear();
    setToken(null); setUser(null); setRide(null); setOffer(null); setConfig(null); setConnected(false); setChat(NO_CHAT); setChatNotice(null);
    clearSessionCache();
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  }, []);
  // Saves what the next start needs to open without internet. Called only with
  // a state the server just returned for the current token; refreshes every
  // 15 s, so the file is rewritten only when the profile, the fares, or the
  // login's end change. The server moves that end on as the app is used
  // (sessionExpiresAt, at most once a day), so it may open offline that long.
  const persistSession = useCallback((sessionUser, settings, sessionExpiresAt) => {
    const signature = JSON.stringify([sessionUser, settings, sessionExpiresAt]);
    if (persistedRef.current === signature) return;
    persistedRef.current = signature;
    const previous = readSessionCache(), verifiedAt = Date.now();
    const sameUser = previous?.user?.id === sessionUser.id;
    expiresAtRef.current = getSessionExpiry({ loginExpiresAt: sessionExpiresAt ?? expiresAtRef.current, cachedExpiresAt: sameUser ? previous.expiresAt : undefined, verifiedAt });
    writeSessionCache({ ...(sameUser ? previous : {}), user: sessionUser, config: settings, expiresAt: expiresAtRef.current, verifiedAt });
  }, []);
  const request = useCallback(async (path, body, method) => {
    const requestToken = tokenRef.current;
    try { return await requestApi(path, { token: requestToken, body, method }); }
    catch (failure) {
      if (failure.status === 401 && tokenRef.current === requestToken) await clearSession();
      throw failure;
    }
  }, [clearSession]);
  // requestedAt is when the state was asked for, if known (see chatReadAt).
  const applyState = useCallback((state, requestedAt) => {
    setUser(state.user); setOffer(state.offer);
    setServerOffset(state.serverTime - Date.now());
    setRide((previous) => {
      const next = mergeRide(previous, state.ride || (previous?.id === state.lastRide?.id ? state.lastRide : null));
      const stale = next && previous?.id === next.id && next !== previous && (chatReadAt.current.get(next.id) ?? -Infinity) >= requestedAt;
      return stale ? { ...next, unreadMessages: previous.unreadMessages ?? 0 } : next;
    });
  }, []);
  const refresh = useCallback(async () => {
    if (!tokenRef.current) return;
    const requestToken = tokenRef.current, sequence = ++refreshSequence.current, requestedAt = Date.now();
    setSyncing(true);
    try {
      let [state, settings] = await Promise.all([request('/state'), configRef.current || request('/config')]);
      // An admin changed the fares (God view): fetch the ones now in force, so
      // the fare shown before booking is the one charged. If that fails, the
      // next refresh tries again; the server refuses a booking quoted with the
      // old fares meanwhile.
      if (state.fareRevision && settings?.fares?.revision !== state.fareRevision) settings = await request('/config').catch(() => settings);
      if (requestToken === tokenRef.current && sequence === refreshSequence.current) {
        configRef.current = settings; setConfig(settings); applyState(state, requestedAt); setError(null); persistSession(state.user, settings, state.sessionExpiresAt);
      }
      return state;
    } catch (failure) { if (requestToken === tokenRef.current) setError(failure.message); }
    finally { if (sequence === refreshSequence.current) setSyncing(false); }
  }, [request, applyState, persistSession]);
  const restore = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const saved = await SecureStore.getItemAsync(TOKEN_KEY);
      if (!saved) return;
      tokenRef.current = saved;
      const cached = readSessionCache(), offlineCopy = canOpenOffline(cached) ? cached : null;
      if (offlineCopy) expiresAtRef.current = offlineCopy.expiresAt;
      const verified = Promise.all([request('/state'), request('/config')]);
      let result = null, timer;
      if (offlineCopy) {
        // A failed or slow check opens from the copy; a 401 still logs out,
        // because request() clears the session whenever it arrives.
        verified.catch(() => {});
        const timeout = new Promise((resolve) => { timer = setTimeout(resolve, OFFLINE_START_WAIT_MS, null); });
        try { result = await Promise.race([verified, timeout]); } catch {} finally { clearTimeout(timer); }
      } else result = await verified;
      if (tokenRef.current !== saved) return;
      if (result) {
        const [state, settings] = result;
        configRef.current = settings; applyState(state); setConfig(settings); setToken(saved); persistSession(state.user, settings, state.sessionExpiresAt);
        return;
      }
      // configRef stays empty, so the first refresh online fetches current fares.
      // An ongoing trip reopens too, so a driver can keep navigating it.
      setUser(offlineCopy.user); setConfig(offlineCopy.config); setRide(savedRide(offlineCopy)); setToken(saved);
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }, [request, applyState, persistSession]);
  useEffect(() => { restore(); }, [restore]);
  // account: what the login field holds, a mobile number or a staff username.
  const signIn = useCallback(async (account, password) => {
    const generation = ++sessionGeneration.current;
    const result = await requestApi('/login', { body: loginCredentials(account, password) });
    if (generation !== sessionGeneration.current) return;
    await SecureStore.setItemAsync(TOKEN_KEY, result.token);
    if (generation !== sessionGeneration.current) return;
    configRef.current = null; expiresAtRef.current = result.expiresAt ?? null;
    tokenRef.current = result.token; setToken(result.token); setUser(result.user); setError(null);
    await refresh();
  }, [refresh]);
  const signOut = useCallback(async () => {
    const previousToken = tokenRef.current;
    await clearSession(); setError(null);
    if (previousToken) await requestApi('/logout', { token: previousToken, body: {} });
  }, [clearSession]);

  // Trip chat (utils/chat.js). Loads a ride's messages from the server,
  // keeping any still being sent.
  const loadChat = useCallback(async (rideId) => {
    const generation = sessionGeneration.current;
    const result = await request(`/rides/${rideId}/messages`);
    if (generation !== sessionGeneration.current) return;
    setChat((previous) => ({ rideId, loaded: true, messages: mergeMessages(previous.rideId === rideId ? previous.messages : [], result.messages) }));
  }, [request]);
  const markChatRead = useCallback(async (rideId) => {
    chatReadAt.current.set(rideId, Infinity);
    setRide((previous) => (previous?.id === rideId && previous.unreadMessages ? { ...previous, unreadMessages: 0 } : previous));
    setChatNotice((notice) => (notice?.rideId === rideId ? null : notice));
    try { await request(`/rides/${rideId}/messages/read`, {}); }
    finally { if (chatReadAt.current.get(rideId) === Infinity) chatReadAt.current.set(rideId, Date.now()); }
  }, [request]);
  // The chat screen calls this with its ride when it opens and null when it closes.
  const viewChat = useCallback((rideId) => {
    viewingChat.current = rideId;
    return rideId ? Promise.all([loadChat(rideId), markChatRead(rideId)]) : Promise.resolve();
  }, [loadChat, markChatRead]);
  const updateChat = useCallback((rideId, change) => setChat((previous) => (previous.rideId === rideId ? { ...previous, messages: change(previous.messages) } : previous)), []);
  // Sends a message the phone already shows as sending; it becomes the saved
  // copy, or "failed". A failure without a server answer (no internet) is
  // sent again when the live link comes back.
  const deliver = useCallback(async (rideId, message) => {
    const generation = sessionGeneration.current;
    try {
      const result = noteCensored(await request(`/rides/${rideId}/messages`, { clientId: message.clientId, ...(message.preset ? { preset: message.preset } : { text: message.text }) }));
      if (generation === sessionGeneration.current) updateChat(rideId, (messages) => mergeMessages(messages, [result.message]));
    } catch (failure) {
      if (generation !== sessionGeneration.current) return;
      updateChat(rideId, (messages) => messages.map((item) => (item.clientId === message.clientId && !item.id
        ? { ...item, status: 'failed', error: failure.status ? failure.message : null, retry: !failure.status } : item)));
    }
  }, [request, updateChat, noteCensored]);
  // content is { text } or { preset }.
  const sendChat = useCallback((rideId, content) => {
    const me = current.current.user;
    const message = pendingMessage({ clientId: newClientId(), content, senderId: me.id, senderRole: me.role === 'driver' ? 'driver' : 'passenger' });
    setChat((previous) => (previous.rideId === rideId ? { ...previous, messages: [...previous.messages, message] } : { ...NO_CHAT, rideId, messages: [message] }));
    return deliver(rideId, message);
  }, [deliver]);
  const retryChat = useCallback((rideId, clientId) => {
    const { chat: shown } = current.current;
    const message = shown.rideId === rideId ? shown.messages.find((item) => item.clientId === clientId && item.status === 'failed') : null;
    if (!message) return Promise.resolve();
    updateChat(rideId, (messages) => messages.map((item) => (item.clientId === clientId && !item.id ? { ...item, status: 'sending', error: null, retry: false } : item)));
    return deliver(rideId, message);
  }, [deliver, updateChat]);
  const dismissChatNotice = useCallback(() => setChatNotice(null), []);

  useEffect(() => NetInfo.addEventListener((state) => setOnline(state.isConnected !== false && state.isInternetReachable !== false)), []);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const active = state === 'active'; setForeground(active);
      if (!active) {
        socketRef.current?.disconnect(); setConnected(false);
      }
    });
    return () => subscription.remove();
  }, [request]);
  useEffect(() => {
    if (!token || !foreground) return undefined;
    const socket = io(API_BASE_URL, { auth: { token }, transports: ['websocket'], reconnectionDelayMax: 5000 });
    socketRef.current = socket;
    // A chat on screen reloads too, for messages sent while the link was down.
    socket.on('connect', () => { setConnected(true); refresh(); if (viewingChat.current) loadChat(viewingChat.current).catch(() => {}); });
    socket.on('disconnect', (reason) => { setConnected(false); if (reason === 'io server disconnect') refresh(); });
    socket.on('connect_error', () => { setConnected(false); refresh(); });
    socket.on('state:changed', refresh);
    socket.on('bookings:changed', () => setBookingsVersion((value) => value + 1));
    socket.on('driver:location', ({ rideId, location, connected: driverConnected }) => {
      setRide((previous) => previous?.id === rideId && ACTIVE_STATUSES.includes(previous.status) && (previous.driverLocation?.timestamp ?? 0) <= location.timestamp
        ? { ...previous, driverLocation: location, driverConnected, driverLocationAvailable: true } : previous);
    });
    socket.on('passenger:location', ({ rideId, location }) => {
      setRide((previous) => previous?.id === rideId && ASSIGNED_STATUSES.includes(previous.status) && (previous.passengerLocation?.timestamp ?? 0) <= location.timestamp
        ? { ...previous, passengerLocation: location } : previous);
    });
    // Both participants get every message, so the sender's other phones stay in step.
    socket.on('chat:message', ({ rideId, message }) => {
      updateChat(rideId, (messages) => mergeMessages(messages, [message]));
      if (message.senderId === current.current.user?.id) return;
      if (viewingChat.current === rideId) { markChatRead(rideId).catch(() => {}); return; }
      setRide((previous) => (previous?.id === rideId ? { ...previous, unreadMessages: (previous.unreadMessages ?? 0) + 1 } : previous));
      setChatNotice({ rideId, message });
    });
    socket.on('chat:read', ({ rideId, readerId, readAt }) => {
      if (readerId !== current.current.user?.id) { updateChat(rideId, (messages) => markRead(messages, readerId, readAt)); return; }
      // Read on another of this person's phones.
      chatReadAt.current.set(rideId, Date.now());
      setRide((previous) => (previous?.id === rideId && previous.unreadMessages ? { ...previous, unreadMessages: 0 } : previous));
      setChatNotice((notice) => (notice?.rideId === rideId ? null : notice));
    });
    const timer = setInterval(refresh, 15000);
    return () => { clearInterval(timer); socket.removeAllListeners(); socket.disconnect(); if (socketRef.current === socket) socketRef.current = null; };
  }, [token, foreground, refresh, loadChat, markChatRead, updateChat]);
  // The ongoing trip is saved with the offline copy (utils/offlineSession.js)
  // when it changes stage, not on every location update, and cleared once it ends.
  const userId = user?.id;
  useEffect(() => {
    if (userId) updateSessionCache(userId, { ride: rideToSave(ride) });
  }, [userId, ride?.id, ride?.status, ride?.version]);
  // Messages that failed for want of internet go out again once the link is back.
  useEffect(() => {
    if (!connected) return;
    const { rideId, messages } = current.current.chat;
    for (const message of messages) if (message.status === 'failed' && message.retry) retryChat(rideId, message.clientId);
  }, [connected, retryChat]);

  // The backend exposes these fixes to authorized pilot admins; private ride
  // events still reach only the assigned counterpart.
  const lastPublish = useRef({ timestamp: 0, wall: 0 });
  const driver = user?.role === 'driver';
  const publishing = Boolean(user) && foreground && connected;
  useEffect(() => {
    if (!publishing || gps.status !== 'ready' || !isFreshFix(gps.fix)) return;
    const interval = activeRide ? 2000 : 5000;
    if (gps.fix.timestamp <= lastPublish.current.timestamp || Date.now() - lastPublish.current.wall < interval) return;
    lastPublish.current = { timestamp: gps.fix.timestamp, wall: Date.now() };
    const generation = sessionGeneration.current;
    request(driver ? '/driver/location' : '/passenger/location', toServerClock(gps.fix, serverOffset)).catch((failure) => { if (generation === sessionGeneration.current) setError(failure.message); });
  }, [gps.fix, gps.status, publishing, driver, activeRide, request, serverOffset]);

  useEffect(() => {
    if (!user || !foreground || !connected || !['inaccurate', 'stale', 'denied', 'approximate', 'disabled', 'unavailable'].includes(gps.status)) return;
    const generation = sessionGeneration.current;
    request(driver ? '/driver/location/unavailable' : '/passenger/location/unavailable', { reason: gps.status }).then(() => {
      if (driver && generation === sessionGeneration.current) refresh();
    }).catch((failure) => { if (generation === sessionGeneration.current) setError(failure.message); });
  }, [gps.status, user?.id, driver, foreground, connected, request, refresh]);

  const setAvailable = useCallback(async (available) => {
    const generation = sessionGeneration.current;
    if (available) {
      if (!current.current.connected || !current.current.foreground) throw new Error('Connect to live updates before going online.');
      const fix = await current.current.gps.getCurrentFix();
      if (generation !== sessionGeneration.current) return;
      if (!current.current.foreground) throw new Error('Keep the app open to go online.');
      await request('/driver/location', toServerClock(fix, current.current.serverOffset));
    }
    if (generation !== sessionGeneration.current) return;
    const state = await request('/driver/availability', { available });
    if (generation !== sessionGeneration.current) return;
    refreshSequence.current += 1; applyState(state); setSyncing(false);
  }, [request, applyState]);
  const bookRide = useCallback(async (payload) => {
    const generation = sessionGeneration.current;
    try {
      // fareRevision names the fares the quote used; the server refuses the
      // booking if an admin changed them since.
      const { trip, passengers, note, idempotencyKey, fareRevision } = payload;
      const result = noteCensored(await request('/rides', { trip, passengers, note, idempotencyKey, fareType: 'special', fareRevision }));
      if (generation !== sessionGeneration.current) return;
      refreshSequence.current += 1;
      setRide((previous) => mergeRide(previous, result.ride)); await refresh(); return result.ride;
    } catch (failure) { if (generation === sessionGeneration.current) await refresh(); throw failure; }
  }, [request, refresh, noteCensored]);
  const rideAction = useCallback(async (id, action, body = {}) => {
    const generation = sessionGeneration.current;
    try {
      const result = await request(`/rides/${id}/${action}`, body);
      if (generation !== sessionGeneration.current) return;
      refreshSequence.current += 1;
      if (result.ride) setRide((previous) => mergeRide(previous, result.ride));
      await refresh(); return result;
    } catch (failure) { if (generation === sessionGeneration.current) await refresh(); throw failure; }
  }, [request, refresh]);
  // Rates the driver of an ended ride (completed, or cancelled once a driver
  // accepted); returns the updated ride.
  const rateRide = useCallback(async (id, rating) => {
    const result = noteCensored(await request(`/rides/${id}/rating`, rating));
    if (result.ride) setRide((previous) => previous?.id === result.ride.id ? mergeRide(previous, result.ride) : previous);
    return result.ride;
  }, [request, noteCensored]);
  // The driver reports the passenger of a finished trip; returns the updated ride.
  const reportRide = useCallback(async (id, report) => {
    const result = await request(`/rides/${id}/report`, report);
    if (result.ride) setRide((previous) => previous?.id === result.ride.id ? mergeRide(previous, result.ride) : previous);
    return result.ride;
  }, [request]);
  const dismissRide = useCallback(() => setRide((previous) => previous && ACTIVE_STATUSES.includes(previous.status) ? previous : null), []);

  return <Context.Provider value={{ languageWarning, user, ride, offer, token, loading, error, connected, online, syncing, config, gps, foreground, serverOffset,
    chat, chatNotice, bookingsVersion, loadChat, viewChat, sendChat, retryChat, dismissChatNotice,
    request, refresh, restore, signIn, signOut, setAvailable, bookRide, rideAction, rateRide, reportRide, dismissRide, clearError: () => setError(null) }}>{children}</Context.Provider>;
}
export const useApp = () => useContext(Context);
