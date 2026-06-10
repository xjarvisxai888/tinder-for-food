// Ad layer — ships dark. Gated by the `ads_enabled` row in app_config and
// suppressed entirely for Plus subscribers. Only surfaces at end-of-deck;
// the match screen is never monetized with display ads.

import mobileAds, {
  AdsConsent,
  InterstitialAd,
  AdEventType,
  TestIds,
} from 'react-native-google-mobile-ads';

// Google sample ad units; replaced via remote config / env at launch.
const END_OF_DECK_AD_UNIT = __DEV__ ? TestIds.INTERSTITIAL : TestIds.INTERSTITIAL;

let initialized = false;

export async function initAds(adsEnabled: boolean): Promise<void> {
  if (!adsEnabled || initialized) return;
  // GDPR/ATT consent flow before any ad request.
  await AdsConsent.requestInfoUpdate();
  const consent = await AdsConsent.getConsentInfo();
  if (consent.isConsentFormAvailable && consent.status === 'REQUIRED') {
    await AdsConsent.showForm();
  }
  await mobileAds().initialize();
  initialized = true;
}

export function loadEndOfDeckAd(
  adsEnabled: boolean,
  isPlus: boolean,
): { show: () => void; destroy: () => void } | null {
  if (!adsEnabled || isPlus || !initialized) return null;

  const ad = InterstitialAd.createForAdRequest(END_OF_DECK_AD_UNIT, {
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
