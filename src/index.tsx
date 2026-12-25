import { NativeModules, NativeEventEmitter, Platform, Linking } from 'react-native';
import { serializeProperties, serializeBatchEvents } from './serializeProperties';

const LINKING_ERROR =
  `The package '@linkzly/react-native-sdk' doesn't seem to be linked. Make sure: \n\n` +
  Platform.select({ ios: "- You have run 'pod install'\n", default: '' }) +
  '- You rebuilt the app after installing the package\n' +
  '- You are not using Expo Go\n';

const LinkzlyReactNative = NativeModules.LinkzlyReactNative
  ? NativeModules.LinkzlyReactNative
  : new Proxy(
    {},
    {
      get() {
        throw new Error(LINKING_ERROR);
      },
    }
  );

const eventEmitter = new NativeEventEmitter(LinkzlyReactNative);

// Type definitions
export enum Environment {
  PRODUCTION = 0,
  STAGING = 1,
  DEVELOPMENT = 2,
}

export interface DeepLinkData {
  url?: string;
  path?: string;
  parameters: Record<string, any>;
  smartLinkId?: string;
  clickId?: string;
}

export interface UniversalLinkEvent {
  url: string;
  path?: string;
  parameters: Record<string, any>;
  attributionData?: Record<string, any>;
}

export interface EventParameters {
  [key: string]: string | number | boolean | any;
}

export interface BatchEvent {
  eventName: string;
  parameters?: EventParameters;
}

/**
 * Batching strategy options
 * - "all" - Batch ALL events (install, open, purchase, custom)
 * - "smart" - Smart batching: only custom events (DEFAULT)
 * - "instant" - Send ALL events instantly (no batching)
 * - "custom" - Same as "smart"
 */
export type BatchingStrategy = 'all' | 'smart' | 'instant' | 'custom';

export interface AffiliateAttribution {
  clickId: string | null;
  programId: string | null;
  affiliateId: string | null;
  timestamp: number | null;
  hasAttribution: boolean;
  source: 'deep_link' | 'stored' | 'none';
}

/**
 * Debug batch configuration
 */
export interface DebugBatchConfig {
  strategy?: string;
  batchSize?: number;
  flushInterval?: number;
}

export interface GamingTrackingOptions {
  baseUrl?: string;
  endpointPath?: string;
  sdkVersion?: string;
  gameVersion?: string;
  includeTraits?: boolean;
  debug?: boolean;
  maxBatchSize?: number;
  maxBatchBytes?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  maxQueueSize?: number;
  sessionTimeoutMs?: number;
  autoSessionTracking?: boolean;
  signingSecret?: string;
}

export interface GamingTrackingStatus {
  pendingEventCount: number;
  hasInflightBatch: boolean;
}

/** One consent answer. `unspecified` means the app has no definite answer. */
export type ConsentState = 'granted' | 'denied' | 'unspecified';

/**
 * What you tell the SDK through `setConsent`. A field you leave out is not
 * sent to the native SDK, so the native SDK keeps its stored value.
 */
export interface ConsentOptions {
  analytics?: ConsentState;
  adUserData?: ConsentState;
  adPersonalization?: ConsentState;
}

/**
 * The consent you have set. A field is absent until you set it.
 * `capturedAt` (epoch milliseconds of the latest `setConsent` call) is
 * reported on iOS only.
 */
export interface ConsentSettings extends ConsentOptions {
  capturedAt?: number;
}

/** SKAdNetwork coarse conversion value (iOS 16.1+). */
export type CoarseConversionValue = 'low' | 'medium' | 'high';

const CONSENT_STATES: readonly string[] = ['granted', 'denied', 'unspecified'];
const CONSENT_FIELDS = ['analytics', 'adUserData', 'adPersonalization'] as const;
const COARSE_VALUES: readonly string[] = ['low', 'medium', 'high'];

// Event listener types
export type DeepLinkListener = (data: DeepLinkData) => void;
export type UniversalLinkListener = (data: UniversalLinkEvent) => void;

/** Where notification libraries put a push's data in what they hand a tap handler. */
const NOTIFICATION_DATA_KEYS = ['data', 'userInfo', 'notification', 'payload'];

/** How far below the given object a push's data is looked for. */
const NOTIFICATION_DATA_DEPTH = 2;

/** An object's own enumerable properties, each read once. */
type Snapshot = Record<string, unknown>;

/**
 * Finds a tapped push's own data in what a tap handler was given: the object itself,
 * or an object one or two levels down under `data`, `userInfo`, `notification` or
 * `payload` (where React Native Firebase, react-native-push-notification and Notifee
 * put it). A JSON string counts as the object it encodes. Returns the first object,
 * top first, that holds `campaign_id` or `flow_delivery_id`; the given object when
 * none does; null when it is not an object. Every property is read at most once, and
 * what is sent is what was read.
 */
function findNotificationData(input: unknown): Snapshot | null {
  const top = snapshot(input);
  if (top === null) {
    return null;
  }
  return findLinkzlyData(top, 0) ?? top;
}

function findLinkzlyData(candidate: Snapshot, depth: number): Snapshot | null {
  if (
    isLinkzlyId(candidate.campaign_id) ||
    isLinkzlyId(candidate.flow_delivery_id)
  ) {
    return candidate;
  }
  if (depth === NOTIFICATION_DATA_DEPTH) {
    return null;
  }
  for (const key of NOTIFICATION_DATA_KEYS) {
    const child = snapshot(candidate[key]);
    const found = child === null ? null : findLinkzlyData(child, depth + 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

/**
 * The own enumerable properties of an object, or of the one a JSON string encodes,
 * each read once; null for anything else. A property that throws when read counts
 * as missing.
 */
function snapshot(value: unknown): Snapshot | null {
  let candidate = value;
  if (typeof candidate === 'string') {
    const text = candidate.trim();
    if (!text.startsWith('{')) {
      return null;
    }
    try {
      candidate = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (
    candidate === null ||
    typeof candidate !== 'object' ||
    Array.isArray(candidate)
  ) {
    return null;
  }
  let keys: string[];
  try {
    keys = Object.keys(candidate);
  } catch {
    return null;
  }
  // No prototype, so a key named `__proto__` stays an ordinary key.
  const copy: Snapshot = Object.create(null);
  for (const key of keys) {
    try {
      copy[key] = (candidate as Record<string, unknown>)[key];
    } catch {
      // Left out.
    }
  }
  return copy;
}

function isLinkzlyId(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

class LinkzlySDK {
  // Constants
  private static readonly BACKEND_ATTRIBUTION_TIMEOUT_MS = 2000;
  private static readonly URL_PROCESSING_DEDUP_WINDOW_MS = 5000;

  // Event listeners
  private deepLinkListeners: Set<DeepLinkListener> = new Set();
  private universalLinkListeners: Set<UniversalLinkListener> = new Set();
  private deepLinkSubscription: any = null;
  private universalLinkSubscription: any = null;
  private linkingSubscription: any = null;

  // Configuration state
  private isAutoHandlingEnabled: boolean = true;
  private isConfigured: boolean = false;

  // Deep link processing state
  private pendingUrl: string | null = null;

  // Affiliate attribution state
  private affiliateClickId: string | null = null;
  private affiliateProgramId: string | null = null;
  private affiliateAffiliateId: string | null = null;
  private affiliateTimestamp: number | null = null;
  private affiliateExpiry: number | null = null;
  private processedUrls: Map<string, number> = new Map(); // URL -> timestamp
  private lastDeepLinkData: DeepLinkData | null = null;
  private pendingAttributionUrls: Set<string> = new Set(); // URLs waiting for backend attribution

  /**
   * Configure the Linkzly SDK
   * @param sdkKey Your Linkzly SDK key
   * @param environment Environment to use (production, staging, development)
   * @param options Configuration options
   * @param options.autoHandleDeepLinks Whether to automatically handle deep links (default: true)
   */
  async configure(
    sdkKey: string,
    environment: Environment = Environment.PRODUCTION,
    options?: {
      autoHandleDeepLinks?: boolean;
      autoTrackAppOpens?: boolean;
      /**
       * iOS only; Android ignores it. On a first launch where the person has not yet
       * answered the tracking prompt, the install event is held until they answer or
       * this many seconds pass, so it can carry the advertising ID. The deferred deep
       * link arrives with the answer to the install, so it waits as long. Your app
       * still has to show the prompt, with `requestTrackingPermission`. Left out or
       * 0 means no wait; values above 300 count as 300.
       */
      trackingPermissionWaitSeconds?: number;
    }
  ): Promise<void> {
    const wait = options?.trackingPermissionWaitSeconds;
    // The bridge takes finite numbers only, so `Number.isFinite` comes first.
    if (Platform.OS === 'ios' && Number.isFinite(wait) && (wait as number) > 0) {
      // Not awaited: both calls have to be queued now, in this order, so that a call
      // made right after `configure()` cannot reach the native SDK before it does.
      // `?.` lets a native build that is older than this method still configure.
      LinkzlyReactNative.waitForTrackingPermission?.(wait);
    }
    await LinkzlyReactNative.configure(sdkKey, environment);
    this.isConfigured = true;

    // Handle auto deep linking configuration
    if (options?.autoHandleDeepLinks !== undefined) {
      this.isAutoHandlingEnabled = options.autoHandleDeepLinks;
    }

    // Setup automatic deep link handling if enabled
    if (this.isAutoHandlingEnabled) {
      this.setupAutomaticDeepLinking();
    }

    // Process any pending URL that arrived before configuration
    if (this.pendingUrl) {
      await this.processDeepLink(this.pendingUrl);
      this.pendingUrl = null;
    }

    // Auto-track app open if enabled (default: true)
    const autoTrackAppOpens = options?.autoTrackAppOpens !== false;
    if (autoTrackAppOpens) {
      console.log('[LinkzlySDK] Auto-tracking app open');
      // Track open in background to not block configuration
      this.trackOpen().catch((error) => {
        console.error('[LinkzlySDK] Error auto-tracking open:', error);
      });
    }
  }

  /**
   * Handle a universal link (iOS) or app link (Android)
   * @param url The URL string to handle
   */
  async handleUniversalLink(url: string): Promise<DeepLinkData | null> {
    if (Platform.OS === 'ios') {
      await LinkzlyReactNative.handleUniversalLink(url);
      return null;
    } else {
      return await LinkzlyReactNative.handleAppLink(url);
    }
  }

  /**
   * Track an install event.
   * @returns Deep link data when attribution is available; null for organic installs or when the backend has no match.
   */
  async trackInstall(): Promise<DeepLinkData | null> {
    return await LinkzlyReactNative.trackInstall();
  }

  /**
   * Track an app open event
   * @returns Deep link data if available
   */
  async trackOpen(): Promise<DeepLinkData | null> {
    return await LinkzlyReactNative.trackOpen();
  }

  /**
   * Track a custom event
   * @param eventName Name of the event
   * @param parameters Optional event parameters. A Date is sent as ISO 8601 UTC
   *   text; null/undefined are left out; NaN, Infinity, an invalid Date, a BigInt
   *   or an unsupported object is left out with a warning. Never throws.
   */
  async trackEvent(
    eventName: string,
    parameters?: EventParameters
  ): Promise<void> {
    try {
      const properties = serializeProperties(eventName, parameters);
      await LinkzlyReactNative.trackEvent(eventName, properties);
    } catch (error) {
      console.warn(`[LinkzlySDK] trackEvent("${eventName}") failed:`, error);
    }
  }

  /**
   * Track a purchase event
   * @param parameters Purchase event parameters (e.g., amount, currency, items).
   *   The whole map goes to the native SDK unchanged. Optional keys it reads:
   *   `environment` (for example `sandbox` or `production`),
   *   `originalTransactionId` / `original_transaction_id`,
   *   `isRenewal` / `is_renewal` (boolean).
   */
  async trackPurchase(
    parameters?: EventParameters
  ): Promise<void> {
    await LinkzlyReactNative.trackPurchase(parameters || {});
  }

  /**
   * Track a refund of a prior purchase
   * @param parameters Refund parameters (revenue, currency, and the original transactionId).
   *   The whole map goes to the native SDK unchanged. The optional key
   *   `refundId` / `refund_id` names the refund.
   */
  async trackRefund(
    parameters?: EventParameters
  ): Promise<void> {
    await LinkzlyReactNative.trackRefund(parameters || {});
  }

  /**
   * Track multiple events in a batch
   * @param events Array of events to track. Properties follow the same rules
   *   as trackEvent.
   * @returns true if the native SDK reports success; false otherwise. Never throws.
   */
  async trackEventBatch(events: BatchEvent[]): Promise<boolean> {
    try {
      // On Android the properties also go under customData: Android SDK
      // versions up to now read only customData in trackEventBatch.
      const serialized = serializeBatchEvents(events, Platform.OS);
      const result = await LinkzlyReactNative.trackEventBatch(serialized);
      return result?.success === true;
    } catch (error) {
      console.warn('[LinkzlySDK] trackEventBatch failed:', error);
      return false;
    }
  }

  /**
   * Manually flush pending events to the server
   *
   * This will send all queued events immediately, useful for:
   * - Testing and debugging
   * - Before critical app transitions
   * - When you want to ensure events are sent before app termination
   *
   * @returns Promise resolving to success status
   */
  async flushEvents(): Promise<boolean> {
    const result = await LinkzlyReactNative.flushEvents();
    return result.success;
  }

  /**
   * Get the count of pending events in the queue
   *
   * Useful for monitoring and debugging batched event processing
   *
   * @returns Number of events waiting to be sent
   */
  async getPendingEventCount(): Promise<number> {
    return await LinkzlyReactNative.getPendingEventCount();
  }

  /**
   * Configure additive Gaming Tracking module.
   * Existing MMP/deep-linking behavior remains unchanged.
   */
  async configureGamingTracking(
    apiKey: string,
    organizationId: string,
    gameId: string,
    environment: Environment = Environment.PRODUCTION,
    options: GamingTrackingOptions = {}
  ): Promise<void> {
    await LinkzlyReactNative.configureGamingTracking(
      apiKey,
      organizationId,
      gameId,
      environment,
      options
    );
  }

  /**
   * Set or update gaming player identity.
   */
  async identifyGamingPlayer(playerId: string, traits?: Record<string, any>): Promise<void> {
    await LinkzlyReactNative.identifyGamingPlayer(playerId, traits || null);
  }

  /**
   * Track a gaming event through the new gaming pipeline.
   */
  async trackGamingEvent(
    eventType: string,
    data: Record<string, any> = {},
    immediate = false
  ): Promise<void> {
    await LinkzlyReactNative.trackGamingEvent(eventType, data, immediate);
  }

  /**
   * Force flush gaming events.
   */
  async flushGamingEvents(): Promise<void> {
    await LinkzlyReactNative.flushGamingEvents();
  }

  async startGamingSession(): Promise<void> {
    await LinkzlyReactNative.startGamingSession();
  }

  async endGamingSession(): Promise<void> {
    await LinkzlyReactNative.endGamingSession();
  }

  async setGamingAttribution(
    clickId?: string,
    deferredDeepLink?: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    await LinkzlyReactNative.setGamingAttribution(
      clickId ?? null,
      deferredDeepLink ?? null,
      metadata || null
    );
  }

  async clearGamingAttribution(): Promise<void> {
    await LinkzlyReactNative.clearGamingAttribution();
  }

  async resetGamingTracking(): Promise<void> {
    await LinkzlyReactNative.resetGamingTracking();
  }

  async getGamingStatus(): Promise<GamingTrackingStatus> {
    return await LinkzlyReactNative.getGamingStatus();
  }

  /**
   * Set the user ID for attribution
   * @param userID User identifier
   */
  async setUserID(userID: string): Promise<void> {
    await LinkzlyReactNative.setUserID(userID);
  }

  /**
   * Get the current user ID
   * @returns Current user ID or null
   */
  async getUserID(): Promise<string | null> {
    return await LinkzlyReactNative.getUserID();
  }

  /**
   * Register a push notification device token (APNs on iOS, FCM on Android) with
   * Linkzly's device registry. Safe to call on every launch — the native SDK throttles
   * network calls and only registers when something meaningful changed.
   * @param token The device push token
   */
  async setNotificationToken(token: string): Promise<void> {
    await LinkzlyReactNative.setNotificationToken(token);
  }

  /**
   * Get the currently stored push notification token, if any.
   * @returns The token or null
   */
  async getNotificationToken(): Promise<string | null> {
    return await LinkzlyReactNative.getNotificationToken();
  }

  /**
   * Whether a push notification token is currently stored.
   */
  async hasNotificationToken(): Promise<boolean> {
    return await LinkzlyReactNative.hasNotificationToken();
  }

  /**
   * Clear the stored push token locally and revoke it server-side
   * (e.g. on logout or when notifications are disabled).
   */
  async clearNotificationToken(): Promise<void> {
    await LinkzlyReactNative.clearNotificationToken();
  }

  /**
   * Report that the user tapped a Linkzly push notification. Call it from your own
   * tap handler, after `configure`, with what your notification library handed that
   * handler, unchanged: a React Native Firebase remote message or its `data`, a
   * react-native-push-notification notification, a Notifee `detail.notification`, or
   * the data map itself. The SDK finds the push's own data in it: the object itself,
   * or one or two levels down under `data`, `userInfo`, `notification` or `payload`,
   * a JSON string counting as the object it encodes. The native SDK reports the open
   * only when that data carries Linkzly's `campaign_id` or `flow_delivery_id` (a
   * triggered push also carries `flow_id`); any other notification is ignored.
   *
   * Fire and forget: the promise resolves with nothing and never rejects, whatever
   * happens on the native side, so the call is safe in a tap handler. Called before
   * `configure`, or while analytics consent is denied, it does nothing: configure the
   * SDK before your notification library hands over the tap that launched the app.
   *
   * @param data The tapped notification, or its data, as your library gave it. Pass
   *   it unchanged: a copy cut down to the fields your app routes on can lose
   *   `campaign_id`. Only string values are passed on; other values are dropped.
   *   Anything that is not an object, or a JSON string of one, does nothing.
   * @param actionId The id of the action button the user tapped. Leave it out (or
   *   pass null or an empty string) for a tap on the notification itself.
   */
  async trackNotificationOpen(
    data?: unknown,
    actionId?: string | null
  ): Promise<void> {
    try {
      const found = findNotificationData(data);
      if (found === null) {
        return;
      }
      const stringData: Record<string, string> = {};
      for (const key of Object.keys(found)) {
        const value = found[key];
        if (typeof value === 'string') {
          stringData[key] = value;
        }
      }
      const action =
        typeof actionId === 'string' && actionId.length > 0 ? actionId : null;
      await LinkzlyReactNative.trackNotificationOpen(stringData, action);
    } catch {
      // Never rejects: an open report must not break the app's tap handler.
    }
  }

  /**
   * Enable or disable tracking
   * @param enabled Whether tracking should be enabled
   */
  async setTrackingEnabled(enabled: boolean): Promise<void> {
    await LinkzlyReactNative.setTrackingEnabled(enabled);
  }

  /**
   * Check if tracking is enabled
   * @returns Whether tracking is enabled
   */
  async isTrackingEnabled(): Promise<boolean> {
    return await LinkzlyReactNative.isTrackingEnabled();
  }

  /**
   * Get the visitor ID
   * @returns Visitor ID
   */
  async getVisitorID(): Promise<string> {
    return await LinkzlyReactNative.getVisitorID();
  }

  /**
   * Reset the visitor ID (generates a new one)
   */
  async resetVisitorID(): Promise<void> {
    await LinkzlyReactNative.resetVisitorID();
  }

  /**
   * Update SKAdNetwork conversion value (iOS 14+ only)
   * @param value Conversion value (0-63)
   * @param coarseValue Optional coarse value: 'low', 'medium' or 'high'
   *   (iOS 16.1+; on an older iOS only the fine value is sent). Any other
   *   word is ignored and only the fine value is sent.
   * @param lockWindow Optional. With a valid `coarseValue`, locks the
   *   postback window. Ignored without one.
   */
  async updateConversionValue(
    value: number,
    coarseValue?: CoarseConversionValue,
    lockWindow?: boolean
  ): Promise<boolean> {
    if (Platform.OS !== 'ios') {
      console.warn('SKAdNetwork is iOS only');
      return false;
    }
    const result =
      typeof coarseValue === 'string' && COARSE_VALUES.includes(coarseValue)
        ? await LinkzlyReactNative.updateConversionValueWithCoarse(
            value,
            coarseValue,
            lockWindow === true
          )
        : await LinkzlyReactNative.updateConversionValue(value);
    return result.success;
  }

  /**
   * Tell the SDK what the user agreed to. Only the fields you pass are changed;
   * a field you leave out keeps its stored value, and an empty object does
   * nothing. Until the first call the SDK sends no consent at all.
   *
   * - Every later event carries the consent as it was when the event was created.
   * - While `analytics` is 'denied' the SDK creates no events.
   * - With `adUserData` 'denied' the SDK sends no advertising ID.
   * - A denial is also sent to Linkzly's server. A grant is never sent to the
   *   server's current-state endpoint (it only tightens), so calling this with
   *   'granted' cannot undo a denial already recorded on the server.
   *
   * Rejects with code `INVALID_CONSENT`, before anything reaches the native
   * SDK, when a field is not 'granted', 'denied' or 'unspecified'.
   */
  async setConsent(consent: ConsentOptions): Promise<void> {
    const fields: Record<string, ConsentState> = {};
    for (const field of CONSENT_FIELDS) {
      const state = (consent as Record<string, unknown> | null | undefined)?.[field];
      if (state === undefined || state === null) {
        continue;
      }
      if (typeof state !== 'string' || !CONSENT_STATES.includes(state)) {
        const error: Error & { code?: string } = new Error(
          `[LinkzlySDK] setConsent: ${field} must be 'granted', 'denied' or 'unspecified'`
        );
        error.code = 'INVALID_CONSENT';
        throw error;
      }
      fields[field] = state as ConsentState;
    }
    if (Object.keys(fields).length === 0) {
      return;
    }
    await LinkzlyReactNative.setConsent(fields);
  }

  /**
   * The consent you have set, or null if `setConsent` was never called.
   */
  async getConsent(): Promise<ConsentSettings | null> {
    const consent = await LinkzlyReactNative.getConsent();
    return consent === undefined || consent === null ? null : consent;
  }

  /**
   * Request App Tracking Transparency permission (iOS 14.5+ only)
   * @returns ATT status: 'authorized', 'denied', 'restricted', or 'notDetermined'
   */
  async requestTrackingPermission(): Promise<string> {
    if (Platform.OS !== 'ios') {
      console.warn('App Tracking Transparency is iOS only');
      return 'unsupported';
    }
    return await LinkzlyReactNative.requestTrackingPermission();
  }

  /**
   * Enable or disable advertising identifier tracking (IDFA/GAID)
   * This is separate from general analytics tracking
   * @param enabled Whether to collect advertising identifiers
   */
  async setAdvertisingTrackingEnabled(enabled: boolean): Promise<void> {
    if (!LinkzlyReactNative.setAdvertisingTrackingEnabled) {
      throw new Error(
        'setAdvertisingTrackingEnabled is not available. Make sure you have:\n' +
        '1. Run "pod install" in the ios directory\n' +
        '2. Rebuilt the app after adding native methods\n' +
        '3. The native module is properly linked'
      );
    }
    await LinkzlyReactNative.setAdvertisingTrackingEnabled(enabled);
  }

  /**
   * Check if advertising identifier tracking is enabled
   * @returns Whether advertising tracking is enabled
   */
  async isAdvertisingTrackingEnabled(): Promise<boolean> {
    return await LinkzlyReactNative.isAdvertisingTrackingEnabled();
  }

  /**
   * Get the current IDFA value (iOS only)
   * Returns null if ATT not authorized, advertising tracking disabled, or on Android
   * @returns IDFA string or null
   */
  async getIDFA(): Promise<string | null> {
    if (Platform.OS !== 'ios') {
      console.warn('IDFA is iOS only');
      return null;
    }
    if (!LinkzlyReactNative.getIDFA) {
      throw new Error(
        'getIDFA is not available. Make sure you have:\n' +
        '1. Run "pod install" in the ios directory\n' +
        '2. Rebuilt the app after adding native methods\n' +
        '3. The native module is properly linked'
      );
    }
    const result = await LinkzlyReactNative.getIDFA();
    return result === null || result === undefined ? null : String(result);
  }

  /**
   * Get the current ATT authorization status (iOS only)
   * Returns null if iOS < 14.5 or on Android
   * @returns ATT status: 'authorized', 'denied', 'restricted', 'notDetermined', or null
   */
  async getATTStatus(): Promise<string | null> {
    if (Platform.OS !== 'ios') {
      console.warn('ATT is iOS only');
      return null;
    }
    if (!LinkzlyReactNative.getATTStatus) {
      throw new Error(
        'getATTStatus is not available. Make sure you have:\n' +
        '1. Run "pod install" in the ios directory\n' +
        '2. Rebuilt the app after adding native methods\n' +
        '3. The native module is properly linked'
      );
    }
    const result = await LinkzlyReactNative.getATTStatus();
    return result === null || result === undefined ? null : String(result);
  }

  /**
   * Add a listener for deep link events
   * @param listener Callback function to handle deep link data
   * @returns Function to remove the listener
   */
  addDeepLinkListener(listener: DeepLinkListener): () => void {
    this.deepLinkListeners.add(listener);

    // Setup native event listener if not already done
    if (this.deepLinkSubscription === null) {
      this.deepLinkSubscription = eventEmitter.addListener(
        'LinkzlyDeepLinkReceived',
        (data: DeepLinkData) => {
          // This event can now come from multiple sources:
          // 1. Android: Direct native module emission from onNewIntent (NEW)
          // 2. iOS: handleUniversalLink native response
          // 3. Both: Backend attribution enrichment
          // 4. Both: React Native Linking.addEventListener (existing, unreliable on Android)

          // Deduplication: Skip if this URL is currently being processed
          if (data.url && this.pendingAttributionUrls.has(data.url)) {
            console.log('[LinkzlySDK] Skipping native event for URL being processed:', data.url);
            return;
          }

          // Check if this URL was just processed via processDeepLink (from Linking.addEventListener)
          // Use a shorter 2-second window for dual-emission scenarios
          if (data.url) {
            const lastProcessed = this.processedUrls.get(data.url);
            const now = Date.now();
            if (lastProcessed && (now - lastProcessed) < 2000) {
              console.log('[LinkzlySDK] Skipping duplicate native event (already processed via Linking):', data.url);
              return;
            }
            // Mark as processed to prevent Linking.addEventListener from duplicating
            this.processedUrls.set(data.url, now);
          }

          // Native events typically come from backend attribution (iOS/Android)
          // or direct intent handling (Android warm start)
          console.log('[LinkzlySDK] Native deep link event received:', {
            url: data.url,
            path: data.path,
            smartLinkId: data.smartLinkId,
            clickId: data.clickId,
          });

          this.notifyDeepLinkListeners(data);
        }
      );
    }

    // If there's cached deep link data, immediately call the listener
    if (this.lastDeepLinkData) {
      console.log('[LinkzlySDK] Calling new listener with cached deep link data');
      listener(this.lastDeepLinkData);
    }

    // Return unsubscribe function
    return () => {
      this.deepLinkListeners.delete(listener);

      // Remove native listener if no more JS listeners
      if (this.deepLinkListeners.size === 0 && this.deepLinkSubscription) {
        this.deepLinkSubscription.remove();
        this.deepLinkSubscription = null;
      }
    };
  }

  /**
   * Add a listener for universal link events
   * @param listener Callback function to handle universal link data
   * @returns Function to remove the listener
   */
  addUniversalLinkListener(listener: UniversalLinkListener): () => void {
    this.universalLinkListeners.add(listener);

    // Setup native event listener if not already done
    if (this.universalLinkSubscription === null) {
      this.universalLinkSubscription = eventEmitter.addListener(
        'LinkzlyUniversalLinkReceived',
        (data: UniversalLinkEvent) => {
          this.universalLinkListeners.forEach((l) => l(data));
        }
      );
    }

    // Return unsubscribe function
    return () => {
      this.universalLinkListeners.delete(listener);

      // Remove native listener if no more JS listeners
      if (
        this.universalLinkListeners.size === 0 &&
        this.universalLinkSubscription
      ) {
        this.universalLinkSubscription.remove();
        this.universalLinkSubscription = null;
      }
    };
  }

  /**
   * Remove all event listeners
   */
  removeAllListeners(): void {
    this.deepLinkListeners.clear();
    this.universalLinkListeners.clear();

    if (this.deepLinkSubscription) {
      this.deepLinkSubscription.remove();
      this.deepLinkSubscription = null;
    }

    if (this.universalLinkSubscription) {
      this.universalLinkSubscription.remove();
      this.universalLinkSubscription = null;
    }

    if (this.linkingSubscription) {
      this.linkingSubscription.remove();
      this.linkingSubscription = null;
    }
  }

  /**
   * Setup automatic deep link handling
   * Captures URLs from the OS (both cold and warm starts)
   * @private
   */
  private setupAutomaticDeepLinking(): void {
    // Handle cold start - URL that opened the app
    Linking.getInitialURL()
      .then((url: string | null) => {
        if (url) {
          console.log('[LinkzlySDK] Initial URL detected (cold start):', url);
          this.processDeepLink(url).catch((error) => {
            console.error('[LinkzlySDK] Error processing initial URL:', error);
          });
        }
      })
      .catch((error: Error) => {
        console.error('[LinkzlySDK] Error getting initial URL:', error);
      });

    // Handle warm start - URL opened while app was running/backgrounded
    if (!this.linkingSubscription) {
      this.linkingSubscription = Linking.addEventListener('url', (event: { url: string }) => {
        console.log('[LinkzlySDK] URL event received (warm start):', event.url);
        this.processDeepLink(event.url).catch((error) => {
          console.error('[LinkzlySDK] Error processing URL event:', error);
        });
      });
    }
  }

  /**
   * Process a deep link URL
   * Follows professional SDK pattern: parse immediately, enrich with backend, notify once
   * @private
   */
  private async processDeepLink(url: string): Promise<void> {
    const now = Date.now();

    // Cleanup old processed URLs periodically (prevent memory leaks)
    this.cleanupOldProcessedUrls(now);

    // Deduplication: Skip if URL was processed recently (within dedup window)
    const lastProcessed = this.processedUrls.get(url);
    if (lastProcessed && (now - lastProcessed) < LinkzlySDK.URL_PROCESSING_DEDUP_WINDOW_MS) {
      console.log('[LinkzlySDK] URL processed recently, skipping duplicate:', url);
      return;
    }

    // Mark URL as being processed
    this.processedUrls.set(url, now);
    this.pendingAttributionUrls.add(url);

    // If SDK not configured yet, store URL for later processing
    if (!this.isConfigured) {
      console.log('[LinkzlySDK] SDK not configured yet, storing URL for later processing');
      this.pendingUrl = url;
      this.pendingAttributionUrls.delete(url);
      return;
    }

    try {
      // Step 1: Parse URL immediately to extract basic data
      const immediateData = this.parseUrlToDeepLinkData(url);

      // Step 2: Pass URL to native SDK (stores for backend attribution)
      // On Android, this may return immediate data; on iOS, it returns null
      const nativeData = await this.handleUniversalLink(url);

      // Step 3: Merge immediate and native data
      let mergedData = this.mergeDeepLinkData(immediateData, nativeData);

      // Step 4: Attempt to get backend attribution (with timeout)
      // This enriches data with attribution from backend if available
      const enrichedData = await this.enrichWithBackendAttribution(mergedData, url);

      // Note: Affiliate attribution is NOT auto-captured here.
      // The client app must call captureAffiliateAttribution(url) explicitly
      // in its deep link handler, consistent with the iOS and Android native SDKs.

      // Step 5: Notify listeners once with final data
      this.notifyDeepLinkListeners(enrichedData);

      // Cleanup: Remove from pending set
      this.pendingAttributionUrls.delete(url);

    } catch (error) {
      console.error('[LinkzlySDK] Error processing deep link:', error);
      this.pendingAttributionUrls.delete(url);

      // Fallback: Notify with basic parsed data even on error
      const fallbackData = this.parseUrlToDeepLinkData(url);
      this.notifyDeepLinkListeners(fallbackData);
    }
  }

  /**
   * Parse URL string into DeepLinkData object
   * Extracts path, query parameters, and attribution IDs
   * @private
   */
  private parseUrlToDeepLinkData(url: string): DeepLinkData {
    const parameters: Record<string, any> = {};
    let path = '/';

    try {
      const urlParts = url.split('?');

      // Extract path
      if (urlParts.length > 0) {
        const urlWithoutQuery = urlParts[0];
        // Match standard URLs: protocol://host/path
        const standardMatch = urlWithoutQuery.match(/^[^:]+:\/\/[^\/]+(\/.*)?$/);
        if (standardMatch && standardMatch[1]) {
          path = standardMatch[1];
        } else {
          // Match custom schemes: scheme://path
          const customMatch = urlWithoutQuery.match(/^[^:]+:\/\/(.+)$/);
          if (customMatch && customMatch[1]) {
            path = '/' + customMatch[1];
          }
        }
      }

      // Extract query parameters
      if (urlParts.length > 1) {
        const queryString = urlParts[1];
        const params = queryString.split('&');
        params.forEach((param: string) => {
          const [key, value] = param.split('=');
          if (key && value) {
            try {
              parameters[decodeURIComponent(key)] = decodeURIComponent(value);
            } catch (e) {
              // Fallback if decoding fails
              parameters[key] = value;
            }
          }
        });
      }
    } catch (error) {
      console.warn('[LinkzlySDK] Error parsing URL:', error);
    }

    // Extract smartLinkId and clickId before removing from parameters
    const smartLinkId = parameters.slid || parameters.smartLinkId || undefined;
    const clickId = parameters.cid || parameters.clickId || undefined;

    // Remove attribution IDs from parameters to avoid duplication
    // These are extracted as top-level properties
    delete parameters.slid;
    delete parameters.smartLinkId;
    delete parameters.cid;
    delete parameters.clickId;

    return {
      url: url,
      path: path,
      parameters: parameters,
      smartLinkId: smartLinkId,
      clickId: clickId,
    };
  }

  /**
   * Merge two DeepLinkData objects, with second taking precedence
   * @private
   */
  private mergeDeepLinkData(
    primary: DeepLinkData,
    secondary: DeepLinkData | null
  ): DeepLinkData {
    if (!secondary) {
      return primary;
    }

    return {
      url: secondary.url || primary.url,
      path: secondary.path || primary.path,
      smartLinkId: secondary.smartLinkId || primary.smartLinkId,
      clickId: secondary.clickId || primary.clickId,
      parameters: {
        ...primary.parameters,
        ...secondary.parameters, // Secondary parameters override primary
      },
    };
  }

  /**
   * Attempt to enrich deep link data with backend attribution
   * Uses timeout to avoid blocking user experience
   * @private
   */
  private async enrichWithBackendAttribution(
    data: DeepLinkData,
    url: string
  ): Promise<DeepLinkData> {
    // On iOS, handleUniversalLink returns null, so we rely on native events
    // On Android, we may get immediate data but backend attribution comes later
    // For now, return the data as-is; backend attribution will come via native events
    // if available (handled by addDeepLinkListener's native event subscription)

    return data;
  }

  /**
   * Cleanup old processed URLs to prevent memory leaks
   * Removes entries older than 1 hour
   * @private
   */
  private cleanupOldProcessedUrls(now: number): void {
    const maxAge = 60 * 60 * 1000; // 1 hour
    for (const [url, timestamp] of this.processedUrls.entries()) {
      if (now - timestamp > maxAge) {
        this.processedUrls.delete(url);
      }
    }
  }

  /**
   * Notify all deep link listeners with data
   * Includes deduplication check to prevent duplicate notifications
   * @private
   */
  private notifyDeepLinkListeners(data: DeepLinkData): void {
    // Deduplication: Skip if this is the same data we just sent
    if (
      this.lastDeepLinkData &&
      this.lastDeepLinkData.url === data.url &&
      this.lastDeepLinkData.path === data.path &&
      JSON.stringify(this.lastDeepLinkData.parameters) === JSON.stringify(data.parameters) &&
      this.lastDeepLinkData.smartLinkId === data.smartLinkId &&
      this.lastDeepLinkData.clickId === data.clickId
    ) {
      console.log('[LinkzlySDK] Skipping duplicate notification for same data');
      return;
    }

    console.log('[LinkzlySDK] Notifying listeners with deep link data:', {
      url: data.url,
      path: data.path,
      smartLinkId: data.smartLinkId,
      clickId: data.clickId,
      paramCount: Object.keys(data.parameters).length,
    });

    this.lastDeepLinkData = data;
    this.deepLinkListeners.forEach((listener) => {
      try {
        listener(data);
      } catch (error) {
        console.error('[LinkzlySDK] Error in deep link listener:', error);
      }
    });
  }

  /**
   * Enable or disable automatic deep link handling
   * @param enabled Whether automatic handling should be enabled
   */
  setAutoHandleDeepLinks(enabled: boolean): void {
    if (this.isAutoHandlingEnabled === enabled) {
      return;
    }

    this.isAutoHandlingEnabled = enabled;

    if (enabled) {
      this.setupAutomaticDeepLinking();
    } else {
      // Remove automatic listeners
      if (this.linkingSubscription) {
        this.linkingSubscription.remove();
        this.linkingSubscription = null;
      }
    }
  }

  /**
   * Check if automatic deep link handling is enabled
   * @returns Whether automatic handling is enabled
   */
  isAutoHandleDeepLinksEnabled(): boolean {
    return this.isAutoHandlingEnabled;
  }

  // ─── Push Notification Support ──────────────────────────────────────────

  /**
   * Re-subscribe to this device's Linkzly broadcast FCM topic.
   *
   * **Most apps never need to call this.** `setNotificationToken()` already
   * subscribes on a successful registration, and the native SDK re-subscribes on
   * every launch.
   *
   * It re-subscribes to the topic stored by the last successful
   * `setNotificationToken()` registration (`linkzly_broadcast_<smartAppId>_<platform>`),
   * which makes it a recovery call for two situations:
   *
   * - you unsubscribed from the topic yourself (e.g. via `disablePush()`);
   * - registration succeeded while Firebase Messaging was not yet live, so the
   *   topic was stored but the subscribe itself failed.
   *
   * If registration has never succeeded there is no stored topic and this returns
   * `false` — fix the registration instead; calling this alone does not receive
   * broadcasts.
   *
   * Requires Firebase Cloud Messaging in your app. Uses runtime reflection, so
   * Firebase is NOT a compile dependency of the Linkzly SDK.
   *
   * @returns true if a subscribe was initiated; false if no topic has been stored
   *          yet (register first) or Firebase Messaging is not available
   */
  async initializePush(): Promise<boolean> {
    return await LinkzlyReactNative.initializePush();
  }

  /**
   * Unsubscribe from this device's broadcast topic (and the legacy global topic).
   *
   * **This is session-scoped, not a durable opt-out.** The stored topic and push
   * token are kept, so the next app launch re-subscribes. For a permanent opt-out
   * (logout, "turn off notifications"), call `clearNotificationToken()` instead —
   * it revokes the token server-side and clears the stored topic.
   *
   * @returns true if an unsubscribe was initiated, false if Firebase Messaging is
   *          not available
   */
  async disablePush(): Promise<boolean> {
    return await LinkzlyReactNative.disablePush();
  }

  // ─── Affiliate Attribution ──────────────────────────────────────────────

  /**
   * Capture affiliate attribution from a URL.
   * Extracts `lz_click_id` and stores it securely via the native SDK.
   * Called automatically when deep links are processed if auto-handling is enabled.
   *
   * @param url The URL string to extract attribution from
   * @returns true if affiliate attribution was found and stored
   */
  async captureAffiliateAttribution(url: string): Promise<boolean> {
    try {
      if (LinkzlyReactNative.captureAffiliateAttribution) {
        const captured = await LinkzlyReactNative.captureAffiliateAttribution(url);
        if (captured) {
          // Sync local cache from native
          await this._syncAffiliateCache();
          console.log('[LinkzlySDK] Captured affiliate attribution via native SDK');
        }
        return captured;
      }

      // Fallback: JS-only parsing if native method unavailable
      console.warn('[LinkzlySDK] Native affiliate methods unavailable — data will not persist across app restarts');
      return this._captureAffiliateAttributionFallback(url);
    } catch (error) {
      console.error('[LinkzlySDK] Error capturing affiliate attribution:', error);
      return false;
    }
  }

  /**
   * Get the current affiliate attribution data.
   * Returns stored attribution if within the expiry window.
   */
  async getAffiliateAttribution(): Promise<AffiliateAttribution> {
    try {
      if (LinkzlyReactNative.getAffiliateAttribution) {
        const result = await LinkzlyReactNative.getAffiliateAttribution();
        return {
          clickId: result?.clickId ?? null,
          programId: result?.programId ?? null,
          affiliateId: result?.affiliateId ?? null,
          timestamp: result?.timestamp ?? null,
          hasAttribution: result?.hasAttribution ?? false,
          source: result?.source ?? 'none',
        };
      }

      // Fallback: JS-only
      return this._getAffiliateAttributionFallback();
    } catch (error) {
      console.error('[LinkzlySDK] Error getting affiliate attribution:', error);
      return { clickId: null, programId: null, affiliateId: null, timestamp: null, hasAttribution: false, source: 'none' };
    }
  }

  /**
   * Get the affiliate click ID for S2S conversion tracking.
   * This is the primary value your backend needs to attribute conversions.
   */
  async getAffiliateClickId(): Promise<string | null> {
    try {
      if (LinkzlyReactNative.getAffiliateClickId) {
        return await LinkzlyReactNative.getAffiliateClickId();
      }
      return this._getAffiliateAttributionFallback().clickId;
    } catch (error) {
      console.error('[LinkzlySDK] Error getting affiliate click ID:', error);
      return null;
    }
  }

  /**
   * Check if there is valid (non-expired) affiliate attribution.
   */
  async hasAffiliateAttribution(): Promise<boolean> {
    try {
      if (LinkzlyReactNative.hasAffiliateAttribution) {
        return await LinkzlyReactNative.hasAffiliateAttribution();
      }
      return this._getAffiliateAttributionFallback().hasAttribution;
    } catch (error) {
      console.error('[LinkzlySDK] Error checking affiliate attribution:', error);
      return false;
    }
  }

  /**
   * Clear all stored affiliate attribution data.
   */
  async clearAffiliateAttribution(): Promise<void> {
    try {
      // Clear local cache
      this.affiliateClickId = null;
      this.affiliateProgramId = null;
      this.affiliateAffiliateId = null;
      this.affiliateTimestamp = null;
      this.affiliateExpiry = null;

      if (LinkzlyReactNative.clearAffiliateAttribution) {
        await LinkzlyReactNative.clearAffiliateAttribution();
      }
    } catch (error) {
      console.error('[LinkzlySDK] Error clearing affiliate attribution:', error);
    }
  }

  // ─── Affiliate Private Helpers ──────────────────────────────────────────

  /** Sync local cache from native storage */
  private async _syncAffiliateCache(): Promise<void> {
    if (LinkzlyReactNative.getAffiliateAttribution) {
      const result = await LinkzlyReactNative.getAffiliateAttribution();
      this.affiliateClickId = result?.clickId ?? null;
      this.affiliateProgramId = result?.programId ?? null;
      this.affiliateAffiliateId = result?.affiliateId ?? null;
      this.affiliateTimestamp = result?.timestamp ?? null;
      this.affiliateExpiry = null; // Expiry managed by native
    }
  }

  /** JS-only fallback when native bridge is unavailable */
  private _captureAffiliateAttributionFallback(url: string): boolean {
    try {
      const urlParts = url.split('?');
      if (urlParts.length < 2) return false;

      const params = new URLSearchParams(urlParts[1]);
      const clickId = params.get('lz_click_id');
      if (!clickId) return false;

      this.affiliateClickId = clickId;
      this.affiliateProgramId = params.get('lz_program_id') || null;
      this.affiliateAffiliateId = params.get('lz_affiliate_id') || null;
      this.affiliateTimestamp = Math.floor(Date.now() / 1000);
      this.affiliateExpiry = this.affiliateTimestamp + (30 * 24 * 60 * 60);
      return true;
    } catch {
      return false;
    }
  }

  /** JS-only fallback for getting attribution */
  private _getAffiliateAttributionFallback(): AffiliateAttribution {
    if (this.affiliateExpiry && Date.now() / 1000 > this.affiliateExpiry) {
      this.affiliateClickId = null;
      this.affiliateProgramId = null;
      this.affiliateAffiliateId = null;
      this.affiliateTimestamp = null;
      this.affiliateExpiry = null;
      return { clickId: null, programId: null, affiliateId: null, timestamp: null, hasAttribution: false, source: 'none' };
    }

    return {
      clickId: this.affiliateClickId,
      programId: this.affiliateProgramId,
      affiliateId: this.affiliateAffiliateId,
      timestamp: this.affiliateTimestamp,
      hasAttribution: this.affiliateClickId !== null,
      source: this.affiliateClickId ? 'stored' : 'none',
    };
  }
}

/**
 * Debug utilities for testing Linkzly SDK batching behavior
 * Only available when the consuming app is in DEBUG mode
 *
 * These methods wrap the native SDK debug APIs:
 * - iOS: LinkzlySDKDebug (only available in #if DEBUG)
 * - Android: LinkzlySDKDebug (checks ApplicationInfo.FLAG_DEBUGGABLE)
 */
class LinkzlySDKDebugClass {
  /**
   * Set batching strategy for testing
   *
   * @param strategy - Strategy string:
   *   - "all" - Batch ALL events (install, open, purchase, custom)
   *   - "smart" - Smart batching: only custom events (DEFAULT)
   *   - "instant" - Send ALL events instantly (no batching)
   *   - "custom" - Same as "smart"
   */
  async setBatchingStrategy(strategy: BatchingStrategy): Promise<void> {
    await LinkzlyReactNative.debugSetBatchingStrategy(strategy);
  }

  /**
   * Set batch size for testing
   *
   * @param size - Number of events per batch (1-100)
   */
  async setBatchSize(size: number): Promise<void> {
    if (size < 1 || size > 100) {
      throw new Error('Batch size must be between 1 and 100');
    }
    await LinkzlyReactNative.debugSetBatchSize(size);
  }

  /**
   * Set flush interval for testing
   *
   * @param intervalSeconds - Flush interval in seconds (10-300)
   */
  async setFlushInterval(intervalSeconds: number): Promise<void> {
    if (intervalSeconds < 10 || intervalSeconds > 300) {
      throw new Error('Flush interval must be between 10 and 300 seconds');
    }
    await LinkzlyReactNative.debugSetFlushInterval(intervalSeconds);
  }

  /**
   * Simulate server config by setting all debug overrides at once
   *
   * This allows testing different batch configurations before the backend
   * implementation is complete.
   *
   * @param config - Configuration object
   * @param config.batchSize - Simulated batch size (1-100)
   * @param config.flushInterval - Simulated flush interval in seconds (10-300)
   * @param config.ttl - Config TTL in seconds (kept for API compatibility)
   * @param config.strategy - Optional strategy override ("all", "smart", "instant")
   */
  async simulateServerConfig(config: {
    batchSize: number;
    flushInterval: number;
    ttl?: number;
    strategy?: BatchingStrategy;
  }): Promise<void> {
    if (config.batchSize < 1 || config.batchSize > 100) {
      throw new Error('Batch size must be between 1 and 100');
    }
    if (config.flushInterval < 10 || config.flushInterval > 300) {
      throw new Error('Flush interval must be between 10 and 300 seconds');
    }
    await LinkzlyReactNative.debugSimulateServerConfig(
      config.batchSize,
      config.flushInterval,
      config.ttl ?? 300,
      config.strategy ?? null
    );
  }

  /**
   * Reset all debug overrides
   *
   * Clears all debug configuration, returning SDK to production defaults
   */
  async resetDebugConfig(): Promise<void> {
    await LinkzlyReactNative.debugResetConfig();
  }

  /**
   * Print current debug config status (logs to native console)
   */
  async printDebugConfig(): Promise<void> {
    await LinkzlyReactNative.debugPrintConfig();
  }

  /**
   * Get current debug configuration
   *
   * @returns Current debug config or null if not available
   */
  async getDebugConfig(): Promise<DebugBatchConfig | null> {
    return await LinkzlyReactNative.debugGetConfig();
  }

  /**
   * Get the number of pending events in the queue
   *
   * @returns Number of pending events
   */
  async getPendingEventCount(): Promise<number> {
    return await LinkzlyReactNative.getPendingEventCount();
  }

  /**
   * Flush all pending events immediately
   *
   * @returns Promise resolving to true if successful
   */
  async flushEvents(): Promise<boolean> {
    const result = await LinkzlyReactNative.flushEvents();
    return result.success || false;
  }
}

// Export singleton instances
const linkzlySDK = new LinkzlySDK();

/**
 * Debug utilities for testing batch event processing
 * @example
 * ```typescript
 * import LinkzlySDK, { LinkzlyDebug } from '@linkzly/react-native-sdk';
 *
 * // Test batch all strategy
 * await LinkzlyDebug.setBatchingStrategy('all');
 *
 * // Set custom batch size
 * await LinkzlyDebug.setBatchSize(5);
 *
 * // Simulate server config
 * await LinkzlyDebug.simulateServerConfig({
 *   batchSize: 10,
 *   flushInterval: 60,
 *   strategy: 'smart'
 * });
 *
 * // Reset to defaults
 * await LinkzlyDebug.resetDebugConfig();
 * ```
 */
export const LinkzlyDebug = new LinkzlySDKDebugClass();

export default linkzlySDK;
