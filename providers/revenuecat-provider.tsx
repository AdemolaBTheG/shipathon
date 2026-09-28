import { registerBacklogProAccess, type BacklogLimitContext } from "@/lib/backlog-save-limit";
import {
  commerceErrorProperties,
  createPaywallAnalyticsSession,
  paywallContextProperties,
  purchasePackageProperties,
  type PaywallContext,
} from "@/lib/commerce-analytics";
import { appHaptics } from "@/lib/haptics";
import { HapticFeedbackError } from "@/lib/haptic-error";
import { createContext, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Platform } from "react-native";
import Purchases, {
  type CustomerInfo,
  LOG_LEVEL,
  REFUND_REQUEST_STATUS,
  type PurchasesOffering,
  type PurchasesPackage,
} from "react-native-purchases";
import RevenueCatUI, {
  PAYWALL_RESULT,
} from "react-native-purchases-ui";

import {
  getRevenueCatApiKey,
  isTestStoreApiKey,
  revenueCatConfig,
} from "@/lib/revenuecat-config";
import { ensureCloudUser } from "@/services/sharing";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

type RevenueCatContextValue = {
  currentOffering: PurchasesOffering | null;
  currentPackage: PurchasesPackage | null;
  customerInfo: CustomerInfo | null;
  error: string | null;
  identifyWithAppUserId: (appUserId: string) => Promise<CustomerInfo>;
  isConfigured: boolean;
  isLoading: boolean;
  isPro: boolean;
  isSupported: boolean;
  isUsingTestStore: boolean;
  managementUrl: string | null;
  packages: PurchasesPackage[];
  packageMap: Record<"lifetime" | "monthly" | "yearly", PurchasesPackage | null>;
  presentCustomerCenter: (context?: PaywallContext) => Promise<void>;
  presentPaywall: (context?: PaywallContext) => Promise<PAYWALL_RESULT>;
  presentPaywallIfNeeded: (context?: PaywallContext) => Promise<PAYWALL_RESULT>;
  purchasePackage: (pkg: PurchasesPackage, context?: PaywallContext) => Promise<CustomerInfo>;
  refresh: () => Promise<void>;
  restorePurchases: (context?: PaywallContext) => Promise<CustomerInfo>;
};

export const RevenueCatContext = createContext<RevenueCatContextValue | null>(
  null,
);

let hasConfiguredPurchases = false;

function getActiveEntitlement(customerInfo: CustomerInfo | null) {
  if (!customerInfo) return null;

  return (
    customerInfo.entitlements.active[revenueCatConfig.entitlementId] ?? null
  );
}

function formatPurchasesError(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "userCancelled" in error &&
    error.userCancelled
  ) {
    return "Purchase cancelled.";
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.length > 0
  ) {
    return error.message;
  }

  return "Something went wrong while talking to RevenueCat.";
}

function isPurchaseCancelled(error: unknown) {
  return typeof error === "object" && error !== null &&
    "userCancelled" in error && error.userCancelled === true;
}

async function playPaywallOutcome(result: PAYWALL_RESULT) {
  if (result === PAYWALL_RESULT.PURCHASED) appHaptics.purchased();
  if (result === PAYWALL_RESULT.RESTORED) {
    const restoredCustomerInfo = await Purchases.getCustomerInfo();
    if (getActiveEntitlement(restoredCustomerInfo)) appHaptics.restored();
  }
  if (result === PAYWALL_RESULT.ERROR) appHaptics.error();
  // Dismissal and an already-active entitlement are intentionally quiet.
}

function sortPackages(packages: PurchasesPackage[]) {
  const order = [
    revenueCatConfig.packageIds.monthly,
    revenueCatConfig.packageIds.yearly,
    revenueCatConfig.packageIds.lifetime,
  ];

  return [...packages].sort((left, right) => {
    const leftIndex = order.indexOf(left.identifier);
    const rightIndex = order.indexOf(right.identifier);

    return (
      (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex) -
      (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex)
    );
  });
}

function mapPackages(packages: PurchasesPackage[]) {
  return {
    lifetime:
      packages.find(
        (pkg) => pkg.identifier === revenueCatConfig.packageIds.lifetime,
      ) ?? null,
    monthly:
      packages.find(
        (pkg) => pkg.identifier === revenueCatConfig.packageIds.monthly,
      ) ?? null,
    yearly:
      packages.find(
        (pkg) => pkg.identifier === revenueCatConfig.packageIds.yearly,
      ) ?? null,
  };
}

export function RevenueCatProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo | null>(null);
  const [currentOffering, setCurrentOffering] =
    useState<PurchasesOffering | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConfigured, setIsConfigured] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [isUsingTestStore, setIsUsingTestStore] = useState(false);

  const isSupported = Platform.OS === "ios" || Platform.OS === "android";
  const activeEntitlement = getActiveEntitlement(customerInfo);
  const isPro = Boolean(activeEntitlement);

  async function refresh() {
    if (!isSupported || !hasConfiguredPurchases) return;

    const [customerResult, offeringsResult] = await Promise.allSettled([
      Purchases.getCustomerInfo(),
      Purchases.getOfferings(),
    ]);

    // An offerings outage must not leave a verified membership stale in either
    // the app or the shared PostHog properties.
    if (customerResult.status === "fulfilled") setCustomerInfo(customerResult.value);
    if (offeringsResult.status === "fulfilled") {
      const nextOffering = offeringsResult.value.current ?? null;
      setCurrentOffering(nextOffering);
      setPackages(sortPackages(nextOffering?.availablePackages ?? []));
    }
    if (customerResult.status === "rejected") throw customerResult.reason;
    if (offeringsResult.status === "rejected") throw offeringsResult.reason;
  }

  async function identifyWithAppUserId(appUserId: string) {
    const properties = { is_test_store: isTestStoreApiKey(getRevenueCatApiKey()) };
    trackLifecycleEvent("billing_identification_started", properties);
    try {
      const loginResult = await Purchases.logIn(appUserId);
      setCustomerInfo(loginResult.customerInfo);
      setError(null);
      trackLifecycleEvent("billing_identification_completed", { ...properties, has_pro: Boolean(getActiveEntitlement(loginResult.customerInfo)) });
      return loginResult.customerInfo;
    } catch (identificationError) {
      trackLifecycleEvent("billing_identification_failed", { ...properties, ...commerceErrorProperties(identificationError) });
      throw identificationError;
    }
  }

  function commerceProperties(context: PaywallContext = {}) {
    return {
      ...paywallContextProperties(context),
      offering_id: currentOffering?.identifier,
      is_pro_before: isPro,
      is_test_store: isUsingTestStore,
    };
  }

  async function purchasePackage(pkg: PurchasesPackage, context?: PaywallContext) {
    const properties = { ...commerceProperties(context), ...purchasePackageProperties(pkg), billing_surface: "package" };
    trackLifecycleEvent("purchase_started", properties);
    appHaptics.primary();
    try {
      const result = await Purchases.purchasePackage(pkg);
      setCustomerInfo(result.customerInfo);
      setError(null);
      trackLifecycleEvent("purchase_completed", { ...properties, has_pro: Boolean(getActiveEntitlement(result.customerInfo)) });
      appHaptics.purchased();
      return result.customerInfo;
    } catch (purchaseError) {
      const cancelled = isPurchaseCancelled(purchaseError);
      trackLifecycleEvent(cancelled ? "purchase_cancelled" : "purchase_failed", { ...properties, ...commerceErrorProperties(purchaseError) });
      if (cancelled) throw purchaseError;
      appHaptics.error();
      throw new HapticFeedbackError(purchaseError);
    }
  }

  async function restorePurchases(context?: PaywallContext) {
    const properties = { ...commerceProperties(context), billing_surface: "restore" };
    trackLifecycleEvent("restore_started", properties);
    appHaptics.primary();
    try {
      const restoredCustomerInfo = await Purchases.restorePurchases();
      setCustomerInfo(restoredCustomerInfo);
      setError(null);
      trackLifecycleEvent("restore_completed", { ...properties, has_pro: Boolean(getActiveEntitlement(restoredCustomerInfo)) });
      if (getActiveEntitlement(restoredCustomerInfo)) appHaptics.restored();
      return restoredCustomerInfo;
    } catch (restoreError) {
      const cancelled = isPurchaseCancelled(restoreError);
      trackLifecycleEvent(cancelled ? "restore_cancelled" : "restore_failed", { ...properties, ...commerceErrorProperties(restoreError) });
      if (cancelled) throw restoreError;
      appHaptics.error();
      throw new HapticFeedbackError(restoreError);
    }
  }

  async function runPaywall(ifNeeded: boolean, context?: PaywallContext) {
    const properties = { ...commerceProperties(context), billing_surface: "native_paywall", if_needed: ifNeeded };
    const analytics = createPaywallAnalyticsSession(trackLifecycleEvent, properties);
    let result: PAYWALL_RESULT;
    try {
      // Use current native entitlements so Pro users do not feel a phantom paywall.
      const alreadyPro = ifNeeded && Boolean(
        getActiveEntitlement(await Purchases.getCustomerInfo()),
      );
      if (!alreadyPro) appHaptics.paywall();
      const options = {
        displayCloseButton: true,
        offering: currentOffering ?? undefined,
      };
      result = ifNeeded
        ? await RevenueCatUI.presentPaywallIfNeeded({
            ...options,
            requiredEntitlementIdentifier: revenueCatConfig.entitlementId,
          })
        : await RevenueCatUI.presentPaywall(options);
    } catch (paywallError) {
      const cancelled = isPurchaseCancelled(paywallError);
      analytics.failed(paywallError, cancelled);
      if (cancelled) throw paywallError;
      appHaptics.error();
      throw new HapticFeedbackError(paywallError);
    }
    analytics.nativeResult(result);
    if (result === PAYWALL_RESULT.PURCHASED) {
      trackLifecycleEvent("purchase_completed", properties);
    } else if (result === PAYWALL_RESULT.RESTORED) {
      trackLifecycleEvent("restore_completed", properties);
    }
    try {
      await playPaywallOutcome(result);
      await refresh();
    } catch (refreshError) {
      // A successful store transaction stays successful if a later refresh fails.
      trackLifecycleEvent("billing_refresh_failed", { ...properties, paywall_result: result.toLowerCase(), ...commerceErrorProperties(refreshError) });
      if (result === PAYWALL_RESULT.ERROR) {
        throw new HapticFeedbackError(refreshError);
      }
      if (result !== PAYWALL_RESULT.PURCHASED && result !== PAYWALL_RESULT.RESTORED) {
        throw refreshError;
      }
      // The pending save still verifies entitlement below. An offerings refresh
      // failure must not interrupt that check after a successful transaction.
    }
    setError(null);
    return result;
  }

  async function presentPaywall(context?: PaywallContext) {
    return runPaywall(false, context);
  }

  async function presentPaywallIfNeeded(context?: PaywallContext) {
    return runPaywall(true, context);
  }

  const requestBacklogProAccess = useEffectEvent(async (limitContext: BacklogLimitContext) => {
    const context: PaywallContext = { ...limitContext, source: "library", trigger: "library_limit" };
    const properties = paywallContextProperties(context);
    let reachedLimit = false;
    try {
      if (!isSupported || !isConfigured || isLoading) {
        throw new Error("Purchases are unavailable. Please try again shortly.");
      }
      if (getActiveEntitlement(await Purchases.getCustomerInfo())) return true;
      reachedLimit = true;
      trackLifecycleEvent("library_limit_reached", properties);
      const result = await presentPaywallIfNeeded(context);
      if (result === PAYWALL_RESULT.CANCELLED) {
        trackLifecycleEvent("library_limit_resolved", { ...properties, outcome: "cancelled", authorized: false });
        return false;
      }
      if (result === PAYWALL_RESULT.ERROR) {
        throw new HapticFeedbackError(
          new Error("Unable to open Joylogue Pro. Please try again."),
        );
      }
      // A restore or dismissed/not-presented paywall is not itself proof of Pro.
      const nextCustomerInfo = await Purchases.getCustomerInfo();
      setCustomerInfo(nextCustomerInfo);
      const authorized = Boolean(getActiveEntitlement(nextCustomerInfo));
      trackLifecycleEvent("library_limit_resolved", { ...properties, outcome: authorized ? "authorized" : "no_entitlement", authorized });
      return authorized;
    } catch (accessError) {
      const cancelled = isPurchaseCancelled(accessError);
      trackLifecycleEvent(reachedLimit ? "library_limit_resolved" : "library_access_check_failed", {
        ...properties, outcome: cancelled ? "cancelled" : "error", authorized: false, ...commerceErrorProperties(accessError),
      });
      if (cancelled) return false;
      throw accessError;
    }
  });

  useEffect(() => registerBacklogProAccess((context) => requestBacklogProAccess(context)), []);

  async function presentCustomerCenter(context?: PaywallContext) {
    const properties = { ...commerceProperties(context), billing_surface: "customer_center" };
    trackLifecycleEvent("customer_center_requested", properties);
    appHaptics.navigate();
    try {
      await RevenueCatUI.presentCustomerCenter({
        callbacks: {
          onPromotionalOfferSucceeded: ({ customerInfo: nextCustomerInfo }) => {
            setCustomerInfo(nextCustomerInfo);
            trackLifecycleEvent("purchase_completed", { ...properties, purchase_type: "promotional_offer", has_pro: Boolean(getActiveEntitlement(nextCustomerInfo)) });
            appHaptics.purchased();
          },
          onRestoreStarted: () => {
            trackLifecycleEvent("restore_started", properties);
            appHaptics.primary();
          },
          onRestoreCompleted: ({ customerInfo: nextCustomerInfo }) => {
            setCustomerInfo(nextCustomerInfo);
            trackLifecycleEvent("restore_completed", { ...properties, has_pro: Boolean(getActiveEntitlement(nextCustomerInfo)) });
            if (getActiveEntitlement(nextCustomerInfo)) appHaptics.restored();
          },
          onRestoreFailed: ({ error: restoreError }) => {
            const cancelled = isPurchaseCancelled(restoreError);
            trackLifecycleEvent(cancelled ? "restore_cancelled" : "restore_failed", { ...properties, ...commerceErrorProperties(restoreError) });
            if (!cancelled) appHaptics.error();
          },
          onShowingManageSubscriptions: () => trackLifecycleEvent("subscription_management_opened", properties),
          onManagementOptionSelected: ({ option }) => trackLifecycleEvent("subscription_management_selected", {
            ...properties,
            option: ["cancel", "custom_url", "missing_purchase", "refund_request", "change_plans"].includes(option) ? option : "unknown",
          }),
          onRefundRequestStarted: ({ productIdentifier }) => trackLifecycleEvent("refund_requested", { ...properties, product_id: productIdentifier }),
          onRefundRequestCompleted: ({ productIdentifier, refundRequestStatus }) => trackLifecycleEvent("refund_result", {
            ...properties, product_id: productIdentifier,
            outcome: refundRequestStatus === REFUND_REQUEST_STATUS.SUCCESS ? "submitted"
              : refundRequestStatus === REFUND_REQUEST_STATUS.USER_CANCELLED ? "cancelled" : "error",
          }),
        },
      });
    } catch (customerCenterError) {
      trackLifecycleEvent("customer_center_failed", { ...properties, ...commerceErrorProperties(customerCenterError) });
      appHaptics.error();
      throw new HapticFeedbackError(customerCenterError);
    }

    trackLifecycleEvent("customer_center_closed", properties);
    try {
      await refresh();
    } catch (refreshError) {
      trackLifecycleEvent("billing_refresh_failed", { ...properties, ...commerceErrorProperties(refreshError) });
      throw refreshError;
    }
    setError(null);
  }

  useEffect(() => {
    if (!isSupported) {
      setError("RevenueCat subscriptions are only enabled on iOS and Android.");
      setIsLoading(false);
      return;
    }

    let isActive = true;

    const customerInfoListener = (nextCustomerInfo: CustomerInfo) => {
      if (!isActive) return;
      setCustomerInfo(nextCustomerInfo);
    };

    async function configureRevenueCat() {
      let setupTestStore: boolean | undefined;
      trackLifecycleEvent("billing_setup_started");
      try {
        setIsLoading(true);
        setError(null);

        const apiKey = getRevenueCatApiKey();

        if (!apiKey) {
          throw new Error(
            "Missing RevenueCat API key. Set REVENUECAT_API_KEY or platform-specific keys.",
          );
        }

        setupTestStore = isTestStoreApiKey(apiKey);
        setIsUsingTestStore(setupTestStore);

        await Purchases.setLogLevel(
          __DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO,
        );

        if (!hasConfiguredPurchases) {
          Purchases.configure({ apiKey });
          hasConfiguredPurchases = true;
        }

        Purchases.addCustomerInfoUpdateListener(customerInfoListener);

        await refresh();
        setIsConfigured(true);
        trackLifecycleEvent("billing_setup_completed", { is_test_store: setupTestStore });

        try {
          const cloudUser = await ensureCloudUser().catch((cloudUserError: unknown) => {
            trackLifecycleEvent("billing_identity_unavailable", { is_test_store: setupTestStore, ...commerceErrorProperties(cloudUserError) });
            throw cloudUserError;
          });
          await identifyWithAppUserId(cloudUser.id);
        } catch (cloudUserError) {
          if (__DEV__) {
            console.warn(
              "RevenueCat user identification fell back to anonymous mode.",
              cloudUserError,
            );
          }
        }
      } catch (setupError) {
        if (!isActive) return;
        trackLifecycleEvent("billing_setup_failed", { is_test_store: setupTestStore, ...commerceErrorProperties(setupError) });
        setError(formatPurchasesError(setupError));
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    }

    void configureRevenueCat();

    return () => {
      isActive = false;
      Purchases.removeCustomerInfoUpdateListener(customerInfoListener);
    };
  }, [isSupported]);

  return (
    <RevenueCatContext.Provider
      value={{
        currentOffering,
        currentPackage: currentOffering?.availablePackages[0] ?? null,
        customerInfo,
        error,
        identifyWithAppUserId,
        isConfigured,
        isLoading,
        isPro,
        isSupported,
        isUsingTestStore,
        managementUrl: customerInfo?.managementURL ?? null,
        packageMap: mapPackages(packages),
        packages,
        presentCustomerCenter,
        presentPaywall,
        presentPaywallIfNeeded,
        purchasePackage,
        refresh,
        restorePurchases,
      }}
    >
      {children}
    </RevenueCatContext.Provider>
  );
}
