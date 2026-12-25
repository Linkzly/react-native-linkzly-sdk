export declare enum Environment {
    PRODUCTION = 0,
    STAGING = 1,
    DEVELOPMENT = 2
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
export type DeepLinkListener = (data: DeepLinkData) => void;
export type UniversalLinkListener = (data: UniversalLinkEvent) => void;
declare class LinkzlySDK {
    private static readonly BACKEND_ATTRIBUTION_TIMEOUT_MS;
    private static readonly URL_PROCESSING_DEDUP_WINDOW_MS;
    private deepLinkListeners;
    private universalLinkListeners;
    private deepLinkSubscription;
    private universalLinkSubscription;
    private linkingSubscription;
    private isAutoHandlingEnabled;
    private isConfigured;
    private pendingUrl;
    private affiliateClickId;
    private affiliateProgramId;
    private affiliateAffiliateId;
    private affiliateTimestamp;
    private affiliateExpiry;
    private processedUrls;
    private lastDeepLinkData;
    private pendingAttributionUrls;
    /**
     * Configure the Linkzly SDK
     * @param sdkKey Your Linkzly SDK key
     * @param environment Environment to use (production, staging, development)
     * @param options Configuration options
     * @param options.autoHandleDeepLinks Whether to automatically handle deep links (default: true)
     */
    configure(sdkKey: string, environment?: Environment, options?: {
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
    }): Promise<void>;
    /**
     * Handle a universal link (iOS) or app link (Android)
     * @param url The URL string to handle
     */
    handleUniversalLink(url: string): Promise<DeepLinkData | null>;
    /**
     * Track an install event.
     * @returns Deep link data when attribution is available; null for organic installs or when the backend has no match.
     */
    trackInstall(): Promise<DeepLinkData | null>;
    /**
     * Track an app open event
     * @returns Deep link data if available
     */
    trackOpen(): Promise<DeepLinkData | null>;
    /**
     * Track a custom event
     * @param eventName Name of the event
     * @param parameters Optional event parameters. A Date is sent as ISO 8601 UTC
     *   text; null/undefined are left out; NaN, Infinity, an invalid Date, a BigInt
     *   or an unsupported object is left out with a warning. Never throws.
     */
    trackEvent(eventName: string, parameters?: EventParameters): Promise<void>;
    /**
     * Track a purchase event
     * @param parameters Purchase event parameters (e.g., amount, currency, items).
     *   The whole map goes to the native SDK unchanged. Optional keys it reads:
     *   `environment` (for example `sandbox` or `production`),
     *   `originalTransactionId` / `original_transaction_id`,
     *   `isRenewal` / `is_renewal` (boolean).
     */
    trackPurchase(parameters?: EventParameters): Promise<void>;
    /**
     * Track a refund of a prior purchase
     * @param parameters Refund parameters (revenue, currency, and the original transactionId).
     *   The whole map goes to the native SDK unchanged. The optional key
     *   `refundId` / `refund_id` names the refund.
     */
    trackRefund(parameters?: EventParameters): Promise<void>;
    /**
     * Track multiple events in a batch
     * @param events Array of events to track. Properties follow the same rules
     *   as trackEvent.
     * @returns true if the native SDK reports success; false otherwise. Never throws.
     */
    trackEventBatch(events: BatchEvent[]): Promise<boolean>;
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
    flushEvents(): Promise<boolean>;
    /**
     * Get the count of pending events in the queue
     *
     * Useful for monitoring and debugging batched event processing
     *
     * @returns Number of events waiting to be sent
     */
    getPendingEventCount(): Promise<number>;
    /**
     * Configure additive Gaming Tracking module.
     * Existing MMP/deep-linking behavior remains unchanged.
     */
    configureGamingTracking(apiKey: string, organizationId: string, gameId: string, environment?: Environment, options?: GamingTrackingOptions): Promise<void>;
    /**
     * Set or update gaming player identity.
     */
    identifyGamingPlayer(playerId: string, traits?: Record<string, any>): Promise<void>;
    /**
     * Track a gaming event through the new gaming pipeline.
     */
    trackGamingEvent(eventType: string, data?: Record<string, any>, immediate?: boolean): Promise<void>;
    /**
     * Force flush gaming events.
     */
    flushGamingEvents(): Promise<void>;
    startGamingSession(): Promise<void>;
    endGamingSession(): Promise<void>;
    setGamingAttribution(clickId?: string, deferredDeepLink?: string, metadata?: Record<string, any>): Promise<void>;
    clearGamingAttribution(): Promise<void>;
    resetGamingTracking(): Promise<void>;
    getGamingStatus(): Promise<GamingTrackingStatus>;
    /**
     * Set the user ID for attribution
     * @param userID User identifier
     */
    setUserID(userID: string): Promise<void>;
    /**
     * Get the current user ID
     * @returns Current user ID or null
     */
    getUserID(): Promise<string | null>;
    /**
     * Register a push notification device token (APNs on iOS, FCM on Android) with
     * Linkzly's device registry. Safe to call on every launch — the native SDK throttles
     * network calls and only registers when something meaningful changed.
     * @param token The device push token
     */
    setNotificationToken(token: string): Promise<void>;
    /**
     * Get the currently stored push notification token, if any.
     * @returns The token or null
     */
    getNotificationToken(): Promise<string | null>;
    /**
     * Whether a push notification token is currently stored.
     */
    hasNotificationToken(): Promise<boolean>;
    /**
     * Clear the stored push token locally and revoke it server-side
     * (e.g. on logout or when notifications are disabled).
     */
    clearNotificationToken(): Promise<void>;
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
    trackNotificationOpen(data?: unknown, actionId?: string | null): Promise<void>;
    /**
     * Enable or disable tracking
     * @param enabled Whether tracking should be enabled
     */
    setTrackingEnabled(enabled: boolean): Promise<void>;
    /**
     * Check if tracking is enabled
     * @returns Whether tracking is enabled
     */
    isTrackingEnabled(): Promise<boolean>;
    /**
     * Get the visitor ID
     * @returns Visitor ID
     */
    getVisitorID(): Promise<string>;
    /**
     * Reset the visitor ID (generates a new one)
     */
    resetVisitorID(): Promise<void>;
    /**
     * Update SKAdNetwork conversion value (iOS 14+ only)
     * @param value Conversion value (0-63)
     * @param coarseValue Optional coarse value: 'low', 'medium' or 'high'
     *   (iOS 16.1+; on an older iOS only the fine value is sent). Any other
     *   word is ignored and only the fine value is sent.
     * @param lockWindow Optional. With a valid `coarseValue`, locks the
     *   postback window. Ignored without one.
     */
    updateConversionValue(value: number, coarseValue?: CoarseConversionValue, lockWindow?: boolean): Promise<boolean>;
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
    setConsent(consent: ConsentOptions): Promise<void>;
    /**
     * The consent you have set, or null if `setConsent` was never called.
     */
    getConsent(): Promise<ConsentSettings | null>;
    /**
     * Request App Tracking Transparency permission (iOS 14.5+ only)
     * @returns ATT status: 'authorized', 'denied', 'restricted', or 'notDetermined'
     */
    requestTrackingPermission(): Promise<string>;
    /**
     * Enable or disable advertising identifier tracking (IDFA/GAID)
     * This is separate from general analytics tracking
     * @param enabled Whether to collect advertising identifiers
     */
    setAdvertisingTrackingEnabled(enabled: boolean): Promise<void>;
    /**
     * Check if advertising identifier tracking is enabled
     * @returns Whether advertising tracking is enabled
     */
    isAdvertisingTrackingEnabled(): Promise<boolean>;
    /**
     * Get the current IDFA value (iOS only)
     * Returns null if ATT not authorized, advertising tracking disabled, or on Android
     * @returns IDFA string or null
     */
    getIDFA(): Promise<string | null>;
    /**
     * Get the current ATT authorization status (iOS only)
     * Returns null if iOS < 14.5 or on Android
     * @returns ATT status: 'authorized', 'denied', 'restricted', 'notDetermined', or null
     */
    getATTStatus(): Promise<string | null>;
    /**
     * Add a listener for deep link events
     * @param listener Callback function to handle deep link data
     * @returns Function to remove the listener
     */
    addDeepLinkListener(listener: DeepLinkListener): () => void;
    /**
     * Add a listener for universal link events
     * @param listener Callback function to handle universal link data
     * @returns Function to remove the listener
     */
    addUniversalLinkListener(listener: UniversalLinkListener): () => void;
    /**
     * Remove all event listeners
     */
    removeAllListeners(): void;
    /**
     * Setup automatic deep link handling
     * Captures URLs from the OS (both cold and warm starts)
     * @private
     */
    private setupAutomaticDeepLinking;
    /**
     * Process a deep link URL
     * Follows professional SDK pattern: parse immediately, enrich with backend, notify once
     * @private
     */
    private processDeepLink;
    /**
     * Parse URL string into DeepLinkData object
     * Extracts path, query parameters, and attribution IDs
     * @private
     */
    private parseUrlToDeepLinkData;
    /**
     * Merge two DeepLinkData objects, with second taking precedence
     * @private
     */
    private mergeDeepLinkData;
    /**
     * Attempt to enrich deep link data with backend attribution
     * Uses timeout to avoid blocking user experience
     * @private
     */
    private enrichWithBackendAttribution;
    /**
     * Cleanup old processed URLs to prevent memory leaks
     * Removes entries older than 1 hour
     * @private
     */
    private cleanupOldProcessedUrls;
    /**
     * Notify all deep link listeners with data
     * Includes deduplication check to prevent duplicate notifications
     * @private
     */
    private notifyDeepLinkListeners;
    /**
     * Enable or disable automatic deep link handling
     * @param enabled Whether automatic handling should be enabled
     */
    setAutoHandleDeepLinks(enabled: boolean): void;
    /**
     * Check if automatic deep link handling is enabled
     * @returns Whether automatic handling is enabled
     */
    isAutoHandleDeepLinksEnabled(): boolean;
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
    initializePush(): Promise<boolean>;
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
    disablePush(): Promise<boolean>;
    /**
     * Capture affiliate attribution from a URL.
     * Extracts `lz_click_id` and stores it securely via the native SDK.
     * Called automatically when deep links are processed if auto-handling is enabled.
     *
     * @param url The URL string to extract attribution from
     * @returns true if affiliate attribution was found and stored
     */
    captureAffiliateAttribution(url: string): Promise<boolean>;
    /**
     * Get the current affiliate attribution data.
     * Returns stored attribution if within the expiry window.
     */
    getAffiliateAttribution(): Promise<AffiliateAttribution>;
    /**
     * Get the affiliate click ID for S2S conversion tracking.
     * This is the primary value your backend needs to attribute conversions.
     */
    getAffiliateClickId(): Promise<string | null>;
    /**
     * Check if there is valid (non-expired) affiliate attribution.
     */
    hasAffiliateAttribution(): Promise<boolean>;
    /**
     * Clear all stored affiliate attribution data.
     */
    clearAffiliateAttribution(): Promise<void>;
    /** Sync local cache from native storage */
    private _syncAffiliateCache;
    /** JS-only fallback when native bridge is unavailable */
    private _captureAffiliateAttributionFallback;
    /** JS-only fallback for getting attribution */
    private _getAffiliateAttributionFallback;
}
/**
 * Debug utilities for testing Linkzly SDK batching behavior
 * Only available when the consuming app is in DEBUG mode
 *
 * These methods wrap the native SDK debug APIs:
 * - iOS: LinkzlySDKDebug (only available in #if DEBUG)
 * - Android: LinkzlySDKDebug (checks ApplicationInfo.FLAG_DEBUGGABLE)
 */
declare class LinkzlySDKDebugClass {
    /**
     * Set batching strategy for testing
     *
     * @param strategy - Strategy string:
     *   - "all" - Batch ALL events (install, open, purchase, custom)
     *   - "smart" - Smart batching: only custom events (DEFAULT)
     *   - "instant" - Send ALL events instantly (no batching)
     *   - "custom" - Same as "smart"
     */
    setBatchingStrategy(strategy: BatchingStrategy): Promise<void>;
    /**
     * Set batch size for testing
     *
     * @param size - Number of events per batch (1-100)
     */
    setBatchSize(size: number): Promise<void>;
    /**
     * Set flush interval for testing
     *
     * @param intervalSeconds - Flush interval in seconds (10-300)
     */
    setFlushInterval(intervalSeconds: number): Promise<void>;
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
    simulateServerConfig(config: {
        batchSize: number;
        flushInterval: number;
        ttl?: number;
        strategy?: BatchingStrategy;
    }): Promise<void>;
    /**
     * Reset all debug overrides
     *
     * Clears all debug configuration, returning SDK to production defaults
     */
    resetDebugConfig(): Promise<void>;
    /**
     * Print current debug config status (logs to native console)
     */
    printDebugConfig(): Promise<void>;
    /**
     * Get current debug configuration
     *
     * @returns Current debug config or null if not available
     */
    getDebugConfig(): Promise<DebugBatchConfig | null>;
    /**
     * Get the number of pending events in the queue
     *
     * @returns Number of pending events
     */
    getPendingEventCount(): Promise<number>;
    /**
     * Flush all pending events immediately
     *
     * @returns Promise resolving to true if successful
     */
    flushEvents(): Promise<boolean>;
}
declare const linkzlySDK: LinkzlySDK;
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
export declare const LinkzlyDebug: LinkzlySDKDebugClass;
export default linkzlySDK;
//# sourceMappingURL=index.d.ts.map