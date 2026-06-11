// Ad layer — ships dark. Gated by the `ads_enabled` row in app_config and
// suppressed entirely for Plus subscribers. Only surfaces at end-of-deck;
// the match screen is never monetized with display ads.

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import mobileAds, {
  AdsConsent,
  InterstitialAd,
  AdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

// Real unit ids come from app config `extra`; dev builds use Google's test id.
function adUnitId(): string {
  if (__DEV__) return TestIds.INTERSTITIAL;
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string>;
  const real =
    Platform.OS === 'ios' ? extra.admobInterstitialIdIos : extra.admobInterstitialIdAndroid;
  return real || TestIds.INTERSTITIAL;
}

let initialized = false;

export async function initAds(adsEnabled: boolean): Promise<void> {
  if (!adsEnabled || initialized) return;
  // UMP consent (GDPR + iOS ATT) before any ad request. gatherConsent runs
  // requestInfoUpdate + loadAndShowConsentFormIfRequired in one call and
  // tells us whether ad requests are permitted at all.
  const { canRequestAds } = await AdsConsent.gatherConsent();
  if (!canRequestAds) return;
  await mobileAds().initialize();
  initialized = true;
}

export function loadEndOfDeckAd(
  adsEnabled: boolean,
  isPlus: boolean,
): { show: () => void; destroy: () => void } | null {
  if (!adsEnabled || isPlus || !initialized) return null;

  const ad = InterstitialAd.createForAdRequest(adUnitId(), {
    requestNonPersonalizedAdsOnly: true,
  });

  let loaded = false;
  const unsubLoaded = ad.addAdEventListener(AdEventType.LOADED, () => {
    loaded = true;
  });
  const unsubError = ad.addAdEventListener(AdEventType.ERROR, () => {
    loaded = false; // fail silently — never block the deck on ad failures
  });
  ad.load();

  return {
    show: () => {
      if (loaded) ad.show();
    },
    destroy: () => {
      unsubLoaded();
      unsubError();
    },
  };
}
