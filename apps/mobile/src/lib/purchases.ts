// RevenueCat wrapper. app_user_id == Supabase auth uid so the RevenueCat
// webhook can write entitlements straight to our table.

import { Platform } from 'react-native';
import Purchases, {
  LOG_LEVEL,
  type CustomerInfo,
  type PurchasesPackage,
} from 'react-native-purchases';
import Constants from 'expo-constants';

export const ENTITLEMENT_PLUS = 'plus';

let configured = false;

export function configurePurchases(): void {
  if (configured) return;
  const extra = Constants.expoConfig?.extra ?? {};
  const apiKey =
    Platform.OS === 'ios' ? extra.revenueCatAppleKey : extra.revenueCatGoogleKey;
  if (!apiKey) return; // demo builds without store credentials still run

  Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.ERROR);
  Purchases.configure({ apiKey });
  configured = true;
}

export async function identifyPurchaser(userId: string): Promise<void> {
  if (!configured) return;
  try {
    const current = await Purchases.getAppUserID();
    if (current !== userId) await Purchases.logIn(userId);
  } catch {
    // Non-fatal: purchase identity sync retries on next launch.
  }
}

export function hasPlus(info: CustomerInfo): boolean {
  return Boolean(info.entitlements.active[ENTITLEMENT_PLUS]);
}

export async function getPlusPackage(): Promise<PurchasesPackage | null> {
  if (!configured) return null;
  const offerings = await Purchases.getOfferings();
  return offerings.current?.monthly ?? offerings.current?.availablePackages[0] ?? null;
}

export async function purchasePlus(): Promise<boolean> {
  const pkg = await getPlusPackage();
  if (!pkg) throw new Error('Subscription is not available right now.');
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return hasPlus(customerInfo);
  } catch (e) {
    if ((e as { userCancelled?: boolean }).userCancelled) return false;
    throw e;
  }
}

export async function restorePurchases(): Promise<boolean> {
  if (!configured) return false;
  const info = await Purchases.restorePurchases();
  return hasPlus(info);
}
